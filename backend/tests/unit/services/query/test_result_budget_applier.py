# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for result budget / preserve_extremes SQL wrapping."""

import pytest

from backend.dialects import DuckDbDialect
from backend.models.query import Dimension, QueryDescription, Measure, ResultBudget
from backend.services.query_components.result_budget_applier import apply_result_budget


def _heatmap_like_sql() -> str:
    return '''
SELECT EXTRACT(YEAR FROM timezone('UTC',"dt")) AS "dt_year_distinct",
EXTRACT(MONTH FROM timezone('UTC',"dt")) AS "dt_month_distinct",
COALESCE(AVG("AverageTemperature"),0) "AVG(AverageTemperature)"
FROM "globallandtemperaturesbycountry"
GROUP BY EXTRACT(YEAR FROM timezone('UTC',"dt")),EXTRACT(MONTH FROM timezone('UTC',"dt"))
'''.strip()


class TestPreserveExtremesDatetimeDistinct:
    def test_does_not_reference_raw_dt_when_only_part_aliases_projected(self):
        query_desc = QueryDescription(
            target_table="globallandtemperaturesbycountry",
            dimensions=[
                Dimension(
                    field="dt",
                    flavour="continuous",
                    axis="x",
                    date_part="year",
                    date_mode="distinct",
                ),
                Dimension(
                    field="dt",
                    flavour="continuous",
                    axis="y",
                    date_part="month",
                    date_mode="distinct",
                ),
            ],
            measures=[
                Measure(
                    field="AverageTemperature",
                    aggregation="avg",
                    alias="AVG(AverageTemperature)",
                )
            ],
            result_budget=ResultBudget(
                max_rows=5000,
                strategy="preserve_extremes",
                preserve_fields=["dt"],
            ),
        )

        sql = apply_result_budget(
            _heatmap_like_sql(),
            query_desc,
            dialect=DuckDbDialect(),
        )

        assert '"dt"' not in sql or '"dt_year_distinct"' in sql
        assert "ORDER BY \"dt\" ASC" not in sql
        assert '"dt_year_distinct"' in sql or "ORDER BY random" in sql.lower()

    def test_fallback_random_when_no_preserve_columns_in_select(self):
        query_desc = QueryDescription(
            target_table="globallandtemperaturesbycountry",
            dimensions=[
                Dimension(
                    field="dt",
                    flavour="continuous",
                    axis="x",
                    date_part="year",
                    date_mode="distinct",
                ),
            ],
            measures=[
                Measure(
                    field="AverageTemperature",
                    aggregation="avg",
                    alias="AVG(AverageTemperature)",
                )
            ],
            result_budget=ResultBudget(
                max_rows=1000,
                strategy="preserve_extremes",
                preserve_fields=None,
            ),
        )

        sql = apply_result_budget(
            _heatmap_like_sql(),
            query_desc,
            dialect=DuckDbDialect(),
        )

        assert "ORDER BY \"dt\"" not in sql
        assert "random" in sql.lower()


def _grouped_sql() -> str:
    return (
        'SELECT "rnti" "rnti", COALESCE(SUM("mcs"),0) "SUM(mcs)" '
        'FROM "voipStateData" LEFT JOIN "dlFdSchedData" ON "voipStateData"."rnti"="dlFdSchedData"."rnti" '
        'GROUP BY "rnti"'
    )


def _grouped_query_desc(max_rows: int = 50000) -> QueryDescription:
    return QueryDescription(
        target_table="voipStateData",
        dimensions=[Dimension(field="rnti", flavour="continuous", axis="x")],
        measures=[Measure(field="mcs", aggregation="sum", alias="SUM(mcs)")],
        result_budget=ResultBudget(
            max_rows=max_rows,
            strategy="preserve_extremes",
            preserve_fields=["rnti"],
        ),
    )


