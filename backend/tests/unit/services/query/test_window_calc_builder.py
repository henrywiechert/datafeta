# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for post-aggregation window calculations (table calcs)."""

from typing import get_args

import duckdb
import pytest

from backend.dialects import ClickHouseDialect, DuckDbDialect
from backend.models.data_source import UnionTableDefinition, VirtualTableDefinition
from backend.models.query import Dimension, Measure, OrderBy, QueryDescription, WindowCalc
from backend.services.query_components.window_calc_builder import (
    WINDOW_CALC_BUILDERS,
    apply_window_calcs,
    has_window_calcs,
    strip_window_calcs,
)
from backend.services.query_service import QueryService


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

@pytest.fixture
def qs() -> QueryService:
    return QueryService()


def _desc(**overrides) -> QueryDescription:
    base = dict(target_table="t", dimensions=[], measures=[], filters=[], orderBy=[])
    base.update(overrides)
    return QueryDescription(**base)


def _diff_measure(alias: str = "DIFF(MAX(weight))", order_by: str = "day",
                  partition_by=None, function: str = "difference") -> Measure:
    return Measure(
        field="weight",
        aggregation="max",
        alias=alias,
        window_calc=WindowCalc(
            function=function,
            order_by_field=order_by,
            partition_by=partition_by or [],
        ),
    )


def _translate(qs: QueryService, desc: QueryDescription, db_type: str = "duckdb") -> str:
    sql, _ = qs.translate_to_sql(
        query_desc=desc,
        table_name=desc.target_table,
        db_type=db_type,
        with_sampling=False,
        with_optimization=False,
    )
    return sql


# ---------------------------------------------------------------------------
# Model / helpers
# ---------------------------------------------------------------------------

def test_every_api_function_has_a_sql_builder():
    # The API Literal is what clients may send; a name without a builder would
    # validate and then be silently skipped.
    api_functions = set(get_args(WindowCalc.model_fields["function"].annotation))
    assert api_functions == set(WINDOW_CALC_BUILDERS)


def test_measure_window_calc_defaults_to_none():
    m = Measure(field="weight", aggregation="sum", alias="SUM(weight)")
    assert m.window_calc is None


def test_has_and_strip_window_calcs():
    desc = _desc(measures=[_diff_measure()])
    assert has_window_calcs(desc)
    strip_window_calcs(desc)
    assert not has_window_calcs(desc)
    assert desc.measures[0].window_calc is None


# ---------------------------------------------------------------------------
# apply_window_calcs — SQL shape
# ---------------------------------------------------------------------------

def test_noop_without_window_calcs():
    desc = _desc(measures=[Measure(field="w", aggregation="sum", alias="SUM(w)")])
    sql = 'SELECT "w" FROM "t"'
    assert apply_window_calcs(sql, desc, dialect=DuckDbDialect()) == sql


def test_noop_for_non_standard_query_modes():
    desc = _desc(measures=[_diff_measure()], query_mode="cdf")
    sql = "SELECT 1"
    assert apply_window_calcs(sql, desc, dialect=DuckDbDialect()) == sql


def test_noop_for_filter_value_queries():
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[_diff_measure()],
        fetch_filter_values=True,
    )
    sql = "SELECT 1"
    assert apply_window_calcs(sql, desc, dialect=DuckDbDialect()) == sql


def test_difference_duckdb_sql_shape():
    desc = _desc(
        dimensions=[
            Dimension(field="category", flavour="discrete"),
            Dimension(field="day", flavour="continuous"),
        ],
        measures=[_diff_measure(partition_by=["category"])],
        orderBy=[OrderBy(field="category"), OrderBy(field="day")],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=DuckDbDialect())

    assert 'FROM (\nSELECT 1\n) AS windowed_base' in sql
    assert '"DIFF(MAX(weight))" - lag("DIFF(MAX(weight))") OVER ' \
           '(PARTITION BY "category" ORDER BY "day") AS "DIFF(MAX(weight))"' in sql
    # dims pass through, outer ORDER BY re-emitted
    assert sql.startswith('SELECT "category", "day",')
    assert sql.rstrip().endswith('ORDER BY "category" ASC, "day" ASC')


def test_difference_clickhouse_uses_lag_in_frame():
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[_diff_measure()],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=ClickHouseDialect())

    assert "lagInFrame(toNullable(`DIFF(MAX(weight))`), 1, NULL) OVER " \
           "(ORDER BY `day` ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)" in sql
    assert "lag(`" not in sql  # no bare lag() on ClickHouse


