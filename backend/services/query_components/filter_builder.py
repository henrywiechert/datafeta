# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Builder for translating QueryDescription filters into PyPika criteria."""

from __future__ import annotations

import logging
import re
from typing import TYPE_CHECKING, Any, Callable, Dict, Iterable, List, Optional

from pypika import Criterion
from pypika.functions import Cast

from backend.dialects import get_dialect
from backend.dialects.clickhouse import DATETIME64_PRECISION
from backend.exceptions import QueryGenerationError
from backend.models.query import QueryDescription
from backend.services.query_components.aggregation_builder import (
    build_aggregate_term,
    requires_order_arg,
)
from backend.services.query_components.field_term_resolver import FieldTermResolver
from backend.services.query_components.terms import CastField, CustomFunction

if TYPE_CHECKING:
    from backend.dialects import SqlDialect

logger = logging.getLogger(__name__)


OPERATOR_MAP: Dict[str, Callable[[Any, Any], Criterion]] = {
    "=": lambda f, v: f == v,
    "!=": lambda f, v: f != v,
    ">": lambda f, v: f > v,
    "<": lambda f, v: f < v,
    ">=": lambda f, v: f >= v,
    "<=": lambda f, v: f <= v,
    "in": lambda f, v: f.isin(v),
    "not in": lambda f, v: ~f.isin(v),
    "like": lambda f, v: f.like(v),
    "ilike": lambda f, v: f.ilike(v),
    "not like": lambda f, v: ~f.like(v),
    "not ilike": lambda f, v: ~f.ilike(v),
    "is null": lambda f, v: f.isnull(),
    "is not null": lambda f, v: f.notnull(),
}


PATTERN_OPERATORS = frozenset({"like", "ilike", "not like", "not ilike"})

_DATE_WITH_TIME = re.compile(r'\d{4}-\d{2}-\d{2}[T ]')
_TIME_WITH_ZONE = re.compile(r'\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})')


def needs_column_type(definition: Any) -> bool:
    """True for a filter whose SQL depends on the physical type of its column.

    Date parts are parsed by type, a pattern matches text only, and ClickHouse
    compares timestamps with a Date or DateTime column in their own ways.
    """
    if definition.date_part or definition.date_mode or definition.operator in PATTERN_OPERATORS:
        return True
    values = definition.value if isinstance(definition.value, list) else [definition.value]
    return any(isinstance(entry, str) and _DATE_WITH_TIME.match(entry) for entry in values)


def text_term(term: Any, dialect: "SqlDialect") -> Any:
    """The term converted to text."""
    if dialect.name == "clickhouse":
        return CustomFunction('toString', [term])
    return Cast(term, 'VARCHAR')


