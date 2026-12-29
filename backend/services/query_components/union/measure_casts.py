# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Casts that give a measure the same ClickHouse type in every UNION branch."""

from __future__ import annotations

import re
from typing import Dict, Iterable, List, Optional, Tuple, TYPE_CHECKING

from backend.dialects.aggregations import VALUE_AGGREGATIONS
from backend.dialects.clickhouse import DATETIME64_PRECISION
from backend.services.query_components.union.null_column_builder import (
    extract_base_clickhouse_type,
)
from backend.services.query_components.window_calc_builder import computes_with_value

if TYPE_CHECKING:
    from backend.models.query import Measure

# The types to cast to, one after the other (each one as Nullable).
Casts = Tuple[str, ...]

NUMBER: Casts = ('Float64',)
TEXT: Casts = ('String',)
DAYS: Casts = ('Date32', 'Float64')

_NUMBER_TYPE = re.compile(r'U?Int\d+|Float\d+|Decimal\d*(\(.*\))?|Bool')
_DATE_TYPE = re.compile(r'Date(32)?')
_DATETIME_TYPE = re.compile(r'DateTime(64)?(\(.*\))?')
_DATETIME64_PRECISION = re.compile(r'DateTime64\((\d)')

# Virtual columns name either a logical type (UI) or an SQL type.
_TEXT_OUTPUT_TYPES = {'TEXT', 'VARCHAR', 'STRING'}
_DATETIME_OUTPUT_TYPES = {'DATETIME', 'DATE', 'TIMESTAMP'}


def clickhouse_measure_casts(
    measure: "Measure",
    branch_columns: Iterable[Dict[str, str]],
    virtual_columns: Optional[List] = None,
    column_casts: Optional[Dict[str, Dict[str, str]]] = None,
) -> Casts:
    """
    The casts for a measure, the same ones in every branch of a UNION.

    Dates and timestamps without a date_mode become epoch seconds, which is how
    ClickHouse sends a DateTime to the client anyway.

    Args:
        measure: The requested measure
        branch_columns: Column name → data type, for each branch
        virtual_columns: Optional list of VirtualColumnDefinition objects
        column_casts: Optional casts configured by the user, by column name
    """
    if measure.aggregation not in VALUE_AGGREGATIONS:
        return NUMBER

    types = [
        extract_base_clickhouse_type(columns[measure.field])
        for columns in branch_columns
        if columns.get(measure.field)
    ]
    if computes_with_value(measure):
        # The difference of two dates is a number of days, as without a UNION.
        only_dates = bool(types) and all(_DATE_TYPE.fullmatch(t) for t in types)
        return DAYS if only_dates else NUMBER

    # A part such as the month number; the timeline parts stay timestamps.
    if measure.date_mode == 'distinct' and measure.date_part:
        return NUMBER

    for vc in virtual_columns or []:
        if vc.name == measure.field:
            output_type = (vc.output_type or '').upper()
            if output_type in _TEXT_OUTPUT_TYPES:
                return TEXT
            if measure.date_mode:
                return (_timestamp([]),)
            # A number would be days or seconds, depending on the expression.
            return (_timestamp([]), *NUMBER) if output_type in _DATETIME_OUTPUT_TYPES else NUMBER

    # Date handling comes after a cast, and parses text columns.
    if measure.date_mode:
        return (_timestamp(types),)

    cast_type = ((column_casts or {}).get(measure.field) or {}).get('cast_type')
    if cast_type:
        return TEXT if cast_type.upper() in _TEXT_OUTPUT_TYPES else NUMBER

    # No types known: numbers, as measures usually are.
    if all(_NUMBER_TYPE.fullmatch(t) for t in types):
        return NUMBER
    if all(_DATE_TYPE.fullmatch(t) or _DATETIME_TYPE.fullmatch(t) for t in types):
        # A Date itself is cast to the number of days.
        has_date = any(_DATE_TYPE.fullmatch(t) for t in types)
        return (_timestamp(types), *NUMBER) if has_date else NUMBER
    return TEXT


def _timestamp(types: List[str]) -> str:
    """A type that holds the dates and timestamps of all given column types."""
    precisions = [int(p) for t in types for p in _DATETIME64_PRECISION.findall(t)]
    return f"DateTime64({max([DATETIME64_PRECISION, *precisions])}, 'UTC')"