class TestPreserveExtremesSinglePass:
    def test_base_query_is_evaluated_once(self):
        """CTEs/subqueries are inlined per reference, so base must appear once."""
        sql = apply_result_budget(
            _grouped_sql(), _grouped_query_desc(), dialect=DuckDbDialect()
        )

        assert sql.count("GROUP BY") == 1
        assert sql.count("LEFT JOIN") == 1
        assert "UNION ALL" not in sql

    def test_helper_rank_columns_are_projected_away(self):
        sql = apply_result_budget(
            _grouped_sql(), _grouped_query_desc(), dialect=DuckDbDialect()
        )

        assert sql.startswith('SELECT * EXCLUDE ("__rb_min_0", "__rb_max_0", "__rb_sample")')

    def test_clickhouse_uses_except_keyword(self):
        from backend.dialects import ClickHouseDialect

        # ClickHouse quotes with backticks, and preserve columns are matched
        # against the SELECT region using the dialect's quote char.
        ch_base = (
            'SELECT `rnti` `rnti`, sumIf(`mcs`, isFinite(`mcs`)) AS `SUM(mcs)` '
            'FROM `db`.`voipStateData` GROUP BY `rnti`'
        )
        sql = apply_result_budget(
            ch_base, _grouped_query_desc(), dialect=ClickHouseDialect()
        )

        assert sql.startswith("SELECT * EXCEPT (`__rb_min_0`, `__rb_max_0`, `__rb_sample`)")
        assert "rand()" in sql

    def test_sample_budget_reserves_slots_for_extremes(self):
        sql = apply_result_budget(
            _grouped_sql(), _grouped_query_desc(max_rows=1000), dialect=DuckDbDialect()
        )

        assert '"__rb_sample" <= 998' in sql


class TestPreserveExtremesExecution:
    """End-to-end against DuckDB: extremes kept, no duplicates, budget respected."""

    def _run(self, max_rows: int, row_count: int = 100):
        duckdb = pytest.importorskip("duckdb")
        con = duckdb.connect()
        con.execute(
            f"CREATE TABLE t AS SELECT i AS k, i * 2 AS v FROM range({row_count}) tbl(i)"
        )
        base = 'SELECT "k" "k", COALESCE(SUM("v"),0) "SUM(v)" FROM "t" GROUP BY "k"'
        query_desc = QueryDescription(
            target_table="t",
            dimensions=[Dimension(field="k", flavour="continuous", axis="x")],
            measures=[Measure(field="v", aggregation="sum", alias="SUM(v)")],
            result_budget=ResultBudget(
                max_rows=max_rows, strategy="preserve_extremes", preserve_fields=["k"]
            ),
        )
        sql = apply_result_budget(base, query_desc, dialect=DuckDbDialect())
        rows = con.execute(sql).fetchall()
        columns = [d[0] for d in con.description]
        return columns, [r[0] for r in rows]

    def test_keeps_extremes_within_budget_without_duplicates(self):
        columns, keys = self._run(max_rows=10)

        assert columns == ["k", "SUM(v)"]
        assert len(keys) <= 10
        assert len(set(keys)) == len(keys)
        assert 0 in keys and 99 in keys
        assert keys == sorted(keys)

    def test_small_result_returned_intact(self):
        """Base below the budget must come back once — not with duplicated extremes."""
        columns, keys = self._run(max_rows=50000)

        assert columns == ["k", "SUM(v)"]
        assert keys == list(range(100))


def _tick_strip_sql() -> str:
    """Multi-strip tick chart: a continuous value plus a discrete category."""
    return 'SELECT "cat" "cat", "v" "v" FROM "t"'


def _stratified_desc(max_rows: int, min_per_stratum: int = 0) -> QueryDescription:
    return QueryDescription(
        target_table="t",
        dimensions=[
            Dimension(field="v", flavour="continuous", axis="x"),
            Dimension(field="cat", flavour="discrete", axis="y"),
        ],
        result_budget=ResultBudget(
            max_rows=max_rows,
            strategy="stratified",
            stratify_field="cat",
            min_per_stratum=min_per_stratum,
        ),
    )


