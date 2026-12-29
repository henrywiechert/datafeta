# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Queries on a plain ClickHouse Date column, as a whole and by its parts."""

from unittest.mock import MagicMock

import pytest

from backend.connectors.base import Column
from backend.models.query import Dimension, Filter, Measure, QueryDescription, WindowCalc
from backend.services.query_service import QueryService


def _sql(dimension=None, filters=(), data_type="Date", db_type="clickhouse", measure=None, **kwargs):
    connector = MagicMock()
    connector.list_columns.return_value = [
        Column(name="day", data_type=data_type),
        Column(name="region", data_type="String"),
    ]
    description = QueryDescription(
        target_table="sales",
        target_database="shop",
        dimensions=[dimension or Dimension(field="region", flavour="discrete")],
        measures=[measure or Measure(field="*", aggregation="count", alias="n")],
        filters=list(filters),
        **kwargs,
    )
    sql, _ = QueryService().translate_to_sql(
        description, table_name="sales", db_type=db_type,
        with_optimization=False, connector=connector,
    )
    return sql


def test_whole_date_is_returned_as_a_timestamp():
    """Arrow hands a Date to the client as a day number, which it reads as 1970."""
    sql = _sql(Dimension(field="day", flavour="continuous", date_mode="timeline"))

    assert "toDateTime64(`sales`.`day`,0,'UTC') `day`" in sql
    assert "GROUP BY toDateTime64(`sales`.`day`,0,'UTC')" in sql


def test_whole_datetime_is_still_returned_as_is():
    sql = _sql(
        Dimension(field="day", flavour="continuous", date_mode="timeline"),
        data_type="DateTime",
    )

    assert "toDateTime64" not in sql


def test_date_range_filter_reads_the_bare_column():
    """A converted column could not use the primary key or partitions.  The table
    prefix keeps ClickHouse from reading the converted SELECT alias instead."""
    sql = _sql(
        Dimension(field="day", flavour="continuous", date_mode="timeline"),
        [Filter(field="day", operator=">=", value="2024-02-05 00:00:00.000", date_mode="timeline")],
    )

    assert "`sales`.`day`>='2024-02-05'" in sql


@pytest.mark.parametrize("date_mode", ["timeline", None])
def test_date_range_filter_compares_dates_without_time(date_mode):
    """ClickHouse would compare midnight in the time zone of the server: a day off."""
    sql = _sql(filters=[
        Filter(field="day", operator=">=", value="2024-01-18T00:00:00.000Z", date_mode=date_mode),
        Filter(field="day", operator="<=", value="2024-01-19T23:59:59.999Z", date_mode=date_mode),
    ])

    assert "`sales`.`day`>='2024-01-18'" in sql
    assert "`sales`.`day`<='2024-01-19'" in sql


@pytest.mark.parametrize("data_type, base_type", [
    ("DateTime", "DateTime"),
    ("Nullable(DateTime64(6, 'UTC'))", "DateTime64(6, 'UTC')"),
])
def test_list_filter_on_a_timestamp_gets_the_type_of_the_column(data_type, base_type):
    """ClickHouse cannot read a time zone in the text of an IN list."""
    sql = _sql(data_type=data_type, filters=[Filter(
        field="day", operator="not in",
        value=["2024-01-18T10:00:00.123456Z", "2024-01-18T10:00:01+00:00", "2024-01-18T10:00:02"],
    )])

    assert f"CAST(parseDateTime64BestEffort('2024-01-18T10:00:00.123456Z', 6) AS {base_type})" in sql
    assert f"CAST(parseDateTime64BestEffort('2024-01-18T10:00:01+00:00', 6) AS {base_type})" in sql
    assert ",'2024-01-18T10:00:02')" in sql