def test_running_sum_sql_shape():
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[_diff_measure(alias="RUNNING_SUM(SUM(w))", function="running_sum")],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=DuckDbDialect())
    assert 'sum("RUNNING_SUM(SUM(w))") OVER (ORDER BY "day" ' \
           'ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS "RUNNING_SUM(SUM(w))"' in sql


def test_first_only_duckdb_sql_shape():
    desc = _desc(
        dimensions=[
            Dimension(field="category", flavour="discrete"),
            Dimension(field="day", flavour="continuous"),
        ],
        measures=[_diff_measure(alias="FIRST_ONLY(MAX(weight))", function="first_only",
                                partition_by=["category"])],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=DuckDbDialect())
    assert (
        'CASE WHEN row_number() OVER (PARTITION BY "category" ORDER BY "day") = 1 '
        'THEN "FIRST_ONLY(MAX(weight))" END AS "FIRST_ONLY(MAX(weight))"'
    ) in sql


def test_first_only_clickhouse_sql_shape():
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[_diff_measure(alias="FIRST_ONLY(MAX(weight))", function="first_only")],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=ClickHouseDialect())
    assert (
        "CASE WHEN row_number() OVER (ORDER BY `day`) = 1 "
        "THEN `FIRST_ONLY(MAX(weight))` END AS `FIRST_ONLY(MAX(weight))`"
    ) in sql


def test_percent_difference_duckdb_sql_shape():
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[_diff_measure(alias="PCT_DIFF(MAX(weight))", function="percent_difference")],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=DuckDbDialect())
    assert (
        '("PCT_DIFF(MAX(weight))" - lag("PCT_DIFF(MAX(weight))") OVER (ORDER BY "day")) '
        '/ nullif(lag("PCT_DIFF(MAX(weight))") OVER (ORDER BY "day"), 0) '
        'AS "PCT_DIFF(MAX(weight))"'
    ) in sql


def test_percent_difference_clickhouse_uses_lag_in_frame():
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[_diff_measure(alias="PCT_DIFF(MAX(weight))", function="percent_difference")],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=ClickHouseDialect())
    assert "lagInFrame(toNullable(`PCT_DIFF(MAX(weight))`), 1, NULL)" in sql
    assert "nullif(" in sql
    assert "lag(`" not in sql


def _rank_measure(partition_by=None, aggregation: str = "sum") -> Measure:
    return Measure(
        field="weight",
        aggregation=aggregation,
        alias=f"RANK({aggregation.upper()}(weight))",
        window_calc=WindowCalc(function="rank", partition_by=partition_by or []),
    )


@pytest.mark.parametrize("dialect, q", [(DuckDbDialect(), '"'), (ClickHouseDialect(), "`")])
def test_rank_orders_by_the_measure_itself(dialect, q):
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous"),
                    Dimension(field="category", flavour="discrete")],
        measures=[_rank_measure(partition_by=["day"])],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=dialect)
    alias = f"{q}RANK(SUM(weight)){q}"
    assert (
        f"CASE WHEN {alias} IS NOT NULL THEN rank() OVER "
        f"(PARTITION BY {q}day{q} ORDER BY {alias} DESC NULLS LAST) END AS {alias}"
    ) in sql


def test_skipped_without_order_by_field_unless_rank():
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[_diff_measure()],
    )
    desc.measures[0].window_calc.order_by_field = None
    assert apply_window_calcs("SELECT 1", desc, dialect=DuckDbDialect()) == "SELECT 1"


def test_skipped_when_order_by_field_not_a_dimension():
    desc = _desc(
        dimensions=[Dimension(field="category", flavour="discrete")],
        measures=[_diff_measure(order_by="day")],  # 'day' not on the shelf
    )
    sql = "SELECT 1"
    assert apply_window_calcs(sql, desc, dialect=DuckDbDialect()) == sql


def test_unknown_partition_fields_are_dropped():
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[_diff_measure(partition_by=["ghost"])],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=DuckDbDialect())
    assert "PARTITION BY" not in sql
    assert 'OVER (ORDER BY "day")' in sql


def test_datetime_part_dimension_uses_output_alias():
    desc = _desc(
        dimensions=[
            Dimension(field="ts", flavour="continuous", date_part="day", date_mode="timeline"),
        ],
        measures=[_diff_measure(order_by="ts_day_timeline")],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=DuckDbDialect())
    assert 'ORDER BY "ts_day_timeline"' in sql
    assert sql.startswith('SELECT "ts_day_timeline",')


