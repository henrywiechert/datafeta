# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Request-supplied strings must not be able to leave their SQL string literal.

ClickHouse reads a backslash inside a literal as an escape, so ``x\\'`` would
close the literal early unless the backslash itself is escaped. DuckDB has no
backslash escapes and must be left alone.
"""

import pytest
from pydantic import ValidationError

from backend.dialects import ClickHouseDialect, DuckDbDialect
from backend.models.data_source import (
    UnionTableDefinition,
    VirtualColumnDefinition,
    VirtualTableDefinition,
)
from backend.models.query import Dimension, Filter, QueryDescription
from backend.services.query_service import QueryService

# A value that ends its literal on ClickHouse when only the quote is doubled.
HOSTILE = "x\\' OR 1=1 -- "


def _sql(query_description: QueryDescription, db_type: str) -> str:
    sql, _ = QueryService().translate_to_sql(
        query_description,
        table_name=query_description.target_table,
        db_type=db_type,
        with_optimization=False,
    )
    return sql


def _filtered(filters) -> QueryDescription:
    return QueryDescription(
        target_table="t",
        target_database="db",
        dimensions=[Dimension(field="a", flavour="discrete")],
        filters=filters,
    )


class TestDialectStringLiteral:
    def test_clickhouse_escapes_backslash_and_quote(self):
        assert ClickHouseDialect().string_literal(HOSTILE) == "'x\\\\'' OR 1=1 -- '"

    def test_duckdb_escapes_the_quote_only(self):
        assert DuckDbDialect().string_literal(HOSTILE) == "'x\\'' OR 1=1 -- '"


class TestFilterValues:
    def test_clickhouse_equality(self):
        sql = _sql(_filtered([Filter(field="name", operator="=", value=HOSTILE)]), "clickhouse")
        assert "`name`='x\\\\'' OR 1=1 -- '" in sql

    def test_clickhouse_membership(self):
        sql = _sql(_filtered([Filter(field="name", operator="in", value=[HOSTILE, "ok"])]), "clickhouse")
        assert "`name` IN ('x\\\\'' OR 1=1 -- ','ok')" in sql

    def test_clickhouse_like(self):
        sql = _sql(_filtered([Filter(field="name", operator="like", value=HOSTILE)]), "clickhouse")
        assert "toString(`t`.`name`) LIKE 'x\\\\'' OR 1=1 -- '" in sql

    def test_clickhouse_datetime_wrapper(self):
        value = "2024-01-01 00:00:00.000\\' OR 1=1 -- "
        sql = _sql(_filtered([Filter(field="ts", operator=">=", value=value)]), "clickhouse")
        assert "parseDateTime64BestEffort('2024-01-01 00:00:00.000\\\\'' OR 1=1 -- ', 6)" in sql

    def test_duckdb_keeps_backslashes(self):
        sql = _sql(_filtered([Filter(field="name", operator="=", value=HOSTILE)]), "duckdb")
        assert "\"name\"='x\\'' OR 1=1 -- '" in sql


def test_clickhouse_calculated_column_constant():
    # The user types  CONCAT(a, 'x\\', ' OR 1=1 -- ')  whose first constant is  x\
    description = QueryDescription(
        target_table="t",
        target_database="db",
        dimensions=[Dimension(field="vc", flavour="discrete")],
        virtual_columns=[
            VirtualColumnDefinition(name="vc", expression="CONCAT(a, 'x\\\\', ' OR 1=1 -- ')")
        ],
    )
    assert "CONCAT(`a`,'x\\\\',' OR 1=1 -- ')" in _sql(description, "clickhouse")


class TestUnionSourceColumns:
    @staticmethod
    def _description(filters) -> QueryDescription:
        return QueryDescription(
            target_table="s1",
            target_database="db",
            dimensions=[Dimension(field="a", flavour="discrete")],
            filters=filters,
            virtual_table=VirtualTableDefinition(
                primary_table="s1",
                mode="union",
                union_tables=[UnionTableDefinition(table_name="s2")],
            ),
        )

    @pytest.mark.parametrize("db_type, quote", [("clickhouse", "`"), ("duckdb", '"')])
    def test_filter_value_with_quote_stays_one_literal(self, db_type, quote):
        sql = _sql(
            self._description([Filter(field="_source_table", operator="=", value="s1' OR '1'='1")]),
            db_type,
        )
        assert f"{quote}_source_table{quote} = 's1'' OR ''1''=''1'" in sql

    def test_clickhouse_filter_list_escapes_backslash(self):
        sql = _sql(
            self._description([Filter(field="_source_database", operator="in", value=["d\\", "e'"])]),
            "clickhouse",
        )
        assert "`_source_database` IN ('d\\\\', 'e''')" in sql

    def test_table_name_with_quote_stays_one_literal(self):
        description = self._description([])
        description.virtual_table.union_tables[0].table_name = "it's"
        assert "'it''s' AS \"_source_table\"" in _sql(description, "duckdb")


class TestTypeNamesFromRequests:
    """Type names are written into SQL as they are, so only plain ones pass."""

    @pytest.mark.parametrize("type_name", ["DOUBLE", "text", "DateTime64(6)", "DECIMAL(18, 2)"])
    def test_plain_type_names_pass(self, type_name):
        QueryDescription(target_table="t", column_casts={"a": {"cast_type": type_name}})
        VirtualColumnDefinition(name="v", expression="a", output_type=type_name)

    @pytest.mark.parametrize("type_name", ["String) FROM system.one --", "DOUBLE; DROP TABLE t"])
    def test_cast_type_with_sql_is_rejected(self, type_name):
        with pytest.raises(ValidationError):
            QueryDescription(target_table="t", column_casts={"a": {"cast_type": type_name}})

    @pytest.mark.parametrize("type_name", ["String) FROM system.one --", "DOUBLE; DROP TABLE t"])
    def test_output_type_with_sql_is_rejected(self, type_name):
        with pytest.raises(ValidationError):
            VirtualColumnDefinition(name="v", expression="a", output_type=type_name)
