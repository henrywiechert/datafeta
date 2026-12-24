# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Splitting a compiled SELECT at its own FROM, and the stacked-table queries that rely on it."""

import duckdb
import pytest

from backend.models.data_source import UnionTableDefinition, VirtualTableDefinition
from backend.models.query import Dimension, Measure, QueryDescription
from backend.services.query_components.sql_text import split_at_top_level_from
from backend.services.query_service import QueryService


class TestSplitAtTopLevelFrom:
    def test_plain_select(self):
        assert split_at_top_level_from('SELECT "a" FROM "t" WHERE 1=1') == ('SELECT "a" ', ' "t" WHERE 1=1')

    def test_skips_from_inside_a_function(self):
        sql = 'SELECT EXTRACT(HOUR FROM "ts") AS "h" FROM "t"'
        assert split_at_top_level_from(sql) == ('SELECT EXTRACT(HOUR FROM "ts") AS "h" ', ' "t"')

    def test_skips_from_inside_a_subquery_in_the_select_list(self):
        sql = 'SELECT (SELECT max("b") FROM "u") AS "m" FROM "t"'
        assert split_at_top_level_from(sql)[1] == ' "t"'

    @pytest.mark.parametrize("select_list", [
        '"FROM_CITY"',          # quoted identifier that starts with the keyword
        '`from`',               # quoted identifier that is the keyword
        "'sent FROM here'",     # string literal
        "'it''s FROM here'",    # string literal with a doubled quote
        '"a" AS "departed_from"',
    ])
    def test_skips_from_inside_quotes_and_longer_words(self, select_list):
        before, after = split_at_top_level_from(f'SELECT {select_list} FROM "t"')
        assert before == f'SELECT {select_list} '
        assert after == ' "t"'

    def test_keyword_case_is_ignored(self):
        assert split_at_top_level_from('select 1 from t') == ('select 1 ', ' t')

    def test_statement_without_from(self):
        assert split_at_top_level_from("SELECT EXTRACT(HOUR FROM now())") is None


@pytest.fixture
def stacked_tables():
    con = duckdb.connect()
    con.execute("CREATE TABLE s1 AS SELECT TIMESTAMP '2024-01-01 10:00:00' AS ts, 1 AS v")
    con.execute("CREATE TABLE s2 AS SELECT TIMESTAMP '2024-01-01 11:00:00' AS ts, 2 AS v")
    yield con
    con.close()


@pytest.mark.parametrize("with_measure", [True, False])
def test_stacked_tables_with_a_distinct_date_part_run_on_duckdb(stacked_tables, with_measure):
    # EXTRACT(HOUR FROM ts) carries a FROM of its own; cutting there produced invalid SQL.
    description = QueryDescription(
        target_table="s1",
        dimensions=[Dimension(field="ts", flavour="discrete", date_part="hour", date_mode="distinct")],
        measures=[Measure(field="v", aggregation="sum", alias="SUM(v)")] if with_measure else [],
        virtual_table=VirtualTableDefinition(
            primary_table="s1",
            mode="union",
            union_tables=[UnionTableDefinition(table_name="s2")],
        ),
    )

    sql, _ = QueryService().translate_to_sql(
        description, table_name="s1", db_type="duckdb", with_optimization=False
    )

    rows = stacked_tables.execute(sql).fetchall()
    assert sorted(row[-1] for row in rows) == ["s1", "s2"]