def test_plain_measures_pass_through_unchanged():
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[
            _diff_measure(),
            Measure(field="w", aggregation="sum", alias="SUM(w)"),
        ],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=DuckDbDialect())
    assert ', "SUM(w)"' in sql
    assert 'lag("SUM(w)")' not in sql


def test_label_fields_pass_through():
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[_diff_measure()],
        label_fields=["note"],
    )
    sql = apply_window_calcs("SELECT 1", desc, dialect=DuckDbDialect())
    assert ', "note"' in sql


# ---------------------------------------------------------------------------
# translate_to_sql integration — wrapper applied exactly once
# ---------------------------------------------------------------------------

def test_translate_wraps_aggregated_query(qs: QueryService):
    desc = _desc(
        dimensions=[
            Dimension(field="category", flavour="discrete"),
            Dimension(field="day", flavour="continuous"),
        ],
        measures=[_diff_measure(partition_by=["category"])],
        orderBy=[OrderBy(field="category"), OrderBy(field="day")],
    )
    sql = _translate(qs, desc)
    assert sql.count("windowed_base") == 1
    assert "GROUP BY" in sql
    assert 'lag("DIFF(MAX(weight))")' in sql
    # inner aggregate is aliased to the final measure alias
    assert 'MAX("weight") "DIFF(MAX(weight))"' in sql


def test_translate_without_calc_is_unwrapped(qs: QueryService):
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[Measure(field="weight", aggregation="max", alias="MAX(weight)")],
    )
    sql = _translate(qs, desc)
    assert "windowed_base" not in sql
    assert "OVER" not in sql


# ---------------------------------------------------------------------------
# Execution against real DuckDB (skipped if duckdb is unavailable)
# ---------------------------------------------------------------------------

duckdb = pytest.importorskip("duckdb")


@pytest.fixture
def con():
    con = duckdb.connect()
    con.execute(
        """
        CREATE TABLE t (category VARCHAR, day INTEGER, weight DOUBLE);
        INSERT INTO t VALUES
            ('A', 1, 10), ('A', 1, 20), ('A', 2, 35), ('A', 3, 50),
            ('B', 1, 5),  ('B', 2, 15);
        """
    )
    yield con
    con.close()


def test_difference_execution_per_partition(qs: QueryService, con):
    desc = _desc(
        dimensions=[
            Dimension(field="category", flavour="discrete"),
            Dimension(field="day", flavour="continuous"),
        ],
        measures=[_diff_measure(partition_by=["category"])],
        orderBy=[OrderBy(field="category"), OrderBy(field="day")],
    )
    rows = con.execute(_translate(qs, desc)).fetchall()
    assert rows == [
        ("A", 1, None),   # first bucket of partition A → NULL
        ("A", 2, 15.0),   # 35 - 20
        ("A", 3, 15.0),   # 50 - 35
        ("B", 1, None),   # first bucket of partition B → NULL
        ("B", 2, 10.0),   # 15 - 5
    ]


def test_running_sum_execution(qs: QueryService, con):
    desc = _desc(
        dimensions=[
            Dimension(field="category", flavour="discrete"),
            Dimension(field="day", flavour="continuous"),
        ],
        measures=[
            Measure(
                field="weight",
                aggregation="sum",
                alias="RUNNING_SUM(SUM(weight))",
                window_calc=WindowCalc(
                    function="running_sum",
                    order_by_field="day",
                    partition_by=["category"],
                ),
            )
        ],
        orderBy=[OrderBy(field="category"), OrderBy(field="day")],
    )
    rows = con.execute(_translate(qs, desc)).fetchall()
    assert rows == [
        ("A", 1, 30.0),   # 10 + 20
        ("A", 2, 65.0),   # + 35
        ("A", 3, 115.0),  # + 50
        ("B", 1, 5.0),
        ("B", 2, 20.0),
    ]


