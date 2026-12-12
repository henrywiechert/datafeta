# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Record types of a JSON records file (NDJSON, or an array of objects).

Log and trace streams often interleave different kinds of records, told apart
by a field such as ``"type"`` or ``"record"``. Loaded as one table, every
column of every kind sits on every row, mostly NULL. When a file has such a
field and its kinds really differ in shape, each kind becomes a part.
"""
import re
from dataclasses import dataclass
from typing import Dict, List, Optional, Set, Tuple

import duckdb

from .base import PartInfo
from .json_sections import unique_name
from .json_source import objects_sql

# Records sampled to find candidate type fields; the chosen one is then checked on all records.
_SAMPLE_RECORDS = 1000
_MAX_TYPES = 20
# Longer strings are never type values (in JSON text, quotes included).
_MAX_TYPE_VALUE_CHARS = 256
# Share of sampled records that must carry the type field.
_MIN_PRESENCE = 0.9
# Kinds that each use, on average, more than this share of all keys share one
# shape (e.g. log lines by level): they stay one table.
_MAX_MEAN_KEY_SHARE = 0.75
# Distinct (type, key set) combinations beyond which the records are too irregular to split.
_MAX_SHAPES = 1000
# Candidates fully scanned before giving up.
_MAX_CANDIDATES = 3
# Common names of type fields, preferred over other candidates.
_TYPE_FIELD_NAMES = (
    "type", "record", "kind", "event", "_type", "@type",
    "recordType", "record_type", "eventType", "event_type", "msgType", "msg_type",
)
# Type fields are referenced in a JSON path, so names are limited to safe characters.
_FIELD_NAME_RE = re.compile(r"^[\w@$-]+$")
# Part of the records without a type value (renamed if a type has the name).
_OTHER = "other"


def _sql_string(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


@dataclass(frozen=True)
class RecordType:
    """The records of one kind, loaded as their own table."""
    name: str
    objects: str     # read_json_objects call over the file
    condition: str   # SQL filter on ``json`` selecting this kind's records

    # Records are flattened as they are, with types inferred as for the whole file.
    entries = False
    sample_all = False

    @property
    def part(self) -> PartInfo:
        return PartInfo(self.name, True)

    def write_ndjson(self, con: duckdb.DuckDBPyConnection, path: str) -> None:
        """Write this kind's records, minified one per line, for the JSON records reader."""
        escaped = path.replace("'", "''")
        # Minified JSON holds no raw newlines or control characters, so the CSV
        # writer without quoting emits each record verbatim on its own line.
        con.execute(
            f"COPY (SELECT json(json) FROM {self.objects} WHERE {self.condition}) "
            f"TO '{escaped}' (FORMAT CSV, HEADER false, QUOTE '', ESCAPE '', DELIMITER '\x01');"
        )


def _candidates(sample: List[Tuple[int, str, Optional[str]]], records: int) -> List[str]:
    """Fields that may tell the kinds apart, best first: present in nearly every
    sampled record, always a non-empty string, with few, repeating values.

    ``sample`` holds (record, key, value) of the sampled records' top-level
    fields; the value is None unless it is a short string.
    """
    values: Dict[str, Optional[Set[str]]] = {}
    present: Dict[str, int] = {}
    for _, key, value in sample:
        if not _FIELD_NAME_RE.match(key):
            continue
        present[key] = present.get(key, 0) + 1
        seen = values.setdefault(key, set())
        if seen is None:
            continue
        if value:
            seen.add(value)
        if not value or len(seen) > _MAX_TYPES:
            values[key] = None
    candidates = [
        key for key, seen in values.items()
        if seen is not None
        and present[key] >= _MIN_PRESENCE * records
        and 2 <= len(seen) <= records / 2
    ]
    return sorted(candidates, key=lambda k: (k not in _TYPE_FIELD_NAMES, -present[k], len(values[k])))


def _type_expr(field: str) -> str:
    """The record's type: the field's value when a non-empty string, else NULL."""
    path = _sql_string(f'$."{field}"')
    return f"CASE WHEN json_type(json, {path}) = 'VARCHAR' THEN nullif(json_extract_string(json, {path}), '') END"


def _shapes(con: duckdb.DuckDBPyConnection, objects: str, type_expr: str) -> Optional[Dict[Optional[str], Set[str]]]:
    """The keys of each type over all records; None when too irregular."""
    rows = con.execute(
        f"SELECT DISTINCT {type_expr}, list_sort(json_keys(json)) FROM {objects} LIMIT {_MAX_SHAPES + 1}"
    ).fetchall()
    if len(rows) > _MAX_SHAPES:
        return None
    shapes: Dict[Optional[str], Set[str]] = {}
    for record_type, keys in rows:
        shapes.setdefault(record_type, set()).update(keys)
    return shapes


def _differ_in_shape(shapes: Dict[Optional[str], Set[str]]) -> bool:
    typed = [t for t in shapes if t is not None]
    if not 2 <= len(typed) <= _MAX_TYPES:
        return False
    all_keys = set().union(*shapes.values())
    mean_share = sum(len(keys) / len(all_keys) for keys in shapes.values()) / len(shapes)
    return mean_share <= _MAX_MEAN_KEY_SHARE


def record_types(con: duckdb.DuckDBPyConnection, path: str, json_format: str) -> Optional[List[RecordType]]:
    """The record types of a records file, in order of first appearance, or None
    when the records are of one kind (or too irregular to tell)."""
    objects = objects_sql(path, json_format)
    sampled = f"(SELECT row_number() OVER () AS i, json FROM (SELECT json FROM {objects} LIMIT {_SAMPLE_RECORDS}))"
    records, non_objects = con.execute(
        f"SELECT count(*), count(*) FILTER (WHERE json_type(json) <> 'OBJECT') FROM {sampled}"
    ).fetchone()
    if not records or non_objects:
        return None
    # Only top-level keys and short strings leave DuckDB: records can be large.
    sample = con.execute(
        f"SELECT o.i, e.key, CASE WHEN e.type = 'VARCHAR' AND length(e.value) <= {_MAX_TYPE_VALUE_CHARS} "
        f"THEN e.value ->> '$' END FROM {sampled} AS o, json_each(o.json) AS e ORDER BY o.i"
    ).fetchall()

    for field in _candidates(sample, records)[:_MAX_CANDIDATES]:
        type_expr = _type_expr(field)
        shapes = _shapes(con, objects, type_expr)
        if shapes is None or not _differ_in_shape(shapes):
            continue
        first_seen: Dict[str, int] = {}
        for i, key, value in sample:
            if key == field:
                first_seen.setdefault(value, i)
        order = sorted(
            (t for t in shapes if t is not None),
            key=lambda t: (first_seen.get(t, records + 1), t),
        )
        types = [
            RecordType(t, objects, f"{type_expr} = {_sql_string(t)}")
            for t in order
        ]
        if None in shapes:
            other = unique_name(_OTHER, {t.lower() for t in order})
            types.append(RecordType(other, objects, f"{type_expr} IS NULL"))
        return types
    return None
