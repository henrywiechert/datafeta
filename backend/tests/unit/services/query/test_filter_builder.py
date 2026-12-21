# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for FilterBuilder behavior."""

import pytest

from backend.services.query_components.filter_builder import FilterBuilder
from backend.services.query_service import QueryService
from backend.models.query import QueryDescription, Dimension, Filter, Measure, OrderBy


def test_in_filter_with_null_expands_to_is_null():
    qs = QueryService()
    desc = QueryDescription(
        target_table="sales",
        dimensions=[Dimension(field="category", flavour="discrete")],
        filters=[Filter(field="category", operator="in", value=["Books", None])],
    )

    ctx = qs._build_table_context(desc, "duckdb", "sales")

    # Create a simple field parser that resolves to the primary table
    def parse_field(field_name: str):
        return ctx.primary_table.field(field_name)

    builder = FilterBuilder(
        parse_field_reference=parse_field,
        get_field_with_cast=qs._get_field_with_cast,
    )

    criteria = builder.build(desc, ctx.table_map, ctx.default_table, "duckdb", ctx.primary_table)
    assert len(criteria) >= 1

    sql = criteria[0].get_sql(quote_char='"')
    assert 'IS NULL' in sql or 'ISNULL' in sql or 'is null' in sql.lower()
    assert 'IN' in sql


def _not_in_sql(values):
    qs = QueryService()
    desc = QueryDescription(
        target_table="sales",
        dimensions=[Dimension(field="category", flavour="discrete")],
        filters=[Filter(field="category", operator="not in", value=values)],
    )
    ctx = qs._build_table_context(desc, "duckdb", "sales")
    builder = FilterBuilder(
        parse_field_reference=lambda name: ctx.primary_table.field(name),
        get_field_with_cast=qs._get_field_with_cast,
    )
    criteria = builder.build(desc, ctx.table_map, ctx.default_table, "duckdb", ctx.primary_table)
    return criteria[0].get_sql(quote_char='"')


def test_not_in_filter_without_null_keeps_null_rows():
    sql = _not_in_sql(["Books"])

    assert 'NOT "category" IN' in sql or 'NOT IN' in sql
    assert '"category" IS NULL' in sql
    assert ' OR ' in sql


def test_not_in_filter_with_null_excludes_null_rows():
    sql = _not_in_sql(["Books", None])

    assert '"category" IS NOT NULL' in sql or 'NOT "category" IS NULL' in sql
    assert ' OR ' not in sql


def test_not_like_filter_builds_negated_like_sql():
    qs = QueryService()
    desc = QueryDescription(
        target_table="sales",
        dimensions=[Dimension(field="category", flavour="discrete")],
        filters=[Filter(field="category", operator="not like", value="%Books%")],
    )

    ctx = qs._build_table_context(desc, "duckdb", "sales")

    def parse_field(field_name: str):
        return ctx.primary_table.field(field_name)

    builder = FilterBuilder(
        parse_field_reference=parse_field,
        get_field_with_cast=qs._get_field_with_cast,
    )

    criteria = builder.build(desc, ctx.table_map, ctx.default_table, "duckdb", ctx.primary_table)
    assert len(criteria) >= 1

    sql = criteria[0].get_sql(quote_char='"').lower()
    assert 'not' in sql
    assert 'like' in sql


def test_not_ilike_filter_builds_negated_ilike_sql():
    qs = QueryService()
    desc = QueryDescription(
        target_table="sales",
        dimensions=[Dimension(field="category", flavour="discrete")],
        filters=[Filter(field="category", operator="not ilike", value="%books%")],
    )

    ctx = qs._build_table_context(desc, "duckdb", "sales")

    def parse_field(field_name: str):
        return ctx.primary_table.field(field_name)

    builder = FilterBuilder(
        parse_field_reference=parse_field,
        get_field_with_cast=qs._get_field_with_cast,
    )

    criteria = builder.build(desc, ctx.table_map, ctx.default_table, "duckdb", ctx.primary_table)
    assert len(criteria) >= 1

    sql = criteria[0].get_sql(quote_char='"').lower()
    assert 'not' in sql
    assert 'ilike' in sql


def _range_desc(include_nulls: bool) -> QueryDescription:
    return QueryDescription(
        target_table="sales",
        dimensions=[Dimension(field="category", flavour="discrete")],
        measures=[Measure(field="*", aggregation="count", alias="COUNT(*)")],
        filters=[
            Filter(field="price", operator=">=", value=0, include_nulls=include_nulls),
            Filter(field="price", operator="<=", value=5, include_nulls=include_nulls),
        ],
        orderBy=[OrderBy(field="category")],
    )


def test_range_filter_with_include_nulls_adds_is_null_alternative():
    qs = QueryService()
    desc = _range_desc(include_nulls=True)
    ctx = qs._build_table_context(desc, "duckdb", "sales")

    builder = FilterBuilder(
        parse_field_reference=lambda name: ctx.primary_table.field(name),
        get_field_with_cast=qs._get_field_with_cast,
    )
    criteria = builder.build(desc, ctx.table_map, ctx.default_table, "duckdb", ctx.primary_table)

    sqls = [c.get_sql(quote_char='"') for c in criteria]
    assert sqls == ['"price">=0 OR "price" IS NULL', '"price"<=5 OR "price" IS NULL']


def test_range_filter_include_nulls_execution():
    duckdb = pytest.importorskip("duckdb")
    con = duckdb.connect()
    con.execute(
        """
        CREATE TABLE sales (category VARCHAR, price DOUBLE);
        INSERT INTO sales VALUES ('in_range', 1), ('no_price', NULL), ('too_high', 10);
        """
    )
    qs = QueryService()

    def categories(include_nulls: bool):
        sql, _ = qs.translate_to_sql(
            query_desc=_range_desc(include_nulls),
            table_name="sales",
            db_type="duckdb",
            with_sampling=False,
            with_optimization=False,
        )
        return [row[0] for row in con.execute(sql).fetchall()]

    try:
        assert categories(include_nulls=False) == ["in_range"]
        assert categories(include_nulls=True) == ["in_range", "no_price"]
    finally:
        con.close()