def test_percent_difference_execution(qs: QueryService, con):
    desc = _desc(
        dimensions=[
            Dimension(field="category", flavour="discrete"),
            Dimension(field="day", flavour="continuous"),
        ],
        measures=[
            _diff_measure(
                alias="PCT_DIFF(MAX(weight))",
                function="percent_difference",
                partition_by=["category"],
            )
        ],
        orderBy=[OrderBy(field="category"), OrderBy(field="day")],
    )
    rows = con.execute(_translate(qs, desc)).fetchall()
    # MAX(weight): A → 20, 35, 50; B → 5, 15
    assert rows[0] == ("A", 1, None)                      # first bucket → NULL
    assert rows[1][2] == pytest.approx(0.75)              # (35-20)/20
    assert rows[2][2] == pytest.approx(15 / 35)           # (50-35)/35
    assert rows[3] == ("B", 1, None)
    assert rows[4][2] == pytest.approx(2.0)               # (15-5)/5


def test_rank_execution_over_all_rows_with_ties_and_missing_values(qs: QueryService, con):
    con.execute("INSERT INTO t VALUES ('B', 1, 20), ('C', 1, 20), ('D', 1, NULL), ('E', 1, 1)")
    desc = _desc(
        dimensions=[Dimension(field="category", flavour="discrete")],
        measures=[_rank_measure(aggregation="max")],
        orderBy=[OrderBy(field="category")],
    )
    # MAX(weight): A 50, B 20, C 20, D NULL, E 1 (an empty SUM would be 0, not NULL)
    assert con.execute(_translate(qs, desc)).fetchall() == [
        ("A", 1), ("B", 2), ("C", 2), ("D", None), ("E", 4),
    ]


def _share_measure(partition_by=None) -> Measure:
    return Measure(
        field="weight",
        aggregation="sum",
        alias="PCT_TOTAL(SUM(weight))",
        window_calc=WindowCalc(function="percent_of_total", partition_by=partition_by or []),
    )


@pytest.mark.parametrize("dialect, q", [(DuckDbDialect(), '"'), (ClickHouseDialect(), "`")])
@pytest.mark.parametrize("partition_by", [[], ["day"]])
def test_percent_of_total_sql_shape(dialect, q, partition_by):
    desc = _desc(
        dimensions=[Dimension(field="day", flavour="continuous")],
        measures=[_share_measure(partition_by)],
    )
    alias = f"{q}PCT_TOTAL(SUM(weight)){q}"
    over = f"PARTITION BY {q}day{q}" if partition_by else ""
    assert (
        f"{alias} / nullif(sum(abs({alias})) OVER ({over}), 0) AS {alias}"
    ) in apply_window_calcs("SELECT 1", desc, dialect=dialect)


def test_percent_of_total_execution(qs: QueryService, con):
    dims = [Dimension(field="day", flavour="continuous"), Dimension(field="category", flavour="discrete")]
    order = [OrderBy(field="day"), OrderBy(field="category")]
    # SUM(weight): day 1 A 30, B 5; day 2 A 35, B 15; day 3 A 50
    per_day = _desc(dimensions=dims, measures=[_share_measure(["day"])], orderBy=order)
    shares = [row[2] for row in con.execute(_translate(qs, per_day)).fetchall()]
    assert shares == pytest.approx([30 / 35, 5 / 35, 0.7, 0.3, 1.0])

    overall = _desc(dimensions=dims, measures=[_share_measure()], orderBy=order)
    shares = [row[2] for row in con.execute(_translate(qs, overall)).fetchall()]
    assert shares == pytest.approx([30 / 135, 5 / 135, 35 / 135, 15 / 135, 50 / 135])


def test_percent_of_total_counts_negative_values_by_size(qs: QueryService):
    con = duckdb.connect()
    con.execute("CREATE TABLE t (category VARCHAR, weight INTEGER)")
    con.execute("INSERT INTO t VALUES ('a', 60), ('b', 20), ('c', -20)")
    desc = _desc(
        dimensions=[Dimension(field="category", flavour="discrete")],
        measures=[_share_measure()],
        orderBy=[OrderBy(field="category")],
    )
    sql = _translate(qs, desc)
    assert [float(row[1]) for row in con.execute(sql).fetchall()] == pytest.approx([0.6, 0.2, -0.2])
    con.execute("UPDATE t SET weight = 0")
    assert [row[1] for row in con.execute(sql).fetchall()] == [None, None, None]
    con.close()


def test_rank_execution_per_partition(qs: QueryService, con):
    con.execute("INSERT INTO t VALUES ('B', 2, 100)")
    desc = _desc(
        dimensions=[
            Dimension(field="day", flavour="continuous"),
            Dimension(field="category", flavour="discrete"),
        ],
        measures=[_rank_measure(partition_by=["day"])],
        orderBy=[OrderBy(field="day"), OrderBy(field="category")],
    )
    assert con.execute(_translate(qs, desc)).fetchall() == [
        (1, "A", 1), (1, "B", 2),   # 30 vs 5
        (2, "A", 2), (2, "B", 1),   # 35 vs 115
        (3, "A", 1),
    ]


