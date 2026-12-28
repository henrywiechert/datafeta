# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""LIKE filters on columns that are not text, which databases refuse to match."""

from unittest.mock import MagicMock

import duckdb
import pytest

from backend.connectors.base import Column
from backend.models.query import Dimension, Filter, QueryDescription
from backend.services.query_service import QueryService

ROWS = """(VALUES
    (1, 1000, 5.0::DOUBLE, 5.50::DECIMAL(10, 2), 'a1'),
    (2, 1010, 5.5::DOUBLE, 5.00::DECIMAL(10, 2), 'a2'),
    (3, 2000, 100.0::DOUBLE, 7.25::DECIMAL(10, 2), 'b1'),
    (4, NULL, NULL, NULL, NULL)) AS rows(id, whole, float, price, name)"""


def _sql(field, operator, value, data_type, db_type="duckdb", **kwargs):
    connector = MagicMock()
    connector.list_columns.return_value = [Column(name=field, data_type=data_type)]
    description = QueryDescription(
        target_table="t",
        target_database="db" if db_type == "clickhouse" else None,
        dimensions=[Dimension(field="id", flavour="discrete")],
        filters=[Filter(field=field, operator=operator, value=value)],
        **kwargs,
    )
    sql, _ = QueryService().translate_to_sql(
        description, table_name="t", db_type=db_type, with_optimization=False, connector=connector,
    )
    return sql


@pytest.mark.parametrize("field, operator, value, data_type, expected", [
    ("whole", "like", "10%", "INTEGER", [1, 2]),
    ("whole", "ilike", "2000", "INTEGER", [3]),
    ("whole", "not like", "10%", "INTEGER", [3]),
    # As the value list shows them: 5, 5.5 and 100, not 5.0, 5.50 and 100.0
    ("float", "like", "5", "DOUBLE", [1]),
    ("float", "like", "%.5", "DOUBLE", [2]),
    ("float", "like", "%00", "DOUBLE", [3]),
    ("price", "like", "5.5", "DECIMAL(10,2)", [1]),
    ("price", "like", "5", "DECIMAL(10,2)", [2]),
    ("price", "like", "%.25", "DECIMAL(10,2)", [3]),
    ("name", "like", "a%", "VARCHAR", [1, 2]),
])
def test_pattern_finds_rows(field, operator, value, data_type, expected):
    with duckdb.connect() as connection:
        connection.execute(f"CREATE TABLE t AS SELECT * FROM {ROWS}")
        found = connection.execute(_sql(field, operator, value, data_type)).fetchall()

    assert sorted(row[0] for row in found) == expected


def test_clickhouse_converts_numbers_and_leaves_text_to_its_index():
    number = _sql("whole", "like", "10%", "Nullable(Int32)", "clickhouse")
    text = _sql("name", "like", "a%", "LowCardinality(String)", "clickhouse")

    assert "toString(`t`.`whole`) LIKE '10%'" in number
    assert "`name` LIKE 'a%'" in text
    assert "toString" not in text


def test_text_column_with_a_cast_is_converted_back():
    casts = {"name": {"cast_type": "DOUBLE"}}

    assert "CAST(CAST(\"name\" AS DOUBLE) AS VARCHAR) LIKE '1%'" in _sql(
        "name", "like", "1%", "VARCHAR", column_casts=casts
    )
