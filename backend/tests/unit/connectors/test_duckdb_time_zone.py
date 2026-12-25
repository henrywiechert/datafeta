# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Date parts are in UTC, whatever the time zone of the server is."""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[3]

# DuckDB reads the machine's time zone once per process, so another zone needs
# a process of its own.
_FILE_CONNECTOR_SCRIPT = """
import json, sys
from pypika import Field
from backend.connectors.file_connector import FileConnector
from backend.services.datetime_service import DateTimeService

connector = FileConnector()
connector.connect({"file_path": sys.argv[1], "original_filename": "events.csv"})
table = connector.list_tables("")[0].name

def part(date_part, mode):
    expr = DateTimeService.get_datetime_part_expression(Field("ts"), date_part, mode, "duckdb")
    sql = f"SELECT {expr.get_sql(quote_char=chr(34))} AS v FROM {table}"
    return str(connector.fetch_data_arrow(sql).column("v").cast("int64")[0].as_py())

print(json.dumps([part("month", "timeline"), part("day", "timeline"), part("hour", "distinct")]))
"""

_CURSOR_SCRIPT = """
import json
from backend.utils.duckdb_connection import connect_duckdb

con = connect_duckdb()
sql = "SELECT current_setting('TimeZone')"
print(json.dumps([con.execute(sql).fetchone()[0], con.cursor().execute(sql).fetchone()[0]]))
"""


def _run(script: str, time_zone: str, *args: str):
    env = {**os.environ, "TZ": time_zone, "PYTHONPATH": str(BACKEND_DIR.parent)}
    result = subprocess.run(
        [sys.executable, "-c", script, *args], env=env, capture_output=True, text=True, timeout=60
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.splitlines()[-1])


@pytest.mark.parametrize("time_zone", ["Europe/Berlin", "America/New_York", "UTC"])
def test_date_parts_of_a_file_do_not_depend_on_the_server(tmp_path, time_zone):
    path = tmp_path / "events.csv"
    path.write_text("ts,n\n2025-01-15 23:30:00,1\n")

    month, day, hour = _run(_FILE_CONNECTOR_SCRIPT, time_zone, str(path))

    assert month == "1735689600000000"  # 2025-01-01 00:00 UTC
    assert day == "1736899200000000"  # 2025-01-15 00:00 UTC
    assert hour == "23"


def test_cursors_use_utc_too():
    # A plain SET would only reach the connection, not the cursors that the
    # HuggingFace and InfluxDB connectors use for each query.
    assert _run(_CURSOR_SCRIPT, "Europe/Berlin") == ["UTC", "UTC"]


def test_connectors_open_duckdb_through_the_helper():
    offenders = [
        str(path.relative_to(BACKEND_DIR))
        for path in (BACKEND_DIR / "connectors").rglob("*.py")
        if "duckdb.connect(" in path.read_text(encoding="utf-8")
    ]
    assert offenders == []