def test_first_only_execution_keeps_earliest_value_of_first_day(qs: QueryService):
    con = duckdb.connect()
    con.execute(
        """
        CREATE TABLE dbs (database_name VARCHAR, modification_time TIMESTAMP, size INTEGER);
        INSERT INTO dbs VALUES
            ('a', '2026-01-01 12:00', 110), ('a', '2026-01-01 08:00', 100),
            ('a', '2026-01-02 09:00', 120), ('a', '2026-01-04 09:00', 130),
            ('b', '2026-01-02 10:00', 7),   ('b', '2026-01-03 10:00', 8);
        """
    )
    desc = _desc(
        target_table="dbs",
        dimensions=[
            Dimension(field="database_name", flavour="discrete"),
            Dimension(field="modification_time", flavour="discrete",
                      date_part="day", date_mode="timeline"),
        ],
        measures=[
            Measure(
                field="size",
                aggregation="arg_min",
                aggregation_arg="modification_time",
                alias="FIRST_ONLY(EARLIEST(size))",
                window_calc=WindowCalc(
                    function="first_only",
                    order_by_field="modification_time_day_timeline",
                    partition_by=["database_name"],
                ),
            )
        ],
        orderBy=[OrderBy(field="database_name"), OrderBy(field="modification_time_day_timeline")],
    )
    # The day bucket is a TIMESTAMPTZ; fetching it into Python would need pytz.
    sql = (
        f'SELECT "database_name", "FIRST_ONLY(EARLIEST(size))" FROM ({_translate(qs, desc)}) '
        'ORDER BY "database_name", "modification_time_day_timeline"'
    )
    try:
        rows = con.execute(sql).fetchall()
    finally:
        con.close()
    assert rows == [
        ("a", 100),   # earliest row of the first day, not 110
        ("a", None),
        ("a", None),
        ("b", 7),     # first day of 'b' is 2026-01-02
        ("b", None),
    ]


# ---------------------------------------------------------------------------
# Union
# ---------------------------------------------------------------------------

def _union_desc(function: str) -> QueryDescription:
    return _desc(
        target_table="t1",
        dimensions=[
            Dimension(field="day", flavour="discrete"),
            Dimension(field="_source_table", flavour="discrete"),
        ],
        measures=[_diff_measure(alias="m", partition_by=["_source_table"], function=function)],
        virtual_table=VirtualTableDefinition(
            primary_table="t1", mode="union",
            union_tables=[UnionTableDefinition(table_name="t2")],
        ),
    )


@pytest.mark.parametrize("db_type", ["duckdb", "clickhouse"])
def test_union_applies_the_calculation_once(qs, db_type):
    """Regression: it also ran in every branch, so a difference was the
    difference of differences."""
    assert _translate(qs, _union_desc("difference"), db_type).count("OVER (") == 1


@pytest.mark.parametrize("function,t1,t2", [
    # Values per day: t1 has 1, 3, 6 and t2 has 10, 40.
    ("difference", [None, 2, 3], [None, 30]),
    ("percent_difference", [None, 2, 1], [None, 3]),
    ("running_sum", [1, 4, 10], [10, 50]),
    ("first_only", [1, None, None], [10, None]),
    ("rank", [3, 2, 1], [2, 1]),
    ("percent_of_total", [0.1, 0.3, 0.6], [0.2, 0.8]),
])
def test_union_calculation_results(qs, function, t1, t2):
    connection = duckdb.connect()
    connection.execute("CREATE TABLE t1 AS SELECT * FROM (VALUES (1, 1), (2, 3), (3, 6)) v(day, weight)")
    connection.execute("CREATE TABLE t2 AS SELECT * FROM (VALUES (1, 10), (2, 40)) v(day, weight)")
    sql = _translate(qs, _union_desc(function))

    rows = connection.execute(
        f'SELECT _source_table, "m" FROM ({sql}) ORDER BY _source_table, "day"'
    ).fetchall()

    assert [value for table, value in rows if table == "t1"] == pytest.approx(t1)
    assert [value for table, value in rows if table == "t2"] == pytest.approx(t2)
