# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Queries on a plain ClickHouse Date column, as a whole and by its parts."""

from unittest.mock import MagicMock

from backend.connectors.base import Column
from backend.models.query import Dimension, Filter, Measure, QueryDescription
from backend.services.query_service import QueryService


def _sql(dimension=None, filters=(), data_type="Date", db_type="clickhouse"):
    connector = MagicMock()
    connector.list_columns.return_value = [
        Column(name="day", data_type=data_type),
        Column(name="region", data_type="String"),
    ]
    description = QueryDescription(
        target_table="sales",
        target_database="shop",
        dimensions=[dimension or Dimension(field="region", flavour="discrete")],
        measures=[Measure(field="*", aggregation="count", alias="n")],
        filters=list(filters),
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

    assert "`sales`.`day`>=parseDateTime64BestEffort('2024-02-05 00:00:00.000', 6)" in sql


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
