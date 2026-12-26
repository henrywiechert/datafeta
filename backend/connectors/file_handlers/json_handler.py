# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""JSON / NDJSON / JSONL file handler for DuckDB-based reading and validation.

JSON files are materialised as Parquet once on connect so every subsequent
query hits the fast columnar format instead of re-parsing and re-UNNESTing
the JSON file each time.

Records (an array of objects, NDJSON) become one table - or one per record
type when they interleave kinds of different shape, told apart by a field
such as "type" (see json_records). A single object wrapping one array plus
small metadata (Chrome Trace Format, API responses) is one table too: the
metadata repeats on each row. Any other single object is a document of
independent sections - several arrays, or large maps such as a git
statistics report - and each top-level key becomes its own table (see
json_sections). Sections and record types are chosen in the parts picker.
"""
import logging
import os
import re
from typing import Any, Dict, List, Optional, Sequence, Union

import duckdb

from backend.exceptions import FileProcessingError, InvalidInputError
from backend.utils.duckdb_connection import connect_duckdb

from .base import (
    BaseFileHandler,
    FileFormat,
    OpenedFile,
    PartInfo,
    ProgressReport,
    TableSource,
    derived_path,
    quote_identifier,
    resolve_part_selection,
)
from .json_flatten import build_json_select_parts
from .json_records import RecordType, record_types
from .json_sections import Section, document_sections, entry_select_sql
from .json_source import is_single_object, max_object_bytes, sniff
from .parquet_handler import ParquetFileHandler

logger = logging.getLogger(__name__)

# read_json's map_inference_threshold: objects with at least this many keys (and
# type-compatible values) are inferred as MAP instead of STRUCT. 200 is DuckDB's default.
_DEFAULT_MAP_INFERENCE_THRESHOLD = 200
# Below 2 keys no object can hold a case collision, so lowering further cannot help.
_MIN_MAP_INFERENCE_THRESHOLD = 2
_CASE_COLLISION_RE = re.compile(r'Duplicate name "(.*)" in struct auto-detected in JSON')

_Part = Union[Section, RecordType]


def build_json_handler_config(connection_details: Dict[str, Any]) -> Dict[str, Any]:
    """Build JsonFileHandler config dict from ConnectionDetails-style keys."""
    return {
        "sample_size": connection_details.get("json_sample_size", 1000),
        "flatten_nested": connection_details.get("json_flatten_nested", True),
    }


class JsonFileHandler(BaseFileHandler):
    """Handles JSON / NDJSON / JSONL file reading via DuckDB and JSON-specific validation.

    All three extensions share this handler. The extension decides how DuckDB
    disambiguates the file structure:
      - ".json"             – "auto": detect JSON array vs newline-delimited
      - ".ndjson"/".jsonl"  – "newline_delimited": one JSON object per line
    """

    FILE_EXTENSION = ".json"
    FORMAT = FileFormat(
        key="json",
        label="JSON",
        extensions=(".json", ".ndjson", ".jsonl"),
        mime_types=frozenset({
            "application/json",
            "application/x-ndjson",
            "application/jsonl",
        }),
        # Documents (sections) and records of several kinds (record types) have parts.
        part_label="section",
    )

    def __init__(self, options: Optional[Dict[str, Any]] = None, extension: Optional[str] = None) -> None:
        super().__init__(options, extension)
        self._format = "auto" if (extension or ".json") == ".json" else "newline_delimited"

    @property
    def config(self) -> Dict[str, Any]:
        return self._options

    def list_parts(self, path: str) -> Optional[List[PartInfo]]:
        con = connect_duckdb()
        try:
            file_parts = self._parts(con, path)
        finally:
            con.close()
        return None if file_parts is None else [p.part for p in file_parts]

    def open(
        self,
        path: str,
        parts: Optional[Sequence[str]] = None,
        display_name: Optional[str] = None,
        report: Optional[ProgressReport] = None,
    ) -> OpenedFile:
        """Flatten nested fields and materialise the JSON file as Parquet.

        A document becomes one table per selected section, each named
        "<file>_<section>" (just "<file>" when it has a single loadable section).
        A records file of several kinds becomes one table per selected record
        type, "<file>_<type>", but only when ``parts`` is given: the parts
        picker always sends it, while a workspace saved before record types
        were split (no saved parts) restores the file as the one table it was.
        Anything else becomes one table and ``parts`` does not apply.
        """
        con = connect_duckdb()
        try:
            file_parts = self._parts(con, path)
            if file_parts is not None and (parts is not None or not isinstance(file_parts[0], RecordType)):
                return self._open_parts(con, path, file_parts, parts, display_name or os.path.basename(path))
            parquet_path = derived_path(path, "flat")
            self._materialise(con, path, parquet_path)
            return OpenedFile([TableSource(path=parquet_path, reader=ParquetFileHandler(), generated=True)])
        finally:
            con.close()

    def _open_parts(
        self,
        con: duckdb.DuckDBPyConnection,
        path: str,
        file_parts: Sequence[_Part],
        parts: Optional[Sequence[str]],
        filename: str,
    ) -> OpenedFile:
        available = [p.part for p in file_parts]
        selected = resolve_part_selection(available, parts, filename, "section")
        if not selected:
            raise InvalidInputError(f"'{filename}' has no sections with data to load.")
        single_section = sum(1 for p in available if p.selectable) == 1
        by_name = {p.name: p for p in file_parts}
        records_reader = JsonFileHandler(self._options, ".ndjson")
        full_reader = JsonFileHandler({**self._options, "sample_size": -1}, ".ndjson")

        opened = OpenedFile([])
        try:
            for index, name in enumerate(selected):
                file_part = by_name[name]
                ndjson_path = f"{os.path.splitext(path)[0]}__section{index}.ndjson"
                parquet_path = derived_path(path, f"section{index}")
                reader = full_reader if file_part.sample_all else records_reader
                try:
                    file_part.write_ndjson(con, ndjson_path)
                    rows = reader._materialise(con, ndjson_path, parquet_path, entries=file_part.entries)
                finally:
                    if os.path.exists(ndjson_path):
                        os.remove(ndjson_path)
                if rows == 0:
                    os.remove(parquet_path)
                    opened.skipped_parts.append(name)
                    continue
                opened.tables.append(TableSource(
                    path=parquet_path,
                    reader=ParquetFileHandler(),
                    part=None if single_section else name,
                    generated=True,
                ))
        except Exception:
            for table in opened.tables:
                if os.path.exists(table.path):
                    os.remove(table.path)
            raise

        if not opened.tables:
            raise InvalidInputError(f"The selected sections of '{filename}' contain no data.")
        return opened

    def _materialise(
        self,
        con: duckdb.DuckDBPyConnection,
        path: str,
        parquet_path: str,
        entries: bool = False,
    ) -> int:
        """Write the JSON records at ``path`` to Parquet, flattened; returns the row count.

        ``entries`` marks a document section's ``{key|index, value}`` records,
        which are shaped into rows (see entry_select_sql) before flattening.
        """
        try:
            self._create_raw_view(con, path)
            raw = con.table("__json_raw")
            columns = list(zip(raw.columns, raw.types))
            source = "__json_raw"
            if entries:
                source = f"({entry_select_sql(columns, source)}) AS __section"
                shaped = con.sql(f"SELECT * FROM {source}")
                columns = list(zip(shaped.columns, shaped.types))
            if self._options.get("flatten_nested", True):
                select_parts = build_json_select_parts(columns)
            else:
                select_parts = [quote_identifier(name) for name, _ in columns]
            escaped = parquet_path.replace("'", "''")
            rows = con.execute(
                f"COPY (SELECT {', '.join(select_parts)} FROM {source}) "
                f"TO '{escaped}' (FORMAT PARQUET);"
            ).fetchone()[0]
            logger.info(f"JSON → Parquet materialisation: {path} -> {parquet_path} ({rows} rows)")
            return rows
        except Exception:
            if os.path.exists(parquet_path):
                os.remove(parquet_path)
            raise

    def _parts(self, con: duckdb.DuckDBPyConnection, path: str) -> Optional[List[_Part]]:
        """Sections of a document, record types of a records file, or None when the file is one table."""
        if self._format == "auto" and is_single_object(con, path):
            return document_sections(con, path)
        return record_types(con, path, self._format)

    def _create_raw_view(self, con: duckdb.DuckDBPyConnection, path: str) -> None:
        """Create the ``__json_raw`` view, recovering from case-colliding object keys.

        DuckDB struct field names are case-insensitive, so an object whose keys
        differ only in case (``"onlineConfig/a.hpp"`` and ``"onlineconfig/a.hpp"``)
        cannot be inferred as a STRUCT. Such objects are keyed by data (paths,
        names, ids) and belong in a case-sensitive MAP, which DuckDB only infers
        for objects with at least ``map_inference_threshold`` keys. On a collision
        the threshold is halved until inference succeeds; stopping at the first
        success keeps as many genuine record structs expanded as possible.
        """
        threshold = _DEFAULT_MAP_INFERENCE_THRESHOLD
        while True:
            reader_sql = self.build_reader_sql(path, map_inference_threshold=threshold)
            try:
                con.execute(f"CREATE OR REPLACE TEMPORARY VIEW __json_raw AS SELECT * FROM {reader_sql};")
                return
            except duckdb.NotImplementedException as exc:
                collision = _CASE_COLLISION_RE.search(str(exc))
                if not collision:
                    raise
                if threshold <= _MIN_MAP_INFERENCE_THRESHOLD:
                    # Map inference needs type-compatible values; these differ.
                    raise InvalidInputError(
                        f'The JSON file contains object keys that differ only in letter case '
                        f'(e.g. "{collision.group(1)}") and hold values of different types. '
                        f'Column names are case-insensitive, so these keys cannot be loaded.'
                    ) from exc
                threshold = max(threshold // 2, _MIN_MAP_INFERENCE_THRESHOLD)
                logger.info(
                    f'JSON keys collide by case ("{collision.group(1)}"); '
                    f'retrying with map_inference_threshold={threshold}'
                )

    def build_reader_sql(
        self,
        file_path: str,
        map_inference_threshold: int = _DEFAULT_MAP_INFERENCE_THRESHOLD,
    ) -> str:
        """Build DuckDB read_json_auto SQL function call."""
        sample_size = self._options.get("sample_size", 1000)
        try:
            sample_size = int(sample_size)
        except (TypeError, ValueError):
            sample_size = 1000
        if sample_size == 0 or sample_size < -1:
            sample_size = 1000
        escaped_path = file_path.replace("'", "''")
        return (
            f"read_json_auto('{escaped_path}', "
            f"format='{self._format}', "
            f"sample_size={sample_size}, "
            f"map_inference_threshold={int(map_inference_threshold)}, "
            f"maximum_object_size={max_object_bytes(file_path)})"
        )

    def validate(self, path: str) -> None:
        """Validate that path points to a valid, non-empty JSON / NDJSON file."""
        if not os.path.exists(path):
            raise FileProcessingError("Temporary file missing during validation.")
        if os.path.getsize(path) == 0:
            raise InvalidInputError("Uploaded JSON file is empty.")
        sample = sniff(path)
        if not sample:
            raise InvalidInputError("Uploaded JSON file is empty or unreadable.")
        if sample[0] not in ("[", "{"):
            raise InvalidInputError(
                "Uploaded file does not appear to be valid JSON or NDJSON "
                "(expected '[' or '{' at the start of the file)."
            )