class TestStratifiedFloorsAtOneRow:
    """A proportional target of 0 removes the category from the chart entirely."""

    def test_duckdb_target_never_floors_at_zero(self):
        sql = apply_result_budget(
            _tick_strip_sql(), _stratified_desc(max_rows=5000), dialect=DuckDbDialect()
        )

        assert "greatest(least(1, cast(5000 / greatest(strata.n_strata, 1) as integer)), 1)" in sql
        assert "cast(5000 * cat_cnt / total_cnt as integer)" in sql

    def test_clickhouse_target_never_floors_at_zero(self):
        from backend.dialects import ClickHouseDialect

        sql = apply_result_budget(
            "SELECT `cat` `cat`, `v` `v` FROM `db`.`t`",
            _stratified_desc(max_rows=5000),
            dialect=ClickHouseDialect(),
        )

        assert "greatest(least(1, intDiv(5000, greatest(strata.n_strata, 1))), 1)" in sql
        assert "intDiv(5000 * cat_cnt, total_cnt)" in sql

    def test_explicit_min_per_stratum_still_wins(self):
        sql = apply_result_budget(
            _tick_strip_sql(),
            _stratified_desc(max_rows=5000, min_per_stratum=200),
            dialect=DuckDbDialect(),
        )

        assert "greatest(least(200, cast(5000 / greatest(strata.n_strata, 1) as integer)), 1)" in sql


class TestStratifiedHighCardinalityCap:
    """
    A huge-cardinality stratify field (e.g. 50k discrete colors) must not
    guarantee min_per_stratum rows for EACH category -- that blows the
    result past max_rows by orders of magnitude (regression for the
    heatmap color+size-on-same-discrete-field case).
    """

    def test_floor_shrinks_with_cardinality_to_stay_within_budget(self):
        duckdb = pytest.importorskip("duckdb")
        con = duckdb.connect()
        # 3000 categories x 100 rows each = 300k rows. With the old unbounded
        # floor (min_per_stratum=50 per category) this would return ~150k rows
        # for a max_rows=3000 budget -- a 50x blowup.
        con.execute(
            """
            CREATE TABLE t AS
            SELECT 'cat_' || (i // 100) AS cat, i AS v FROM range(300000) tbl(i)
            """
        )

        sql = apply_result_budget(
            _tick_strip_sql(),
            _stratified_desc(max_rows=3000, min_per_stratum=50),
            dialect=DuckDbDialect(),
        )
        rows = con.execute(sql).fetchall()

        # Bounded close to max_rows, nowhere near 3000 categories * 50 = 150,000.
        assert len(rows) <= 3000 * 2
        columns = [d[0] for d in con.description]
        cats = {r[columns.index("cat")] for r in rows}
        # Every category still has at least one representative row.
        assert len(cats) == 3000

    def test_every_category_survives_a_dominant_one(self):
        """One category with 200k rows beside three with 3 rows: all 4 remain."""
        duckdb = pytest.importorskip("duckdb")
        con = duckdb.connect()
        con.execute(
            """
            CREATE TABLE t AS
            SELECT 'big' AS cat, i AS v FROM range(200000) tbl(i)
            UNION ALL SELECT 'small_' || (i % 3), i FROM range(9) tbl2(i)
            """
        )

        sql = apply_result_budget(
            _tick_strip_sql(), _stratified_desc(max_rows=5000), dialect=DuckDbDialect()
        )
        columns = None
        # Repeat: the sample is randomised, so a surviving category must survive
        # every draw rather than getting lucky once.
        for _ in range(5):
            rows = con.execute(sql).fetchall()
            columns = columns or [d[0] for d in con.description]
            cats = {r[columns.index("cat")] for r in rows}
            assert cats == {"big", "small_0", "small_1", "small_2"}


