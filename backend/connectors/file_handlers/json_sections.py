# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Top-level sections of a JSON document, each loaded as its own table.

A single object wrapping one array plus small metadata (Chrome Trace Format,
API responses) is one table: the metadata repeats on each row. Any other
single object is a document of independent sections - several arrays, or
large maps such as a git statistics report - and each top-level key becomes
its own table. Flattening such a document as one record would zip its
unrelated arrays together and repeat every map on every row.
"""
import json
from dataclasses import dataclass
from typing import List, Optional, Sequence, Set, Tuple

import duckdb
from duckdb.sqltypes import DuckDBPyType

from .base import PartInfo, quote_identifier
from .json_flatten import expandable_fields
from .json_source import objects_sql

# A single object with at most one top-level array is a wrapper (one table)
# while its other values stay below this size: they repeat on every row, so
# beyond it they are data, not metadata, and the object is split into sections.
_WRAPPER_FIELDS_MAX_BYTES = 64 * 1024
# Part holding a document's top-level scalars (renamed if a section has the name).
_SUMMARY_SECTION = "summary"


def unique_name(base: str, taken: Set[str]) -> str:
    """``base``, or ``base_1``, ``base_2``... - the first not in ``taken``
    (lower-cased names; DuckDB identifiers are case-insensitive). Claims it."""
    name, n = base, 0
    while name.lower() in taken:
        n += 1
        name = f"{base}_{n}"
    taken.add(name.lower())
    return name


def entry_select_sql(columns: Sequence[Tuple[str, DuckDBPyType]], source: str) -> str:
    """Shape a section's entries - ``{key|index, value}`` records - into rows.

    Map values are exploded into further key columns (long format: one row per
    leaf, e.g. author -> file -> count becomes key, key_2, value), and a struct
    value's fields become columns of their own. The record flattening then
    applies to the result as to any JSON records.
    """
    (key_name, _), (_, value_type) = columns
    levels = 1
    sql = f'SELECT {quote_identifier(key_name)} AS __k1, "value" AS __v FROM {source}'
    while value_type.id == 'map':
        levels += 1
        outer = ", ".join(f"__k{i}" for i in range(1, levels))
        # An empty map keeps its row (NULL key and value) instead of vanishing.
        keys = "CASE WHEN cardinality(__v) > 0 THEN map_keys(__v) ELSE [NULL] END"
        values = "CASE WHEN cardinality(__v) > 0 THEN map_values(__v) ELSE [NULL] END"
        sql = (
            f"SELECT {outer}, UNNEST({keys}) AS __k{levels}, UNNEST({values}) AS __v "
            f"FROM ({sql}) AS __level{levels}"
        )
        value_type = dict(value_type.children)['value']

    fields = expandable_fields(value_type)
    value_cols = [(f"__v.{quote_identifier(f)}", f) for f in fields] if fields else [("__v", "value")]
    taken = {name.lower() for _, name in value_cols}
    level_names = iter(n for n in ["key"] + [f"key_{i}" for i in range(2, levels + 1)] if n != key_name)
    key_cols = [("__k1", unique_name(key_name, taken))]
    key_cols += [(f"__k{i}", unique_name(next(level_names), taken)) for i in range(2, levels + 1)]
    select = ", ".join(f"{expr} AS {quote_identifier(name)}" for expr, name in key_cols + value_cols)
    return f"SELECT {select} FROM ({sql}) AS __entries"


@dataclass(frozen=True)
class Section:
    """A top-level part of a JSON document, loaded as its own table."""
    name: str
    kind: str        # "summary" (the scalars), "object" (row per key) or "array" (row per element)
    size: int        # entries; an empty section cannot be selected
    pos: int = 0     # position in __json_top (object / array sections)

    # Entries are records; their types are inferred from all of them, as the
    # document itself was (a single JSON record is inferred in full).
    sample_all = True

    @property
    def part(self) -> PartInfo:
        return PartInfo(self.name, self.size > 0, None if self.size else "empty")

    @property
    def entries(self) -> bool:
        """Whether the written records are ``{key|index, value}`` entries (see entry_select_sql)."""
        return self.kind != "summary"

    def write_ndjson(self, con: duckdb.DuckDBPyConnection, path: str) -> None:
        """Write the section as NDJSON records for the JSON records reader."""
        if self.kind == "summary":
            # One record of the scalars; values are JSON text and written verbatim.
            rows = con.execute(
                "SELECT key, value FROM __json_top "
                "WHERE coalesce(json_type(value), 'NULL') NOT IN ('OBJECT', 'ARRAY') ORDER BY pos"
            ).fetchall()
            with open(path, "w", encoding="utf-8") as f:
                f.write("{" + ",".join(f"{json.dumps(k)}:{v or 'null'}" for k, v in rows) + "}\n")
            return
        if self.kind == "object":
            entries = (
                'SELECT UNNEST(map_keys(m)) AS "key", UNNEST(map_values(m)) AS "value" '
                f"FROM (SELECT CAST(value AS MAP(VARCHAR, JSON)) AS m FROM __json_top WHERE pos = {self.pos})"
            )
        else:
            entries = (
                'SELECT generate_subscripts(l, 1) AS "index", UNNEST(l) AS "value" '
                f"FROM (SELECT CAST(value AS JSON[]) AS l FROM __json_top WHERE pos = {self.pos})"
            )
        escaped = path.replace("'", "''")
        con.execute(f"COPY ({entries}) TO '{escaped}' (FORMAT JSON);")


def document_sections(con: duckdb.DuckDBPyConnection, path: str) -> Optional[List[Section]]:
    """The sections of a single-object JSON file, or None when the file is one table.

    Leaves the document's top-level entries in the ``__json_top`` table
    (pos, key, value as JSON text) for Section.write_ndjson.
    """
    objects = objects_sql(path, "auto")
    try:
        con.execute(
            "CREATE OR REPLACE TEMPORARY TABLE __json_top AS "
            "SELECT generate_subscripts(map_keys(m), 1) AS pos, "
            "UNNEST(map_keys(m)) AS key, UNNEST(map_values(m)) AS value "
            f"FROM (SELECT CAST(json AS MAP(VARCHAR, JSON)) AS m FROM {objects})"
        )
    except duckdb.InvalidInputException:
        return None  # e.g. duplicate keys: let the records reader report or cope
    top = con.execute(
        "SELECT pos, key, coalesce(json_type(value), 'NULL'), "
        "CASE json_type(value) WHEN 'OBJECT' THEN len(json_keys(value)) "
        "WHEN 'ARRAY' THEN json_array_length(value) END, "
        "coalesce(length(value::VARCHAR), 4) "
        "FROM __json_top ORDER BY pos"
    ).fetchall()

    arrays = sum(1 for _, _, kind, _, _ in top if kind == 'ARRAY')
    other_bytes = sum(size for _, _, kind, _, size in top if kind != 'ARRAY')
    if arrays <= 1 and other_bytes <= _WRAPPER_FIELDS_MAX_BYTES:
        # Records wrapped with small metadata: one table, as before. Free the
        # copy of the document before the records reader parses it again.
        con.execute("DROP TABLE __json_top")
        return None

    nested = [
        Section(key, "object" if kind == 'OBJECT' else "array", entries, pos)
        for pos, key, kind, entries, _ in top
        if kind in ('OBJECT', 'ARRAY')
    ]
    scalars = len(top) - len(nested)
    if not scalars:
        return nested
    summary_name = unique_name(_SUMMARY_SECTION, {s.name.lower() for s in nested})
    return [Section(summary_name, "summary", scalars)] + nested
