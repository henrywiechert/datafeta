# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for ColumnHintService: integer columns with few distinct values."""

from unittest.mock import Mock

import duckdb
import pytest

from backend.dialects import get_dialect
from backend.models.data_source import Column, ConnectionDetails
from backend.services.column_hint_service import (
    ColumnHintService,
    MAX_DISTINCT_VALUES,
    SAMPLE_ROWS,
    clear_column_hints,
    is_integer_type,
)

CLICKHOUSE = ConnectionDetails(type="clickhouse", host="localhost")
CSV = ConnectionDetails(type="csv", file_path="/tmp/test.csv")


class _Connector:
    """A connector stand-in that can be referenced weakly, as real connectors can."""

    def __init__(self, rows=None, error=None):
        self.sql_dialect = None
        self.fetch_data = Mock(side_effect=error, return_value=(["c"], rows if rows is not None else []))


def _columns(**types) -> list:
    return [Column(name=name, data_type=data_type) for name, data_type in types.items()]


def _marked(conn_details, rows, **types) -> set:
    connector = _Connector(rows=rows)
    return ColumnHintService(connector, conn_details).few_distinct_value_columns("db", "t", _columns(**types))


class TestIntegerTypes:
    @pytest.mark.parametrize("data_type", ["INTEGER", "BIGINT", "Int32", "Nullable(UInt8)", "LowCardinality(Int16)"])
    def test_integers(self, data_type):
        assert is_integer_type(data_type)

    @pytest.mark.parametrize("data_type", ["DOUBLE", "Float64", "Decimal(10, 2)", "VARCHAR", "String", "Date", ""])
    def test_others(self, data_type):
        assert not is_integer_type(data_type)


class TestRule:
    def test_few_values_that_repeat_are_marked(self):
        assert _marked(CSV, [{"d0": 3, "n0": 344}], year="INTEGER") == {"year"}

    def test_the_limit_is_inclusive(self):
        rows = [{"d0": MAX_DISTINCT_VALUES, "n0": 1000, "d1": MAX_DISTINCT_VALUES + 1, "n1": 1000}]
        assert _marked(CSV, rows, at_limit="INTEGER", above="INTEGER") == {"at_limit"}

    def test_a_small_table_does_not_turn_every_integer_into_a_category(self):
        # Twelve monthly rows: the revenue has twelve values, the quarter four.
        rows = [{"d0": 12, "n0": 12, "d1": 4, "n1": 12}]
        assert _marked(CSV, rows, revenue="INTEGER", quarter="INTEGER") == {"quarter"}

    def test_a_column_without_values_is_left_alone(self):
        assert _marked(CSV, [{"d0": 0, "n0": 0}], empty="INTEGER") == set()

    def test_reads_rows_given_as_lists_or_named_after_their_expression(self):
        assert _marked(CSV, [[3, 344]], year="INTEGER") == {"year"}
        assert _marked(CLICKHOUSE, [{"uniqExact(`year`)": 3, "count(`year`)": 344}], year="Int32") == {"year"}