class TestStratifiedKeepsExtremes:
    """The ends of each strip stay, whatever the random draw is."""

    def _desc(self, max_rows: int, min_per_stratum: int = 0) -> QueryDescription:
        desc = _stratified_desc(max_rows=max_rows, min_per_stratum=min_per_stratum)
        desc.result_budget.preserve_fields = ["v"]
        return desc

    def _run(self, table_sql: str, max_rows: int):
        duckdb = pytest.importorskip("duckdb")
        con = duckdb.connect()
        con.execute(f"CREATE TABLE t AS {table_sql}")
        sql = apply_result_budget(
            _tick_strip_sql(), self._desc(max_rows), dialect=DuckDbDialect()
        )
        cursor = con.execute(sql)
        columns = [d[0] for d in cursor.description]
        return columns, [dict(zip(columns, row)) for row in cursor.fetchall()]

    def test_min_and_max_of_every_category_are_in_the_sample(self):
        table = "SELECT 'cat_' || (i % 4) AS cat, i AS v FROM range(40000) tbl(i)"
        for _ in range(3):
            _, rows = self._run(table, max_rows=400)
            for k in range(4):
                values = [r["v"] for r in rows if r["cat"] == f"cat_{k}"]
                assert min(values) == k
                assert max(values) == 39996 + k

    def test_extremes_do_not_add_to_the_budget(self):
        _, rows = self._run(
            "SELECT 'cat_' || (i % 4) AS cat, i AS v FROM range(40000) tbl(i)", max_rows=400
        )
        assert len(rows) == 400

    def test_repeated_extreme_values_keep_their_share(self):
        # Half of the rows hold the smallest value. Only one of them is kept
        # for sure; the others are drawn like any other row.
        _, rows = self._run(
            "SELECT 'a' AS cat, CASE WHEN i % 2 = 0 THEN 0 ELSE i END AS v FROM range(40000) tbl(i)",
            max_rows=2000,
        )
        share = sum(r["v"] == 0 for r in rows) / len(rows)
        assert 0.4 < share < 0.6

    def test_duplicates_come_back_when_everything_fits(self):
        _, rows = self._run("SELECT 'a' AS cat, 5 AS v FROM range(1000)", max_rows=50000)
        assert len(rows) == 1000

    def test_helper_rank_columns_are_projected_away(self):
        columns, _ = self._run("SELECT 'a' AS cat, i AS v FROM range(10) tbl(i)", max_rows=5)
        assert not [c for c in columns if c.startswith("__rb_")]

    def test_clickhouse_syntax(self):
        from backend.dialects import ClickHouseDialect

        sql = apply_result_budget(
            "SELECT `cat` `cat`, `v` `v` FROM `db`.`t`",
            self._desc(max_rows=5000),
            dialect=ClickHouseDialect(),
        )
        assert "* EXCEPT (`__rb_min_0`, `__rb_max_0`)" in sql
        assert "row_number() OVER (PARTITION BY `cat` ORDER BY `v` DESC)" in sql


class TestStrategyDowngrades:
    """A requested strategy that cannot run must fall back to a global sample."""

    def test_stratified_without_a_field_falls_back_to_random(self):
        desc = _stratified_desc(max_rows=5000)
        desc.result_budget.stratify_field = None

        sql = apply_result_budget(_tick_strip_sql(), desc, dialect=DuckDbDialect())

        assert "PARTITION BY" not in sql
        assert "ORDER BY random()" in sql
        assert "LIMIT 5000" in sql

    def test_stratified_on_a_missing_column_falls_back_to_random(self):
        desc = _stratified_desc(max_rows=5000)
        desc.result_budget.stratify_field = "not_selected"

        sql = apply_result_budget(_tick_strip_sql(), desc, dialect=DuckDbDialect())

        assert "PARTITION BY" not in sql
        assert "ORDER BY random()" in sql
