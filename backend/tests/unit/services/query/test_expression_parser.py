# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""The SQL that virtual column expressions may use, and the messages for the rest."""

import duckdb
import pytest
from pypika import Table

from backend.exceptions import QueryGenerationError
from backend.models.data_source import VirtualColumnDefinition
from backend.services.query_components.expression_parser import referenced_columns
from backend.services.query_components.virtual_column_builder import VirtualColumnExpressionBuilder


def _sql(expression: str, db_type: str = 'duckdb', column_types=None) -> str:
    table = Table('t')
    builder = VirtualColumnExpressionBuilder({'t': table}, table, db_type=db_type, column_types=column_types)
    term = builder.register_virtual_column(VirtualColumnDefinition(name='v', expression=expression))
    return term.get_sql(quote_char='"')


def _error(expression: str) -> str:
    with pytest.raises(QueryGenerationError) as caught:
        _sql(expression)
    return str(caught.value.__cause__)


@pytest.mark.parametrize('expression, expected', [
    ("a > 1 AND b < 2", '"a">1 AND "b"<2'),
    ("a = 1 or b = 2 and c = 3", '"a"=1 OR ("b"=2 AND "c"=3)'),
    ("(a = 1 OR b = 2) AND c = 3", '("a"=1 OR "b"=2) AND "c"=3'),
    ("NOT (a = 1 OR b = 2)", 'NOT ("a"=1 OR "b"=2)'),
    ("a IN (1, 2)", '"a" IN (1,2)'),
    ("a NOT IN ('x', 'y')", "NOT \"a\" IN ('x','y')"),
    ("a LIKE 'x%'", "\"a\" LIKE 'x%'"),
    ("a NOT LIKE 'x%'", "NOT \"a\" LIKE 'x%'"),
    ("a BETWEEN 1 AND 2 AND b = 3", '"a" BETWEEN 1 AND 2 AND "b"=3'),
    ("a IS NULL", '"a" IS NULL'),
    ("a IS NOT NULL", 'NOT "a" IS NULL'),
    ("a <> 1", '"a"<>1'),
    ("a || '-' || b", "((\"a\" || '-') || \"b\")"),
    ("NULLIF(a, 0)", 'NULLIF("a",0)'),
    ("round(a, 2)", 'ROUND("a",2)'),
    ("CASE a WHEN 1 THEN 'x' ELSE 'y' END", "CASE WHEN \"a\"=1 THEN 'x' ELSE 'y' END"),
])
def test_sql_syntax(expression, expected):
    assert _sql(expression) == expected


@pytest.mark.parametrize('expression, expected', [
    # The values are x = 7, y = 2, name = 'Ann_Lee', gap = NULL.
    ("x - -5", 12),
    ("x - -y", 9),
    ("-(x + y)", -9),
    ("x - (y - 1)", 6),
    ("x / (y * 2)", 1.75),
    ("100000 * 100000 * x", 70000000000),
    ("'it''s'", "it's"),
    ("name || '!' || x", "Ann_Lee!7"),
    ("SPLIT(name, \"_\", 2)", "Lee"),
    ("COALESCE(gap, 3) + x", 10),
    ("x / NULLIF(y - 2, 0)", None),
    ("CASE WHEN gap IS NULL THEN 'none' ELSE 'some' END", "none"),
    ("CASE WHEN x > 5 AND y > 5 THEN 'both' WHEN x > 5 OR y > 5 THEN 'one' ELSE 'no' END", "one"),
    ("CASE WHEN x > 5 THEN CASE WHEN y > 5 THEN 'a' ELSE 'b' END ELSE 'c' END", "b"),
    ("CASE WHEN name LIKE 'Ann%' AND x BETWEEN 1 AND 9 AND y IN (2, 3) THEN 1 ELSE 0 END", 1),
    ("CASE WHEN NOT (x = 7) OR name NOT IN ('a') THEN 'yes' END", "yes"),
])
def test_values(expression, expected):
    row = duckdb.sql(
        f"SELECT {_sql(expression, column_types={'x': 'INTEGER', 'y': 'INTEGER', 'name': 'VARCHAR'})} "
        "FROM (SELECT 7 AS x, 2 AS y, 'Ann_Lee' AS name, CAST(NULL AS INTEGER) AS gap)"
    ).fetchone()
    assert row[0] == expected


@pytest.mark.parametrize('expression, message', [
    ("ROUND(a", "The expression ends too early. ) is missing."),
    ("a b", "Unexpected b after a."),
    ("a = 'x", "A closing ' is missing."),
    ("CASE WHEN a = 1 'x' END", "Unexpected 'x' after 1. THEN is missing."),
    ("CASE WHEN a = 1 THEN 'x'", "The expression ends too early. END is missing."),
    ("FOO(a)", "FOO is not a supported function."),
    ("ABS(a, 2)", "ABS needs 1 value(s), but has 2."),
    ("1 < a < 5", "Combine several comparisons with AND or OR."),
    ("update * 2", "Forbidden keyword in expression: update. If it is a column, put it in double quotes."),
])
def test_messages(expression, message):
    assert _error(expression).startswith(message)


def test_deep_nesting_is_reported():
    assert _error('(' * 5000 + 'a' + ')' * 5000) == "The expression is nested too deeply."


def test_cast_accepts_only_a_type_name():
    assert _sql("CAST(a, 'VARCHAR')") == 'CAST("a" AS VARCHAR)'
    assert 'Invalid SQL type name' in _error("CAST(a, 'INT) FROM secrets --')")


def test_quoted_names():
    types = {'Bill length (mm)': 'DOUBLE', 'update': 'DOUBLE', 'my-col': 'DOUBLE', 'say "hi"': 'DOUBLE'}
    assert _sql('"Bill length (mm)" * 2', column_types=types) == '"Bill length (mm)"*2'
    assert _sql('"update" + "my-col"', column_types=types) == '"update"+"my-col"'
    assert _sql('`my-col` * 2') == '"my-col"*2'  # backticks always name a column
    assert _sql('"say ""hi""" * 2', column_types=types) == '"say ""hi"""*2'


def test_referenced_columns():
    expression = "CASE WHEN \"Body mass (g)\" > 1 AND a.b IN (c, 'd') THEN SPLIT(name, \"_\", 1) END"
    assert referenced_columns(expression, lambda name: ' ' in name) == ['Body mass (g)', 'a.b', 'c', 'name']
