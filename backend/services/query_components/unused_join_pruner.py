# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Leaving out joins that cannot change the result.

A LEFT JOIN keeps every row of the primary table and can only repeat it. Distinct
values of columns of the primary table are therefore the same without the join, which
is often the slowest part of the query.
"""
import copy
import logging
from typing import Iterator

from pypika import Query

from backend.models.query import QueryDescription

logger = logging.getLogger(__name__)


def _referenced_fields(query_desc: QueryDescription) -> Iterator[str]:
    for dimension in query_desc.dimensions:
        yield dimension.field
    for filter_ in query_desc.filters:
        yield filter_.field
    for order in query_desc.orderBy:
        yield order.field
    yield from query_desc.label_fields or []


def _uses_only_primary_table(query_desc: QueryDescription) -> bool:
    """True if every field is a plain column written as `primary_table.column`.

    Anything else, such as a calculated column, could read a joined table.
    """
    virtual_table = query_desc.virtual_table
    joined_prefixes = tuple(f"{join.table_name}." for join in virtual_table.joined_tables)
    calculated = {column.name for column in query_desc.virtual_columns or []}
    return all(
        field.startswith(f"{virtual_table.primary_table}.")
        # A table name with a dot can start with the name of the primary table.
        and not field.startswith(joined_prefixes)
        and field not in calculated
        for field in _referenced_fields(query_desc)
    )


def prune_unused_joins(query: Query, query_desc: QueryDescription) -> Query:
    """Return `query` without its joins if they cannot change the result."""
    virtual_table = query_desc.virtual_table
    if (
        not virtual_table
        or not virtual_table.joined_tables
        or query_desc.measures
        or not query._distinct
        or any(join.join_type != 'LEFT' for join in virtual_table.joined_tables)
        or not _uses_only_primary_table(query_desc)
    ):
        return query

    logger.info("Leaving out the joins: distinct values of the primary table do not need them")
    pruned = copy.copy(query)
    pruned._joins = []
    return pruned