class TestQuery:
    def test_checks_only_integer_columns_on_a_bounded_sample(self):
        connector = _Connector(rows=[{"d0": 3, "n0": 9}])
        columns = _columns(year="INTEGER", price="DOUBLE", name="VARCHAR") + [
            Column(name="day", data_type="BIGINT", is_datetime=True),
        ]
        ColumnHintService(connector, CSV).few_distinct_value_columns(None, "sales", columns)

        (sql,) = [call.args[0] for call in connector.fetch_data.call_args_list]
        assert sql == (
            'SELECT COUNT(DISTINCT "year") AS "d0", COUNT("year") AS "n0" '
            f'FROM (SELECT "year" FROM "sales" LIMIT {SAMPLE_ROWS}) AS "_hint_sample"'
        )

    def test_clickhouse_gets_a_time_limit(self):
        connector = _Connector(rows=[{"d0": 3, "n0": 9}])
        ColumnHintService(connector, CLICKHOUSE).few_distinct_value_columns("shop", "sales", _columns(year="Int32"))

        sql = connector.fetch_data.call_args.args[0]
        assert "uniqExact(`year`)" in sql
        assert "FROM `shop`.`sales` LIMIT" in sql
        assert sql.endswith("SETTINGS max_execution_time = 2")

    def test_no_query_without_integer_columns(self):
        connector = _Connector()
        assert ColumnHintService(connector, CSV).few_distinct_value_columns(None, "t", _columns(name="VARCHAR")) == set()
        connector.fetch_data.assert_not_called()

    def test_a_failing_check_gives_no_hints_and_is_not_repeated(self):
        connector = _Connector(error=RuntimeError("timeout"))
        service = ColumnHintService(connector, CLICKHOUSE)

        assert service.few_distinct_value_columns("db", "slow_view", _columns(year="Int32")) == set()
        assert service.few_distinct_value_columns("db", "slow_view", _columns(year="Int32")) == set()
        assert connector.fetch_data.call_count == 1

    def test_hints_are_kept_per_table_until_the_data_changes(self):
        connector = _Connector(rows=[{"d0": 3, "n0": 9}])
        service = ColumnHintService(connector, CSV)
        columns = _columns(year="INTEGER")

        service.few_distinct_value_columns(None, "a", columns)
        service.few_distinct_value_columns(None, "a", columns)
        assert connector.fetch_data.call_count == 1
        service.few_distinct_value_columns(None, "b", columns)
        assert connector.fetch_data.call_count == 2

        clear_column_hints(connector)
        service.few_distinct_value_columns(None, "a", columns)
        assert connector.fetch_data.call_count == 3

    def test_a_connector_that_cannot_be_referenced_weakly_is_checked_each_time(self):
        class Slotted:
            __slots__ = ("sql_dialect", "calls")

            def __init__(self):
                self.sql_dialect = get_dialect("duckdb")
                self.calls = 0

            def fetch_data(self, sql):
                self.calls += 1
                return ["c"], [{"d0": 3, "n0": 9}]

        connector = Slotted()
        service = ColumnHintService(connector)
        columns = _columns(year="INTEGER")

        assert service.few_distinct_value_columns(None, "a", columns) == {"year"}
        assert service.few_distinct_value_columns(None, "a", columns) == {"year"}
        assert connector.calls == 2
        clear_column_hints(connector)  # nothing kept, and no error


class TestAnnotate:
    def test_marks_copies_and_leaves_the_connectors_columns_alone(self):
        connector = _Connector(rows=[{"d0": 3, "n0": 9, "d1": 500, "n1": 900}])
        columns = _columns(year="INTEGER", amount="INTEGER", name="VARCHAR")

        annotated = ColumnHintService(connector, CSV).annotate(None, "sales", columns)

        assert [(c.name, c.few_distinct_values) for c in annotated] == [
            ("year", True), ("amount", None), ("name", None),
        ]
        assert columns[0].few_distinct_values is None


class TestOnDuckDb:
    """The query against a real engine."""

    def test_marks_the_year_but_not_the_amount_or_a_text_column(self):
        connection = duckdb.connect()
        connection.execute(
            'CREATE TABLE sales AS SELECT 2020 + (i % 3) AS "year", i * 7 AS "amount, net", '
            "CASE WHEN i % 2 = 0 THEN NULL ELSE i % 4 END AS rating, 'x' AS name FROM range(300) t(i)"
        )

        class DuckConnector:
            sql_dialect = get_dialect("duckdb")

            def fetch_data(self, sql):
                cursor = connection.execute(sql)
                names = [d[0] for d in cursor.description]
                return names, [dict(zip(names, row)) for row in cursor.fetchall()]

        columns = _columns(**{"year": "INTEGER", "amount, net": "BIGINT", "rating": "INTEGER", "name": "VARCHAR"})
        marked = ColumnHintService(DuckConnector()).few_distinct_value_columns(None, "sales", columns)

        # The rating is NULL in half of the rows; its two values still repeat.
        assert marked == {"year", "rating"}
