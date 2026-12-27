# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Builder responsible for assembling the SELECT clause for QueryService."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING, Any, Callable, Dict, Optional, Set

from pypika.terms import Function

from backend.dialects.aggregations import COUNT_STAR, VALUE_AGGREGATIONS
from backend.exceptions import QueryGenerationError
from backend.models.query import QueryDescription
from backend.services.datetime_service import DateTimeService
from backend.services.query_components.aggregation_builder import build_aggregate_term
from backend.services.query_components.contexts import SelectClauseResult
from backend.services.query_components.field_term_resolver import FieldTermResolver
from backend.services.query_components.terms import CastField
from backend.services.query_components.window_calc_builder import computes_with_value

if TYPE_CHECKING:
    from backend.dialects import SqlDialect

logger = logging.getLogger(__name__)


class SelectClauseBuilder:
    """Encapsulates logic for constructing SELECT fields and alias metadata."""

    def __init__(
        self,
        parse_field_reference: Callable[[str], Any],
        apply_cast_if_configured: Callable[[str, Any, Optional[Dict[str, Dict[str, str]]]], Any],
        vc_builder: Optional[Any] = None,  # VirtualColumnExpressionBuilder
    ) -> None:
        self._parse_field_reference = parse_field_reference
        self._apply_cast_if_configured = apply_cast_if_configured
        self._vc_builder = vc_builder

    def build(
        self,
        query_desc: QueryDescription,
        table_map: Dict[str, Any],
        default_table: Any,
        dialect: "SqlDialect",
        rounding_config: Dict[str, Any],
        binning_config: Dict[str, Any],
        use_category_dedup: bool,
        column_types: Optional[Dict[str, str]] = None,
    ) -> SelectClauseResult:
        select_fields: list[Any] = []
        all_aliases: Set[str] = set()
        groupby_field_info_for_dedup: list[tuple[str, Optional[Any]]] = []

        resolver = FieldTermResolver(
            self._parse_field_reference,
            dialect,
            query_desc.column_casts,
            column_types,
        )

        if query_desc.dimensions:
            for dim in query_desc.dimensions:
                # Handle source tracking columns as literals for single-table queries
                # (UnionQueryBuilder handles these differently for union mode)
                if dim.field == "_source_database":
                    # Add as literal value
                    from pypika.terms import ValueWrapper
                    database_value = query_desc.target_database or ''
                    field_term = ValueWrapper(database_value).as_(dim.field)
                    select_fields.append(field_term)
                    all_aliases.add(dim.field)
                    continue
                
                if dim.field == "_source_table":
                    # Add as literal value
                    from pypika.terms import ValueWrapper
                    table_value = query_desc.target_table
                    field_term = ValueWrapper(table_value).as_(dim.field)
                    select_fields.append(field_term)
                    all_aliases.add(dim.field)
                    continue

                field_term = resolver.resolve_base(dim.field)

                # Check if this is a virtual column that needs aliasing
                is_virtual_column = self._vc_builder and self._vc_builder.is_virtual_column(dim.field)

                # Skip optimization binning if user has explicitly selected a datetime part
                # User's explicit selection takes precedence over automatic optimization
                has_explicit_datetime_part = dim.date_part and dim.date_mode
                # Binning already ran the datetime pipeline (incl. parsing a text
                # column); a second pass would parse the binned timestamp again.
                datetime_applied = False

                if (
                    binning_config
                    and dim.field in binning_config
                    and getattr(dim, "date_mode", None) == "timeline"
                    and not has_explicit_datetime_part  # Skip if user selected a specific part
                ):
                    unit = binning_config[dim.field]
                    # Route binning through the shared datetime service so the
                    # expression matches explicit timeline parts: UTC-normalized
                    # and, on ClickHouse, never Date-typed (a raw
                    # date_trunc('year'|'month', ...) returns Date, which Arrow
                    # serializes as UInt16 days and the frontend misreads as
                    # epoch seconds near 1970).
                    binned_expr = resolver.apply_datetime(field_term, dim.field, unit, "timeline")
                    if use_category_dedup:
                        groupby_field_info_for_dedup.append((dim.field, f"binned_{unit}"))
                    field_term = binned_expr.as_(dim.field)
                    all_aliases.add(dim.field)
                    datetime_applied = True
                    logger.debug("Applied datetime binning to %s with unit %s", dim.field, unit)
                elif binning_config and dim.field in binning_config and has_explicit_datetime_part:
                    logger.debug(
                        "Skipping optimization binning for %s - user selected explicit datetime part: %s (%s)",
                        dim.field, dim.date_part, dim.date_mode
                    )

                elif rounding_config and dim.field in rounding_config and dim.flavour == "continuous":
                    from backend.services.optimization.strategies.adaptive_rounding import RoundingHelper

                    precision = rounding_config[dim.field]
                    rounded_expr = RoundingHelper.create_round_expression(field_term, precision, dialect.name)
                    if use_category_dedup:
                        groupby_field_info_for_dedup.append((dim.field, precision))
                    field_term = rounded_expr.as_(dim.field)
                    all_aliases.add(dim.field)
                    logger.debug("Applied rounding to %s with precision %s", dim.field, precision)

                elif use_category_dedup:
                    if dim.flavour == "continuous":
                        groupby_field_info_for_dedup.append((dim.field, None))
                        logger.debug(
                            "Added continuous dimension %s to GROUP BY for category dedup", dim.field
                        )
                    elif dim.flavour == "discrete":
                        has_filter = any(f.field == dim.field for f in query_desc.filters)
                        if has_filter:
                            groupby_field_info_for_dedup.append((dim.field, None))
                            logger.debug(
                                "Added filtered discrete dimension %s to GROUP BY (not using any())",
                                dim.field,
                            )
                        else:
                            agg_func_name = dialect.first_value_agg_name()
                            field_term = Function(agg_func_name, field_term).as_(dim.field)
                            all_aliases.add(dim.field)
                            logger.debug(
                                "Wrapped discrete dimension %s in %s() for category dedup",
                                dim.field,
                                agg_func_name,
                            )

                # Apply aliasing logic - virtual columns and casts need aliases for ORDER BY
                if dim.date_mode:
                    if not datetime_applied:
                        field_term = resolver.apply_datetime(
                            field_term, dim.field, dim.date_part, dim.date_mode
                        )
                    # "Full DateTime" (mode but no part) keeps the plain field name so
                    # the alias matches what the client requests; explicit parts get the
                    # "<field>_<part>_<mode>" suffix.
                    alias = (
                        f"{dim.field}_{dim.date_part}_{dim.date_mode}"
                        if dim.date_part
                        else dim.field
                    )
                    field_term = field_term.as_(alias)
                    all_aliases.add(alias)
                elif isinstance(field_term, CastField) or is_virtual_column:
                    # Both CastField and virtual columns need aliasing
                    field_term = field_term.as_(dim.field)
                    all_aliases.add(dim.field)
                    logger.debug("Aliased %s %s back to its original name", 
                                "virtual column" if is_virtual_column else "casted dimension", 
                                dim.field)
                elif query_desc.fetch_filter_values and query_desc.filter_value_result_alias:
                    field_term = field_term.as_(query_desc.filter_value_result_alias)
                    all_aliases.add(query_desc.filter_value_result_alias)
                    logger.debug(
                        "Aliased filter value column %s to preserve requested field name %s",
                        dim.field,
                        query_desc.filter_value_result_alias,
                    )
                elif '.' in dim.field and len(table_map) > 1:
                    # Multi-table query with table-qualified field name needs aliasing
                    # to preserve the full name (e.g., "constructors.name")
                    field_term = field_term.as_(dim.field)
                    all_aliases.add(dim.field)
                    logger.debug("Aliased qualified dimension %s to preserve table prefix", dim.field)

                select_fields.append(field_term)

        if query_desc.measures:
            for measure in query_desc.measures:
                # COUNT(*) counts rows, so there is no column to resolve: "*" is
                # not a field name and must not be run through the field parser.
                if measure.aggregation == "count" and measure.field == "*":
                    agg_term = build_aggregate_term(dialect, COUNT_STAR)
                    select_fields.append(agg_term.as_(measure.alias))
                    all_aliases.add(measure.alias)
                    continue

                field_term = self._parse_field_reference(measure.field)
                field_term = self._apply_cast_if_configured(
                    measure.field, field_term, query_desc.column_casts
                )

                # Arrow would hand a plain Date to the client as a day number.  A
                # calculation keeps the Date: a difference is a number of days.
                returns_clickhouse_date = (
                    measure.aggregation in VALUE_AGGREGATIONS
                    and not measure.date_part
                    and not isinstance(field_term, CastField)
                    and not computes_with_value(measure)
                    and resolver.is_clickhouse_date(measure.field)
                )

                # Datetime handling, after the cast and before aggregating: MIN/MAX
                # of a text-stored datetime column must compare as timestamps, not
                # lexicographically. Mode-only, like every other "does datetime
                # apply" check.
                if measure.date_mode and not returns_clickhouse_date:
                    field_term = resolver.apply_datetime(
                        field_term, measure.field, measure.date_part, measure.date_mode
                    )

                # Ordering column for two-argument aggregations (arg_max/arg_min).
                arg_term = None
                if measure.aggregation_arg:
                    arg_term = self._parse_field_reference(measure.aggregation_arg)
                    arg_term = self._apply_cast_if_configured(
                        measure.aggregation_arg, arg_term, query_desc.column_casts
                    )

                agg_term = build_aggregate_term(
                    dialect,
                    measure.aggregation,
                    field_term,
                    arg_term=arg_term,
                    field_name=measure.field,
                )

                if returns_clickhouse_date:
                    # Around the aggregate, not inside: ClickHouse answers
                    # MIN(d) and MAX(d) of a partition key without reading rows.
                    agg_term = DateTimeService.to_datetime64_utc_clickhouse(agg_term)

                select_fields.append(agg_term.as_(measure.alias))
                all_aliases.add(measure.alias)

        if getattr(query_desc, "label_fields", None):
            existing_dimension_fields = {d.field for d in query_desc.dimensions} if query_desc.dimensions else set()
            existing_measure_fields = {m.field for m in query_desc.measures} if query_desc.measures else set()
            for lbl in query_desc.label_fields:
                if lbl in existing_dimension_fields or lbl in existing_measure_fields:
                    continue
                try:
                    raw_term = self._parse_field_reference(lbl)
                    raw_term = self._apply_cast_if_configured(lbl, raw_term, query_desc.column_casts)
                    select_fields.append(raw_term.as_(lbl))
                    all_aliases.add(lbl)
                except Exception as exc:  # pragma: no cover - defensive logging
                    logger.warning("Failed to include label field '%s' in SELECT: %s", lbl, exc)

        if not select_fields:
            raise QueryGenerationError("Query must have at least one dimension or measure.")

        return SelectClauseResult(
            fields=select_fields,
            aliases=all_aliases,
            groupby_field_info_for_dedup=groupby_field_info_for_dedup,
        )
