# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""CSV file handler for DuckDB-based reading and validation."""
import csv
import logging
import os
import re
import threading
from typing import Any, Dict, List, Optional, Sequence

import duckdb

from backend.exceptions import FileProcessingError, InvalidInputError
from backend.utils.duckdb_connection import connect_duckdb

from .base import (
    CSV_OPTIONS,
    DATE_FORMAT_OPTIONS,
    BaseFileHandler,
    FileFormat,
    OpenedFile,
    ProgressReport,
    TableSource,
    derived_path,
    quote_identifier,
)
from .parquet_handler import ParquetFileHandler

logger = logging.getLogger(__name__)

_CSV_SNIFF_BYTES = 16384
_PROGRESS_POLL_SECONDS = 0.5
_ERROR_LINE_RE = re.compile(r"Line: (\d+)")
_SLOW_FOR_LARGE_FILES = "; this can take a while for large files"


def build_csv_handler_config(connection_details: Dict[str, Any]) -> Dict[str, Any]:
    """Build CsvFileHandler config dict from ConnectionDetails-style keys."""
    return {
        "delimiter": connection_details.get("csv_delimiter", ","),
        "header": connection_details.get("csv_has_header", True),
        "decimal_separator": connection_details.get("csv_decimal_separator", "."),
        "thousands_separator": connection_details.get("csv_thousands_separator", ""),
        "date_format": connection_details.get("csv_date_format", "%Y-%m-%d"),
        "timestamp_format": connection_details.get(
            "csv_timestamp_format", "%Y-%m-%d %H:%M:%S"
        ),
        "sample_size": (
            -1
            if connection_details.get("csv_sample_full_dataset", False)
            else connection_details.get("csv_sample_size", 1000)
        ),
        "trim_numeric_whitespace": connection_details.get("csv_trim_numeric_whitespace", False),
    }


def _execute_reporting_progress(con: duckdb.DuckDBPyConnection, sql: str, on_progress) -> duckdb.DuckDBPyConnection:
    """Run ``sql``, passing DuckDB's percentage done to ``on_progress`` while it runs."""
    con.execute("SET enable_progress_bar = true; SET enable_progress_bar_print = false; SET progress_bar_time = 0;")
    done = threading.Event()

    def poll() -> None:
        while not done.wait(_PROGRESS_POLL_SECONDS):
            percent = con.query_progress()
            if percent >= 0:  # -1 while DuckDB cannot tell yet
                on_progress(percent)

    poller = threading.Thread(target=poll, daemon=True)
    poller.start()
    try:
        return con.execute(sql)
    finally:
        done.set()
        poller.join()