def test_date_list_filter_compares_dates_without_time():
    """ClickHouse cannot read '2024-01-18T00:00:00' as a Date."""
    for date_mode in ("timeline", None):
        sql = _sql(filters=[Filter(
            field="day", operator="in", date_mode=date_mode,
            value=["2024-01-18T00:00:00", "2024-01-19 00:00:00.000", "2024-01-20", None],
        )])

        assert "`sales`.`day` IN ('2024-01-18','2024-01-19','2024-01-20')" in sql
        assert "`sales`.`day` IS NULL" in sql


def test_list_filter_on_a_datetime_keeps_the_time():
    sql = _sql(
        filters=[Filter(field="day", operator="in", value=["2024-01-18T10:00:00"], date_mode="timeline")],
        data_type="DateTime",
    )

    assert "IN ('2024-01-18T10:00:00')" in sql


def test_date_part_filter_converts_the_date():
    sql = _sql(filters=[
        Filter(field="day", operator="in", value=[3, 4], date_part="month", date_mode="distinct"),
    ])

    assert "toMonth(toTimeZone(toDateTime64(`sales`.`day`,0,'UTC'),'UTC')) IN (3,4)" in sql


@pytest.mark.parametrize("aggregation,expected", [
    ("min", "MIN(`day`)"),
    ("max", "MAX(`day`)"),
    ("arg_max", "argMax(`day`,`region`)"),
    ("arg_min", "argMin(`day`,`region`)"),
])
@pytest.mark.parametrize("date_mode", [None, "timeline"])
def test_date_measure_is_returned_as_a_timestamp(aggregation, expected, date_mode):
    """Regression: the day number of the Date was shown as a time on 1970-01-01.

    The conversion is outside the aggregate: inside, ClickHouse has to read all
    rows instead of taking MIN and MAX of a partition key from its metadata."""
    sql = _sql(measure=Measure(
        field="day", aggregation=aggregation, alias="m", date_mode=date_mode,
        aggregation_arg="region" if aggregation.startswith("arg_") else None,
    ))

    assert f"toDateTime64({expected},0,'UTC') `m`" in sql


def test_other_measures_are_not_converted():
    count = Measure(field="day", aggregation="count_distinct", alias="m")
    largest = Measure(field="day", aggregation="max", alias="m")

    assert "toDateTime64" not in _sql(measure=count)
    assert "toDateTime64" not in _sql(measure=largest, data_type="DateTime")
    assert "toDateTime64" not in _sql(measure=largest, data_type="Int32")
    assert "toDateTime64" not in _sql(measure=largest, data_type="DATE", db_type="duckdb")
    assert "toDateTime64" not in _sql(
        measure=largest, column_casts={"day": {"cast_type": "VARCHAR"}}
    )


def test_table_calculations_compute_with_days():
    def sql(function):
        return _sql(measure=Measure(
            field="day", aggregation="max", alias="m",
            window_calc=WindowCalc(function=function, order_by_field="region"),
        ))

    assert "toDateTime64" not in sql("difference")
    # Only hides values, so what is left has to be a timestamp.
    assert "toDateTime64(MAX(`day`),0,'UTC') `m`" in sql("first_only")


@pytest.mark.parametrize("operator", ["in", "not in"])
def test_list_of_periods_on_a_timeline_is_compared_as_timestamps(operator):
    """ClickHouse needs the type of the period in the list and cannot read its time zone."""
    sql = _sql(
        filters=[Filter(field="day", operator=operator, value=["2025-01-01T00:00:00.000Z", None],
                        date_part="month", date_mode="timeline")],
        data_type="DateTime",
    )

    assert "toDateTime64(toDateTime64(toStartOfMonth(" in sql
    assert "IN (parseDateTime64BestEffort('2025-01-01T00:00:00.000Z', 6, 'UTC'))" in sql


def test_list_of_date_part_numbers_is_compared_as_is():
    sql = _sql(
        filters=[Filter(field="day", operator="in", value=[1], date_part="month", date_mode="distinct")],
        data_type="DateTime",
    )

    assert "IN (1)" in sql
    assert "parseDateTime64BestEffort" not in sql