class FilterBuilder:
    """Encapsulates filter translation, null-guard injection, and regex sampling hooks."""

    def __init__(
        self,
        parse_field_reference: Callable[[str], Any],
        get_field_with_cast: Callable[[Any, str, Optional[Dict[str, Dict[str, str]]]], Any],
        operator_map: Optional[Dict[str, Callable[[Any, Any], Criterion]]] = None,
    ) -> None:
        self._parse_field_reference = parse_field_reference
        self._get_field_with_cast = get_field_with_cast
        self._operator_map = operator_map or OPERATOR_MAP

    def build(
        self,
        query_desc: QueryDescription,
        table_map: Dict[str, Any],
        default_table: Any,
        dialect: "SqlDialect | str",
        primary_table: Any,
        column_types: Optional[Dict[str, str]] = None,
    ) -> List[Criterion]:
        """Return WHERE-clause criteria (scope='row' filters, null guards, regex sampling)."""
        dialect = self._coerce_dialect(dialect)
        resolver = FieldTermResolver(
            self._parse_field_reference, dialect, query_desc.column_casts, column_types
        )
        criteria: List[Criterion] = []

        for definition in query_desc.filters:
            # HAVING (group-scoped) filters are handled separately in build_having()
            if getattr(definition, 'scope', 'row') == 'group':
                continue
            # Skip source tracking columns - they are handled in outer query for UNION mode
            if definition.field in ("_source_database", "_source_table"):
                continue

            operator_func = self._operator_map.get(definition.operator)
            if not operator_func:
                raise QueryGenerationError(f"Unsupported filter operator: {definition.operator}")

            field = self._resolve_field_definition(definition, resolver=resolver)
            value = definition.value
            if self._filters_whole_date(definition, resolver):
                value = self._dates_without_time(value)

            if definition.operator in {"is null", "is not null"}:
                criteria.append(operator_func(field, None))
            elif definition.operator in PATTERN_OPERATORS:
                criteria.append(
                    operator_func(self._as_text(field, definition, resolver, dialect), value)
                )
            elif definition.operator in {"in", "not in"}:
                if dialect.name == "clickhouse" and self._filters_timeline(definition):
                    field, value = self._timeline_instants(field, value)
                criteria.extend(
                    self._handle_membership_filter(
                        operator=definition.operator,
                        field=field,
                        value=self._instants_of_column_type(value, definition, resolver),
                    )
                )
            else:
                wrapped_value = self._wrap_datetime_value_if_needed(value, dialect)
                criterion = operator_func(field, wrapped_value)
                if definition.include_nulls:
                    criterion = criterion | field.isnull()
                criteria.append(criterion)

        # Automatic NULL filtering for continuous dimensions
        if query_desc.dimensions and not query_desc.keep_null_rows:
            for dim in query_desc.dimensions:
                if dim.flavour == "continuous":
                    dim_field = resolver.resolve_base(dim.field)
                    criteria.append(dim_field.notnull())

        if query_desc.distinct_value_regex and query_desc.dimensions:
            criteria.append(
                self._build_distinct_regex_filter(query_desc, primary_table, dialect, resolver)
            )

        return criteria

    def build_having(
        self,
        query_desc: QueryDescription,
        dialect: "SqlDialect",
        table_map: Dict[str, Any],
        default_table: Any,
    ) -> List[Criterion]:
        """Return HAVING-clause criteria for group-scoped (measure) filters.

        Each filter with scope='group' must reference a measure alias that exists in
        query_desc.measures.  The aggregation expression is rebuilt from the Measure
        definition through the same dialect-driven builder the SELECT clause uses, so
        the filter always tests exactly the expression it is filtering on.
        """
        having_criteria: List[Criterion] = []

        # Build alias -> Measure lookup
        alias_to_measure = {m.alias: m for m in query_desc.measures}

        for definition in query_desc.filters:
            if getattr(definition, 'scope', 'row') != 'group':
                continue

            measure = alias_to_measure.get(definition.field)
            if measure is None:
                # The measure may have been removed from the view while the filter is
                # still active.  SQL permits HAVING on aggregates not in SELECT, so
                # parse the alias string (e.g. "AVG(col.name)") and reconstruct the
                # expression directly instead of raising an error.
                alias_match = re.fullmatch(
                    r'(\w+)\((.+)\)', definition.field.strip()
                )
                if alias_match is None:
                    raise QueryGenerationError(
                        f"HAVING filter references unknown measure alias '{definition.field}' "
                        f"and its format could not be parsed. "
                        f"Available aliases: {list(alias_to_measure)}"
                    )
                agg_name, raw_col = alias_match.group(1).lower(), alias_match.group(2)
                if dialect.aggregate_spec(agg_name) is None:
                    raise QueryGenerationError(
                        f"HAVING filter references unknown measure alias '{definition.field}' "
                        f"with unsupported aggregation '{agg_name}'. "
                        f"Available aliases: {list(alias_to_measure)}"
                    )
                if requires_order_arg(dialect, agg_name):
                    # Two-argument aggregations need an ordering column, which the
                    # alias string does not carry and no Measure is left to supply.
                    raise QueryGenerationError(
                        f"HAVING filter on '{definition.field}' cannot be rebuilt: "
                        f"aggregation '{agg_name}' needs an ordering column, which is "
                        f"only available while its measure is still in the view. "
                        f"Available aliases: {list(alias_to_measure)}"
                    )
                field_ref = self._parse_field_reference(raw_col)
                agg_term = build_aggregate_term(
                    dialect, agg_name, field_ref, field_name=raw_col
                )
            else:
                # Resolve the raw column; table-prefix handling mirrors the WHERE path
                field_ref = self._parse_field_reference(measure.field)
                arg_ref = (
                    self._parse_field_reference(measure.aggregation_arg)
                    if measure.aggregation_arg
                    else None
                )
                agg_term = build_aggregate_term(
                    dialect,
                    measure.aggregation,
                    field_ref,
                    arg_term=arg_ref,
                    field_name=measure.field,
                )

            operator_func = self._operator_map.get(definition.operator)
            if not operator_func:
                raise QueryGenerationError(
                    f"Unsupported operator '{definition.operator}' in HAVING filter."
                )

            if definition.operator in {"is null", "is not null"}:
                having_criteria.append(operator_func(agg_term, None))
            else:
                having_criteria.append(operator_func(agg_term, definition.value))

        return having_criteria

    def _resolve_field_definition(
        self,
        definition: Any,
        *,
        resolver: FieldTermResolver,
    ) -> Any:
        if self._filters_whole_date(definition, resolver):
            # Converted like in the SELECT, the column could not use its primary
            # key or partitions.
            return resolver.resolve_column(definition.field)
        return resolver.resolve(
            definition.field, definition.date_part, definition.date_mode
        )

    @staticmethod
    def _filters_whole_date(definition: Any, resolver: FieldTermResolver) -> bool:
        """True for a filter on a ClickHouse Date column itself, not on a part of it."""
        return not definition.date_part and resolver.is_clickhouse_date(definition.field)

    @staticmethod
    def _filters_timeline(definition: Any) -> bool:
        """True for a filter on the periods of a timeline, such as January 2025."""
        return bool(definition.date_part) and definition.date_mode == "timeline"

    @staticmethod
    def _timeline_instants(field: Any, value: Any) -> tuple[Any, Any]:
        """The periods of a timeline and the values of an IN list as the same type.

        The type of a period depends on its part and on the column, ClickHouse needs
        exactly that type in an IN list, and it cannot read a time zone in text.
        """
        def instant(entry: Any) -> Any:
            if not isinstance(entry, str):
                return entry
            return CustomFunction("parseDateTime64BestEffort", [entry, DATETIME64_PRECISION, "UTC"])

        if not isinstance(value, list):
            return field, value
        field = CustomFunction("toDateTime64", [field, DATETIME64_PRECISION, "UTC"])
        return field, [instant(entry) for entry in value]

    @staticmethod
    def _dates_without_time(value: Any) -> Any:
        """Cut the time off the value, or off each value of an IN list.

        Clients get a Date column as timestamps and send them back. ClickHouse cannot
        read '2024-01-18T00:00:00' as a Date, and compares a Date with a timestamp as
        midnight in the time zone of the server, which moves a range by a day.
        """
        def cut(entry: Any) -> Any:
            return entry[:10] if isinstance(entry, str) and _DATE_WITH_TIME.match(entry) else entry

        return [cut(entry) for entry in value] if isinstance(value, list) else cut(value)

    @staticmethod
    def _instants_of_column_type(
        value: Any, definition: Any, resolver: FieldTermResolver
    ) -> Any:
        """Convert the timestamps of an IN list to the type of a ClickHouse column.

        ClickHouse cannot read a time zone in text, and an IN list needs the exact
        type of the column.
        """
        column_type = resolver.clickhouse_timestamp_type(definition.field)
        if definition.date_part or column_type is None or not isinstance(value, list):
            return value
        return [
            CastField(
                CustomFunction("parseDateTime64BestEffort", [entry, DATETIME64_PRECISION]),
                column_type,
            )
            if isinstance(entry, str) and _TIME_WITH_ZONE.fullmatch(entry)
            else entry
            for entry in value
        ]

    @staticmethod
    def _as_text(
        field: Any, definition: Any, resolver: FieldTermResolver, dialect: "SqlDialect"
    ) -> Any:
        """The field as the text a pattern is compared with, since LIKE takes text only."""
        name = definition.field
        if definition.date_part or definition.date_mode:
            return text_term(field, dialect)
        if resolver.is_text_column(name):
            # Unconverted, the column can use its index.
            return field
        text = text_term(resolver.resolve_column(name), dialect)
        if dialect.name == "duckdb" and resolver.is_decimal_column(name):
            # '5.0' and '5.50' as the value list shows them: 5 and 5.5
            return CustomFunction(
                "regexp_replace", [text, r"\.0+$|(\.\d*[1-9])0+$", r"\1"]
            )
        return text

    def _handle_membership_filter(
        self,
        *,
        operator: str,
        field: Any,
        value: Any,
    ) -> Iterable[Criterion]:
        if not isinstance(value, list):
            raise QueryGenerationError(
                f"Value for '{operator}' operator must be a list."
            )

        non_null_values = [entry for entry in value if entry is not None]
        has_null = any(entry is None for entry in value)

        if operator == "in":
            if non_null_values and has_null:
                in_criterion = field.isin(tuple(non_null_values))
                null_criterion = field.isnull()
                return [in_criterion | null_criterion]
            if non_null_values:
                return [field.isin(tuple(non_null_values))]
            if has_null:
                return [field.isnull()]
            return []

        # operator == 'not in'
        if non_null_values and has_null:
            not_in_criterion = ~field.isin(tuple(non_null_values))
            not_null_criterion = field.notnull()
            return [not_in_criterion & not_null_criterion]
        if non_null_values:
            # SQL's `NULL NOT IN (...)` is NULL, which would silently drop NULL rows.
            # NULL was not listed, so those rows must stay.
            return [~field.isin(tuple(non_null_values)) | field.isnull()]
        if has_null:
            return [field.notnull()]
        return []

    def _build_distinct_regex_filter(
        self,
        query_desc: QueryDescription,
        primary_table: Any,
        dialect: "SqlDialect",
        resolver: FieldTermResolver,
    ) -> Criterion:
        """Build a LIKE filter for distinct value queries.
        
        Always cast to string before LIKE comparison to support both
        string and numeric columns. LIKE only works on string types in SQL.
        """
        dim = query_desc.dimensions[0]

        # Base term uses the primary table directly (distinct-value queries are
        # single-table); datetime extraction is layered on via the shared resolver.
        field_expr = self._get_field_with_cast(
            primary_table, dim.field, query_desc.column_casts
        )
        field_expr = resolver.apply_datetime(
            field_expr, dim.field, dim.date_part, dim.date_mode
        )

        string_expr = text_term(field_expr, dialect)

        like_pattern = f"%{query_desc.distinct_value_regex}%"
        logger.info("Applied LIKE filter for distinct values: %s", like_pattern)
        return string_expr.like(like_pattern)

    def _coerce_dialect(self, dialect: "SqlDialect | str") -> "SqlDialect":
        if isinstance(dialect, str):
            return get_dialect(dialect)
        return dialect

    def _wrap_datetime_value_if_needed(self, value: Any, dialect: "SqlDialect") -> Any:
        """
        Wrap datetime string values for databases that need it (e.g., ClickHouse).
        
        ClickHouse requires explicit conversion for DateTime64 comparisons.
        """
        is_datetime = isinstance(value, str) and self._is_datetime_string(value)
        wrapped = dialect.wrap_datetime_comparison(value, is_datetime)
        
        # The dialect returns raw string for ClickHouse, convert to CustomFunction
        if wrapped != value and dialect.name == "clickhouse" and is_datetime:
            logger.debug(
                "Wrapping datetime value '%s' with parseDateTime64BestEffort for ClickHouse",
                value
            )
            return CustomFunction("parseDateTime64BestEffort", [value, DATETIME64_PRECISION])
        
        return value
    
    def _is_datetime_string(self, value: str) -> bool:
        """
        Check if a string looks like a datetime with milliseconds.
        
        Examples:
        - '2023-10-26 13:05:54.479' -> True
        - '2023-10-26T13:05:54.479Z' -> True
        - '2023-10-26' -> False
        - 'some text' -> False
        """
        # Check for datetime pattern: contains both date-like and time-like parts
        # with optional milliseconds
        if not isinstance(value, str):
            return False
        
        # Look for datetime patterns: YYYY-MM-DD followed by time with colons
        # and optionally a decimal point for milliseconds
        has_date = "-" in value and len(value.split("-")[0]) == 4
        has_time = ":" in value
        has_milliseconds = "." in value and ":" in value.split(".")[-2]
        
        return has_date and has_time and has_milliseconds
