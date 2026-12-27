# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Casts of measures in ClickHouse UNION queries."""

from unittest.mock import MagicMock

import pytest

from backend.connectors.base import Column
from backend.models.data_source import UnionTableDefinition, VirtualColumnDefinition, VirtualTableDefinition
from backend.models.query import Dimension, Measure, QueryDescription, WindowCalc
from backend.services.query_components.union.measure_casts import clickhouse_measure_casts
from backend.services.query_service import QueryService

TIMESTAMP = "DateTime64(6, 'UTC')"
NUMBER = ("Float64",)
TEXT = ("String",)
# A Date cast to a number directly would be a number of days.
SECONDS_OF_DATE = (TIMESTAMP, "Float64")


def _measure(aggregation="arg_max", field="value", **kwargs):
    if aggregation.startswith("arg_"):
        kwargs.setdefault("aggregation_arg", "ts")
    return Measure(field=field, aggregation=aggregation, alias="m", **kwargs)


def _casts(measure, *data_types, **kwargs):
    return clickhouse_measure_casts(measure, [{"value": t} for t in data_types], **kwargs)


@pytest.mark.parametrize("aggregation", ["min", "max", "arg_max", "arg_min"])
@pytest.mark.parametrize("data_type,expected", [
    ("String", TEXT),
    ("LowCardinality(Nullable(String))", TEXT),
    ("FixedString(3)", TEXT),
    ("Enum8('a' = 1)", TEXT),
    ("UUID", TEXT),
    ("Date", SECONDS_OF_DATE),
    ("Nullable(Date32)", SECONDS_OF_DATE),
    ("DateTime('Europe/Berlin')", NUMBER),
    ("DateTime64(3)", NUMBER),
    ("UInt64", NUMBER),
    ("Nullable(Float32)", NUMBER),
    ("Decimal(18, 4)", NUMBER),
    ("Bool", NUMBER),
])
def test_value_aggregations_keep_the_kind_of_the_column(aggregation, data_type, expected):
    assert _casts(_measure(aggregation), data_type) == expected


@pytest.mark.parametrize("aggregation", ["sum", "avg", "median", "count", "count_distinct"])
def test_other_aggregations_are_numbers(aggregation):
    assert _casts(_measure(aggregation), "String") == NUMBER


def test_branches_with_different_types_share_one():
    assert _casts(_measure(), "Date", "DateTime64(3)") == SECONDS_OF_DATE
    assert _casts(_measure(), "Int32", "Float64") == NUMBER
    assert _casts(_measure(), "Int32", "String") == TEXT


def test_unknown_types_stay_numbers():
    assert clickhouse_measure_casts(_measure(), [{}, {}]) == NUMBER


def test_date_mode_decides_over_the_column_type():
    assert _casts(_measure("min", date_mode="timeline"), "String") == (TIMESTAMP,)
    assert _casts(_measure("min", date_mode="timeline", date_part="month"), "DateTime") == (TIMESTAMP,)
    assert _casts(_measure("max", date_mode="timeline"), "DateTime64(9)") == ("DateTime64(9, 'UTC')",)
    assert _casts(_measure("min", date_mode="distinct", date_part="month"), "DateTime") == NUMBER


def test_cast_decides_over_the_column_type():
    assert _casts(_measure(), "String", column_casts={"value": {"cast_type": "DOUBLE"}}) == NUMBER
    assert _casts(_measure(), "Int32", column_casts={"value": {"cast_type": "VARCHAR"}}) == TEXT


@pytest.mark.parametrize("output_type,expected", [
    ("text", TEXT), ("VARCHAR", TEXT), ("datetime", SECONDS_OF_DATE),
    ("numeric", NUMBER), ("DOUBLE", NUMBER), (None, NUMBER),
])
def test_virtual_columns_use_their_output_type(output_type, expected):
    column = VirtualColumnDefinition(name="value", expression="a", output_type=output_type)
    assert clickhouse_measure_casts(_measure(), [{}], [column]) == expected


def test_table_calculations_compute_with_numbers():
    def measure(function):
        return _measure("max", window_calc=WindowCalc(function=function, order_by_field="region"))

    assert _casts(measure("difference"), "Date") == ("Date32", "Float64")
    assert _casts(measure("difference"), "Date", "DateTime") == NUMBER
    assert _casts(measure("difference"), "DateTime") == NUMBER
    # Only hides values.
    assert _casts(measure("first_only"), "String") == TEXT
    assert _casts(measure("first_only"), "Date") == SECONDS_OF_DATE


def _union_sql(db_type, columns_by_table):
    connector = MagicMock()
    connector.list_columns.side_effect = lambda database, table: [
        Column(name=name, data_type=data_type) for name, data_type in columns_by_table[table].items()
    ]
    sql, _ = QueryService().translate_to_sql(
        QueryDescription(
            target_table="t1",
            target_database="shop",
            dimensions=[Dimension(field="region", flavour="discrete")],
            measures=[
                _measure(field="status"),
                Measure(field="amount", aggregation="sum", alias="total"),
            ],
            virtual_table=VirtualTableDefinition(
                primary_table="t1", mode="union",
                union_tables=[UnionTableDefinition(table_name="t2")],
            ),
        ),
        table_name="t1", db_type=db_type, with_optimization=False, connector=connector,
    )
    return sql


_COMMON = {"region": "String", "ts": "DateTime", "amount": "Int32"}


def test_latest_text_value_is_not_cast_to_a_number():
    """Regression: the cast to Nullable(Float64) turned every text into NULL."""
    columns = {**_COMMON, "status": "String"}
    sql = _union_sql("clickhouse", {"t1": columns, "t2": columns})

    assert sql.count("CAST(argMax(`status`,`ts`) AS Nullable(String)) AS `m`") == 2
    assert sql.count("AS Nullable(Float64)) AS `total`") == 2


def test_missing_text_measure_has_the_type_of_the_other_branch():
    """Regression: a Float64 NULL and a String have no common type."""
    # Each table has one measure of its own; a table with none would be left out.
    sql = _union_sql("clickhouse", {
        "t1": {"region": "String", "ts": "DateTime", "status": "String"},
        "t2": {"region": "String", "amount": "Int32"},
    })

    assert "CAST(argMax(`status`,`ts`) AS Nullable(String)) AS `m`" in sql
    assert "CAST(NULL AS Nullable(String)) AS `m`" in sql
    assert "CAST(NULL AS Nullable(Float64)) AS `total`" in sql


def test_latest_date_is_sent_as_epoch_seconds():
    """Regression: the direct cast to a number gave days, shown as dates in 1970."""
    columns = {**_COMMON, "status": "Date"}
    sql = _union_sql("clickhouse", {"t1": columns, "t2": columns})

    assert sql.count(
        "CAST(CAST(toDateTime64(argMax(`status`,`ts`),0,'UTC') AS Nullable(DateTime64(6, 'UTC')))"
        " AS Nullable(Float64)) AS `m`"
    ) == 2


def test_duckdb_needs_no_cast():
    columns = {**_COMMON, "status": "VARCHAR"}
    assert "Nullable" not in _union_sql("duckdb", {"t1": columns, "t2": columns})
