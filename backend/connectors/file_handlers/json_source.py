# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Raw access to an uploaded JSON file, shared by the JSON handler modules."""
import os

import duckdb

_JSON_SNIFF_BYTES = 4096
# Bounds of maximum_object_size for DuckDB's JSON readers: DuckDB's 16 MB default
# and the upload ceiling (1 GB).
_MIN_OBJECT_BYTES = 16 * 1024 * 1024
_MAX_OBJECT_BYTES = 1024 * 1024 * 1024
# A limit of exactly the file size makes DuckDB reject newline-delimited files
# that don't end with a newline.
_HEADROOM_BYTES = 1024 * 1024


def max_object_bytes(path: str) -> int:
    """maximum_object_size for reading ``path``: the file's size plus headroom.

    DuckDB sizes its read buffers by this limit, so always asking for the upload
    ceiling runs out of memory on small machines, even for tiny files.
    """
    return min(max(os.path.getsize(path) + _HEADROOM_BYTES, _MIN_OBJECT_BYTES), _MAX_OBJECT_BYTES)


def sniff(path: str) -> str:
    """Start of the file as text, without UTF-8 BOM and leading whitespace."""
    with open(path, "rb") as f:
        sample_bytes = f.read(_JSON_SNIFF_BYTES)
    return sample_bytes.decode("utf-8", errors="ignore").lstrip("﻿").lstrip()


def objects_sql(path: str, json_format: str) -> str:
    """DuckDB read_json_objects call: one row per top-level JSON value (column ``json``)."""
    escaped_path = path.replace("'", "''")
    return (
        f"read_json_objects('{escaped_path}', format='{json_format}', "
        f"maximum_object_size={max_object_bytes(path)})"
    )


def is_single_object(con: duckdb.DuckDBPyConnection, path: str) -> bool:
    """Whether a ".json" file holds one top-level object (not an array or NDJSON records)."""
    if not sniff(path).startswith("{"):
        return False
    objects = objects_sql(path, "auto")
    return con.execute(f"SELECT count(*) FROM (SELECT 1 FROM {objects} LIMIT 2)").fetchone()[0] == 1