class CsvFileHandler(BaseFileHandler):
    """Handles CSV file reading via DuckDB and CSV-specific validation."""

    FILE_EXTENSION = ".csv"
    FORMAT = FileFormat(
        key="csv",
        label="CSV",
        extensions=(".csv",),
        mime_types=frozenset({
            "text/csv",
            "application/csv",
            "application/vnd.ms-excel",  # how Windows browsers often report .csv
            "text/plain",
        }),
        options=frozenset({CSV_OPTIONS, DATE_FORMAT_OPTIONS}),
    )

    @property
    def config(self) -> Dict[str, Any]:
        return self._options

    def open(
        self,
        path: str,
        parts: Optional[Sequence[str]] = None,
        display_name: Optional[str] = None,
        report: Optional[ProgressReport] = None,
    ) -> OpenedFile:
        """Convert the CSV to Parquet once, so queries do not re-parse the text.

        Column types are sniffed from a sample of rows; when a later row does
        not fit them (e.g. a timestamp with fractional seconds), the conversion
        is retried with types sniffed from the whole file. If that fails too,
        the table reads the CSV on every query as before, so queries that do
        not touch the offending column keep working.
        """
        report = report or (lambda message, percent=None: None)
        parquet_path = derived_path(path, "csv")
        if self._options.get("sample_size") in (-1, "full"):
            attempts = [(self, f"Detecting column types from the whole file{_SLOW_FOR_LARGE_FILES}")]
        else:
            attempts = [(self, "Detecting column types"), (CsvFileHandler({**self._options, "sample_size": -1}), None)]
        error = ""
        for handler, message in attempts:
            report(message or self._retry_message(error), None)
            try:
                handler._convert_to_parquet(path, parquet_path, report)
                return OpenedFile([TableSource(path=parquet_path, reader=ParquetFileHandler(), generated=True)])
            except duckdb.Error as e:
                error = str(e).splitlines()[0]
                logger.warning(
                    f"CSV → Parquet conversion of '{display_name or path}' "
                    f"(sample_size={handler._options.get('sample_size')}) failed: {error}"
                )
        logger.warning(f"Reading '{display_name or path}' as CSV on every query instead")
        return super().open(path, parts, display_name)

    def _retry_message(self, error: str) -> str:
        """Tell the user why the whole file is now read for column types."""
        sample_size = self._options.get("sample_size", 1000)
        sample = f"first {sample_size:,} rows" if isinstance(sample_size, int) else "first rows"
        line = _ERROR_LINE_RE.search(error)
        where = f"Line {int(line.group(1)):,} does" if line else "Some rows do"
        return (
            f"{where} not fit the column types detected from the {sample}. "
            f"Detecting column types from the whole file{_SLOW_FOR_LARGE_FILES}"
        )

    def _convert_to_parquet(self, path: str, parquet_path: str, report: ProgressReport) -> None:
        """Write the CSV, shaped by view_select_list, to ``parquet_path``."""
        con = connect_duckdb()
        try:
            # Sniff the types once: each read of a full-sample reader would rescan the file.
            describe = con.execute(f"DESCRIBE SELECT * FROM {self.build_reader_sql(path)};").fetchall()
            reader_sql = self.build_reader_sql(path, columns=describe)
            con.execute(f"CREATE TEMPORARY VIEW __csv_raw AS SELECT * FROM {reader_sql};")
            select_list = self.view_select_list(con, "__csv_raw", describe)
            escaped = parquet_path.replace("'", "''")
            report("Converting for fast queries", 0.0)
            rows = _execute_reporting_progress(
                con,
                f"COPY (SELECT {', '.join(select_list)} FROM __csv_raw) TO '{escaped}' (FORMAT PARQUET);",
                lambda percent: report("Converting for fast queries", percent),
            ).fetchone()[0]
            logger.info(f"CSV → Parquet conversion: {path} -> {parquet_path} ({rows} rows)")
        except Exception:
            if os.path.exists(parquet_path):
                os.remove(parquet_path)
            raise
        finally:
            con.close()

    def build_reader_sql(self, file_path: str, columns: Optional[Sequence[tuple]] = None) -> str:
        """Build DuckDB read_csv_auto SQL function call with proper parameter escaping.

        ``columns`` (name, type) pairs, e.g. DESCRIBE rows of an earlier read,
        fix the column types so DuckDB does not sniff them again.
        """
        params = []

        # Delimiter
        delimiter = self._options.get("delimiter", ",")
        if delimiter == "\\t":
            delimiter = "\t"
        params.append(f"delim='{delimiter.replace(chr(39), chr(39)*2)}'")

        # Header
        header = self._options.get("header", True)
        params.append(f"header={str(header).lower()}")

        # RFC 4180 double-quote; do not rely on auto-detect (fails when quoted
        # fields with commas appear only after sample_size rows).
        params.append("quote='\"'")

        # Decimal separator
        decimal_sep = self._options.get("decimal_separator", ".")
        params.append(f"decimal_separator='{decimal_sep.replace(chr(39), chr(39)*2)}'")

        # Note: DuckDB's read_csv_auto() does NOT support a thousands_separator parameter.
        # Thousands separators in quoted numbers (e.g., "217,351") are kept as strings by
        # DuckDB. The config value is stored for potential future use but not passed to DuckDB.

        # Date and timestamp formats
        date_fmt = self._options.get("date_format", "%Y-%m-%d")
        timestamp_fmt = self._options.get("timestamp_format", "%Y-%m-%d %H:%M:%S")
        params.append(f"dateformat='{date_fmt.replace(chr(39), chr(39)*2)}'")
        params.append(f"timestampformat='{timestamp_fmt.replace(chr(39), chr(39)*2)}'")

        sample_size = self._options.get("sample_size", 1000)
        if sample_size == "full":
            sample_size = -1
        try:
            sample_size = int(sample_size)
        except (TypeError, ValueError):
            sample_size = 1000
        if sample_size == 0 or sample_size < -1:
            sample_size = 1000
        if columns is None:
            params.append(f"sample_size={sample_size}")
        else:
            # The sample now only detects the dialect; a full one would rescan the file.
            fields = ", ".join(
                f"'{name.replace(chr(39), chr(39)*2)}': '{col_type}'" for name, col_type, *_ in columns
            )
            params.append(f"columns={{{fields}}}")

        params_str = ", ".join(params)
        escaped_path = file_path.replace("'", "''")
        return (
            f"read_csv_auto('{escaped_path}', {params_str},"
            " nullstr=['', 'NULL', 'null', 'NaN', 'nan', 'N/A', 'n/a', 'NA'])"
        )

    def view_select_list(self, con, raw_view: str, describe: Sequence[tuple]) -> List[str]:
        """Optionally re-cast VARCHAR columns that are numbers with stray whitespace.

        DuckDB's CSV sniffer fails to detect a column as DOUBLE when values
        have trailing whitespace (e.g. "123.5 "), falling back to VARCHAR,
        even though leading whitespace and TRY_CAST both parse it fine. When
        trim_numeric_whitespace is on, any VARCHAR column that fully
        round-trips through TRIM + TRY_CAST(... AS DOUBLE) is re-cast so
        numeric CSV data with stray whitespace still gets a numeric type.
        """
        varchar_cols = (
            [row[0] for row in describe if row[1].upper() == "VARCHAR"]
            if self._options.get("trim_numeric_whitespace", False)
            else []
        )

        numeric_cols = set()
        if varchar_cols:
            q = quote_identifier
            checks = ", ".join(
                f'COUNT(*) FILTER (WHERE {q(c)} IS NOT NULL AND TRY_CAST(TRIM({q(c)}) AS DOUBLE) IS NULL) '
                f'AS {q(c + "__bad")}, '
                f'COUNT(*) FILTER (WHERE {q(c)} IS NOT NULL) AS {q(c + "__present")}'
                for c in varchar_cols
            )
            check_result = con.execute(f"SELECT {checks} FROM {raw_view};").fetchone()
            column_names = [desc[0] for desc in con.description]
            checks_by_col = dict(zip(column_names, check_result))
            numeric_cols = {
                c for c in varchar_cols
                if checks_by_col[f"{c}__present"] > 0 and checks_by_col[f"{c}__bad"] == 0
            }

        return [
            f'TRY_CAST(TRIM({quote_identifier(row[0])}) AS DOUBLE) AS {quote_identifier(row[0])}'
            if row[0] in numeric_cols else quote_identifier(row[0])
            for row in describe
        ]

    def validate(self, path: str) -> None:
        """Validate that path points to a valid, non-empty CSV file."""
        if not os.path.exists(path):
            raise FileProcessingError("Temporary file missing during validation.")
        with open(path, "rb") as f:
            sample_bytes = f.read(_CSV_SNIFF_BYTES)
        sample = sample_bytes.decode("utf-8", errors="ignore")
        if not sample or not sample.strip():
            raise InvalidInputError("Uploaded CSV file is empty or unreadable.")
        try:
            csv.Sniffer().sniff(sample)
        except csv.Error:
            try:
                next(csv.reader(sample.splitlines()))
            except Exception:
                raise InvalidInputError(
                    "Uploaded file does not appear to be valid CSV."
                )
