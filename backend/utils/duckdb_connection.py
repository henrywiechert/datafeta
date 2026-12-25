# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Opening DuckDB connections."""

import duckdb


def connect_duckdb(database: str = ":memory:") -> duckdb.DuckDBPyConnection:
    """Open a DuckDB database with UTC as its time zone.

    DuckDB takes the time zone of the machine by default, and truncates and
    extracts the parts of a TIMESTAMPTZ in it: in Berlin, the bin of January
    would start on December 31, 23:00 UTC. The zone is passed as configuration
    because a plain SET does not reach the cursors of the connection.
    """
    return duckdb.connect(database=database, config={"TimeZone": "UTC"})
