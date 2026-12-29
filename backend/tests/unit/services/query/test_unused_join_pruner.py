# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Joins are left out only where they cannot change the result."""

from unittest.mock import Mock

import duckdb
import pytest
from pypika import Query, Table

from backend.models.data_source import (
    TableJoinDefinition,
    VirtualColumnDefinition,
    VirtualTableDefinition,
)
from backend.models.query import Dimension, Filter, Measure, OrderBy, QueryDescription
from backend.services.optimization.strategies.distinct_pairs import DistinctPairStrategy
from backend.services.query_service import QueryService


def _sql(dimensions=('orders.day',), join_type='LEFT', **kwargs):
    flavour = kwargs.pop('flavour', 'discrete')
    desc = QueryDescription(
        target_table='orders',
        dimensions=[Dimension(field=f, flavour=flavour) for f in dimensions],
        virtual_table=VirtualTableDefinition(
            primary_table='orders',
            joined_tables=[TableJoinDefinition(
                table_name='customers',
                join_type=join_type,
                on_conditions=['orders.customer_id = customers.id'],
            )],
        ),
        **kwargs,
    )
    return QueryService().translate_to_sql(desc, 'orders', db_type='duckdb')[0]


def test_distinct_values_of_the_primary_table_need_no_join():
    sql = _sql(
        dimensions=('orders.day', 'orders.shop'),
        filters=[Filter(field='orders.shop', operator='=', value='x')],
        orderBy=[OrderBy(field='orders.day')],
    )

    assert 'SELECT DISTINCT' in sql
    assert 'JOIN' not in sql


@pytest.mark.parametrize('kwargs', [
    {'dimensions': ('orders.day', 'customers.name')},
    {'filters': [Filter(field='customers.name', operator='=', value='x')]},
    {'orderBy': [OrderBy(field='customers.name')]},
    {'label_fields': ['customers.name']},
    {'measures': [Measure(field='orders.amount', aggregation='sum', alias='total')]},
    {'join_type': 'INNER'},
    {'join_type': 'RIGHT'},
    {'join_type': 'FULL'},
    # Rows repeated by the join are part of the result.
    {'flavour': 'continuous'},
    {'force_raw_rows': True},
    {
        'dimensions': ('orders.day', 'calc'),
        'virtual_columns': [VirtualColumnDefinition(
            name='calc', expression='customers.points + 1', output_type='DOUBLE',
        )],
    },
])
def test_other_joins_stay(kwargs):
    assert 'JOIN' in _sql(**kwargs)


def test_the_result_is_the_same_as_with_the_join():
    con = duckdb.connect()
    con.execute("CREATE TABLE orders AS SELECT * FROM (VALUES (1, 'x', 1), (1, 'x', 2), "
                "(2, 'y', 3), (NULL, 'z', 1)) t(day, shop, customer_id)")
    con.execute("CREATE TABLE customers AS SELECT * FROM (VALUES (1), (1), (2)) t(id)")

    pruned = _sql(orderBy=[OrderBy(field='orders.day')])
    joined = pruned.replace(
        'FROM "orders"',
        'FROM "orders" LEFT JOIN "customers" ON "orders"."customer_id"="customers"."id"',
    )

    assert joined != pruned
    assert con.execute(pruned).fetchall() == con.execute(joined).fetchall()


def test_joined_tables_get_no_size_estimate():
    """The estimator reads only the primary table and failed on the field names."""
    estimator = Mock()
    desc = QueryDescription(
        target_table='orders',
        dimensions=[Dimension(field='orders.day', flavour='continuous')],
        virtual_table=VirtualTableDefinition(primary_table='orders'),
    )

    DistinctPairStrategy(estimator=estimator).apply(Query.from_('orders'), desc, Table('orders'))

    estimator.estimate_distinct_reduction.assert_not_called()
