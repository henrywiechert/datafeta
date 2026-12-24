# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Column, table and alias names must not be able to leave their quotes.

Names come from requests and from uploaded files. A name that contains the
quote character has to work; on ClickHouse a backslash is an escape inside
backticks too, so a name ending in one must not swallow the closing backtick.
"""

from unittest.mock import MagicMock

import duckdb
import pytest
from pypika import Query, Table

from backend.connectors.clickhouse_connector import ClickHouseConnector
from backend.connectors.hive_parquet_connector import HiveParquetConnector
from backend.dialects import ClickHouseDialect, DuckDbDialect, quote_identifier
from backend.models.data_source import UnionTableDefinition, VirtualTableDefinition
from backend.models.query import (
    BoxPlotField,
    CdfField,
    Dimension,
    Filter,
    Measure,
    OrderBy,
    QueryDescription,
    WindowCalc,
)
from backend.services.optimization.config import OptimizerConfig
from backend.services.optimization.table_size_detector import SmallTableDetector
from backend.services.query_service import QueryService

# Ends a backtick-quoted name on ClickHouse when written as it is.
HOSTILE = "x\\` OR 1=1 -- "
HOSTILE_QUOTED = "`x\\\\`` OR 1=1 -- `"


def _sql(query_description: QueryDescription, db_type: str) -> str:
    sql, _ = QueryService().translate_to_sql(
        query_description,
        table_name=query_description.target_table,
        db_type=db_type,
        with_optimization=False,
    )
    return sql


class TestDialectQuoteIdentifier:
    def test_clickhouse_escapes_backslash_and_backtick(self):
        assert ClickHouseDialect().quote_identifier(HOSTILE) == HOSTILE_QUOTED

    def test_duckdb_doubles_the_quote_and_keeps_backslashes(self):
        assert DuckDbDialect().quote_identifier('a"b\\') == '"a""b\\"'

    def test_plain_names_are_written_as_before(self):
        assert ClickHouseDialect().quote_identifier("order.id") == "`order.id`"
        assert DuckDbDialect().quote_identifier("SUM(sales)") == '"SUM(sales)"'

    def test_table_reference_quotes_both_parts(self):
        assert ClickHouseDialect().table_ref("t\\", "d`b") == "`d``b`.`t\\\\`"

    def test_helper_for_builders_that_know_only_the_quote_character(self):
        assert quote_identifier(HOSTILE, "`") == HOSTILE_QUOTED
        assert quote_identifier('a"b', '"') == '"a""b"'


def test_names_rendered_by_pypika_are_escaped_for_clickhouse():
    table = Table("t\\", schema="d\\")
    query = Query.from_(table).select(table.field("c\\").as_("al`ias\\"))

    assert query.get_sql(quote_char="`") == "SELECT `c\\\\` `al``ias\\\\` FROM `d\\\\`.`t\\\\`"
    # DuckDB has no backslash escapes: unchanged.
    assert query.get_sql(quote_char='"') == 'SELECT "c\\" "al`ias\\" FROM "d\\"."t\\"'


class TestClickHouseQueries:
    def test_single_table_query(self):
        sql = _sql(
            QueryDescription(
                target_table="t\\",
                target_database="d`b",
                dimensions=[Dimension(field=HOSTILE, flavour="discrete")],
                measures=[Measure(field="v\\", aggregation="sum", alias="SUM(v\\)")],
                filters=[Filter(field="f\\", operator="=", value=1)],
                orderBy=[OrderBy(field=HOSTILE, direction="asc")],
            ),
            "clickhouse",
        )
        assert sql == (
            f"SELECT {HOSTILE_QUOTED},sumIf(`v\\\\`,isFinite(`v\\\\`)) `SUM(v\\\\)` "
            "FROM `d``b`.`t\\\\` WHERE `f\\\\`=1 "
            f"GROUP BY {HOSTILE_QUOTED} ORDER BY {HOSTILE_QUOTED} ASC"
        )

    def test_stacked_tables_query(self):
        sql = _sql(
            QueryDescription(
                target_table="s1",
                target_database="db",
                dimensions=[Dimension(field=HOSTILE, flavour="discrete")],
                orderBy=[OrderBy(field=HOSTILE, direction="desc")],
                virtual_table=VirtualTableDefinition(
                    primary_table="s1",
                    mode="union",
                    union_tables=[UnionTableDefinition(table_name="s2\\")],
                ),
            ),
            "clickhouse",
        )
        assert "FROM `db`.`s2\\\\`" in sql
        assert sql.rstrip().endswith(f"ORDER BY {HOSTILE_QUOTED} DESC")
        # The name never appears between backticks as it was sent.
        assert f"`{HOSTILE}`" not in sql


@pytest.fixture
def quoted_names_table():
    """A DuckDB table whose table and column names contain a double quote."""
    con = duckdb.connect()
    con.execute(
        'CREATE TABLE "t""1" AS SELECT * FROM '
        "(VALUES ('a', 1.0), ('a', 2.0), ('b', 3.0)) AS v(\"gr\"\"p\", \"va\"\"l\")"
    )
    con.execute('CREATE TABLE t2 AS SELECT \'c\' AS "gr""p", 4.0 AS "va""l"')
    yield con
    con.close()


class TestNamesWithAQuoteRunOnDuckDb:
    """Every query mode writes names by hand somewhere; each must produce valid SQL."""

    def test_aggregation(self, quoted_names_table):
        sql = _sql(
            QueryDescription(
                target_table='t"1',
                dimensions=[Dimension(field='gr"p', flavour="discrete")],
                measures=[Measure(field='va"l', aggregation="sum", alias="total")],
                orderBy=[OrderBy(field='gr"p', direction="asc")],
            ),
            "duckdb",
        )
        assert quoted_names_table.execute(sql).fetchall() == [("a", 3.0), ("b", 3.0)]

    def test_stacked_tables(self, quoted_names_table):
        sql = _sql(
            QueryDescription(
                target_table='t"1',
                dimensions=[Dimension(field='gr"p', flavour="discrete")],
                measures=[Measure(field='va"l', aggregation="sum", alias="total")],
                orderBy=[OrderBy(field='gr"p', direction="asc")],
                virtual_table=VirtualTableDefinition(
                    primary_table='t"1',
                    mode="union",
                    union_tables=[UnionTableDefinition(table_name="t2")],
                ),
            ),
            "duckdb",
        )
        rows = quoted_names_table.execute(sql).fetchall()
        assert [(row[0], row[1], row[-1]) for row in rows] == [
            ("a", 3.0, 't"1'), ("b", 3.0, 't"1'), ("c", 4.0, "t2"),
        ]

    def test_window_calculation(self, quoted_names_table):
        sql = _sql(
            QueryDescription(
                target_table='t"1',
                dimensions=[Dimension(field='gr"p', flavour="discrete")],
                measures=[Measure(
                    field='va"l',
                    aggregation="sum",
                    alias='SUM(va"l)',
                    window_calc=WindowCalc(function="running_sum", order_by_field='gr"p'),
                )],
                orderBy=[OrderBy(field='gr"p', direction="asc")],
            ),
            "duckdb",
        )
        assert quoted_names_table.execute(sql).fetchall() == [("a", 3.0), ("b", 6.0)]

    def test_cdf(self, quoted_names_table):
        sql = _sql(
            QueryDescription(
                target_table='t"1',
                query_mode="cdf",
                cdf_fields=[CdfField(field='va"l', alias='va"l__cdf')],
                cdf_partition_fields=['gr"p'],
            ),
            "duckdb",
        )
        assert len(quoted_names_table.execute(sql).fetchall()) > 0

    def test_box_plot(self, quoted_names_table):
        sql = _sql(
            QueryDescription(
                target_table='t"1',
                query_mode="box_plot",
                dimensions=[Dimension(field='gr"p', flavour="discrete")],
                box_plot_fields=[BoxPlotField(field='va"l', alias='va"l')],
            ),
            "duckdb",
        )
        assert [row[0] for row in quoted_names_table.execute(sql).fetchall()] == ["a", "b"]


class TestTableSizeCount:
    """The row count behind small-table detection wrote the table name unquoted."""

    @staticmethod
    def _count_sql(dialect, table: str, database=None) -> str:
        connector = MagicMock()
        connector.sql_dialect = dialect
        connector.fetch_data.return_value = ([{"name": "row_count"}], [{"row_count": 1}])
        description = QueryDescription(target_table=table, target_database=database)

        SmallTableDetector(config=OptimizerConfig(enable_count_cache=False), connector=connector).check(description)

        return connector.fetch_data.call_args[0][0]

    def test_clickhouse_table_is_quoted(self):
        sql = self._count_sql(ClickHouseDialect(), "t WHERE 1=0 --", "db\\")
        assert sql == "SELECT COUNT(*) as row_count FROM `db\\\\`.`t WHERE 1=0 --`"

    def test_duckdb_table_is_quoted_without_database(self):
        sql = self._count_sql(DuckDbDialect(), 'my "data" file', "default")
        assert sql == 'SELECT COUNT(*) as row_count FROM "my ""data"" file"'


class TestClickHouseConnectorMetadata:
    @staticmethod
    def _connector():
        connector = ClickHouseConnector()
        connector.client = MagicMock()
        connector.client.query.return_value.result_rows = []
        return connector

    def test_list_tables_escapes_the_database_name(self):
        connector = self._connector()
        connector.list_tables("db\\")
        connector.client.query.assert_called_once_with("SHOW TABLES FROM `db\\\\`")

    def test_list_columns_escapes_database_and_table(self):
        connector = self._connector()
        connector.list_columns("db\\", "t\\")
        assert connector.client.query.call_args[0][0] == "DESCRIBE TABLE `db\\\\`.`t\\\\`"


def test_hive_partition_name_with_a_quote_becomes_a_queryable_view(tmp_path):
    # Partition names come from the folder structure the client reports.
    parquet_path = str(tmp_path / "part.parquet")
    duckdb.sql(f"COPY (SELECT 1 AS n) TO '{parquet_path}' (FORMAT PARQUET)")
    connector = HiveParquetConnector()
    connector._loaded_partitions = {'re"gion': [parquet_path]}

    con = duckdb.connect()
    try:
        connector._create_all_views(con)
        assert con.execute('SELECT n FROM "re""gion"').fetchall() == [(1,)]
    finally:
        con.close()
