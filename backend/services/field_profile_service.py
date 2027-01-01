# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Statistical profile of a single column ("Quick View").

Profiles describe the *raw* column -- active filters are deliberately not
applied, so a profile stays valid while the user edits filters and can be cached
aggressively on the client.

At most two queries run per profile: one scalar pass for the counts and summary
statistics, and one grouped pass for the most frequent values. The top-values
pass fetches one row more than requested, which doubles as an exactness check:
if fewer rows come back than the limit, every distinct value was enumerated and
the distinct count is known exactly regardless of the approximate setting.
"""

from __future__ import annotations

import logging
import time
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from backend.connectors.base import BaseConnector
from backend.dialects import get_dialect
from backend.exceptions import QueryExecutionError
from backend.models.data_source import ConnectionDetails
from backend.models.query import (
    DatetimeBucket,
    DatetimeGap,
    DatetimeProfile,
    FieldProfileRequest,
    FieldProfileResponse,
    HistogramBin,
    NumericProfile,
    StringProfile,
    TopValue,
)
from backend.services.query_components.column_source_resolver import (
    build_column_expression,
    databases_with_column,
    normalize_table_name,
    resolve_column_source,
)
from backend.services.query_components.finite_guard_sql import finite_predicate_sql
from backend.services.query_components.schema_type_provider import SchemaTypeProvider
from backend.services.query_components.union.virtual_column_checker import (
    can_compute_virtual_column,
    get_virtual_column_source_fields,
)
from backend.services.validation_service import ValidationService

logger = logging.getLogger(__name__)

# Aliases for the scalar pass. Kept short and prefixed so they cannot collide
# with a real column name that the engine echoes back instead of the alias.
_ROW_COUNT = '_qv_rows'
_NULL_COUNT = '_qv_nulls'
_DISTINCT_COUNT = '_qv_distinct'
_MIN = '_qv_min'
_MAX = '_qv_max'
_MEAN = '_qv_mean'
_STDDEV = '_qv_stddev'
_Q1 = '_qv_q1'
_MEDIAN = '_qv_median'
_Q3 = '_qv_q3'
_FINITE_COUNT = '_qv_finite'
_MIN_LEN = '_qv_minlen'
_MAX_LEN = '_qv_maxlen'
_EMPTY_COUNT = '_qv_empty'
_TOP_VALUE = '_qv_value'
_TOP_COUNT = '_qv_count'
_BIN = '_qv_bin'
_SPAN_SECONDS = '_qv_span'
# One counter per candidate resolution: the finest unit whose truncation leaves
# every value unchanged is the precision the column actually uses.
_RESOLUTION_UNITS = ('day', 'hour', 'minute', 'second')
_RESOLUTION_ALIASES = {unit: f'_qv_res_{unit}' for unit in _RESOLUTION_UNITS}
# The profiled column is projected under this alias by an inner subquery, so the
# statistics always aggregate a plain identifier. That also sidesteps ClickHouse
# VIEWs built with `SELECT a.*`, where referencing the column directly fails.
_EXPR = '_qv_expr'

# Time bucket granularity by span, coarsening so a sparkline stays readable
# (roughly 24-90 buckets) for anything from a day of logs to decades of sales.
_HOUR = 3600
_DAY = 24 * _HOUR
_BUCKET_THRESHOLDS = (
    (4 * _DAY, 'hour'),
    (120 * _DAY, 'day'),
    (2200 * _DAY, 'month'),
)
_MAX_TIME_BUCKETS = 120
_MAX_REPORTED_GAPS = 5

# Engines render a truncated timestamp as text; accept the shapes they produce.
_BUCKET_PARSE_FORMATS = (
    '%Y-%m-%d %H:%M:%S',
    '%Y-%m-%d %H:%M:%S.%f',
    '%Y-%m-%dT%H:%M:%S',
    '%Y-%m-%d %H:%M',
    '%Y-%m-%d',
)

# Filled buckets must be labelled identically to the ones the engine returned,
# so every label is re-rendered from the parsed value.
_BUCKET_LABEL_FORMATS = {
    'hour': '%Y-%m-%d %H:00:00',
    'day': '%Y-%m-%d',
    'month': '%Y-%m-01',
    'year': '%Y-01-01',
}

# Above this many distinct values a numeric column is binned; at or below it the
# values are listed exactly, since bins would only blur a handful of categories.
_DISCRETE_VALUE_MAX = 12

# Synthetic columns the UNION builder injects as a literal per branch. They do
# not exist in any table, so they are profiled from the branch list instead.
_SOURCE_FIELDS = ('_source_table', '_source_database')
_MAX_SOURCE_VALUES = 25


class FieldProfileService:
    """Builds and runs the Quick View profile queries for one column."""

    def __init__(self, connector: BaseConnector, conn_details: ConnectionDetails):
        self.connector = connector
        self.conn_details = conn_details
        self._type_provider = SchemaTypeProvider(connector)
        connector_dialect = getattr(connector, "sql_dialect", None) if connector else None
        if connector_dialect and isinstance(getattr(connector_dialect, "quote_char", None), str):
            self._dialect = connector_dialect
        else:
            self._dialect = get_dialect(conn_details.type)

    def profile(self, request: FieldProfileRequest) -> FieldProfileResponse:
        ValidationService.require_database_for_clickhouse(
            request.database, self.conn_details, "profiling a field"
        )

        started = time.perf_counter()

        if request.field in _SOURCE_FIELDS:
            return self._profile_source_field(request, started)

        expr_sql, from_sql = self._resolve_expression(request)
        scalar_sql = self._build_scalar_sql(request, expr_sql, from_sql)
        scalar_row = self._fetch_one(scalar_sql)

        row_count = self._as_int(self._get(scalar_row, _ROW_COUNT, 0))
        null_count = self._as_int(self._get(scalar_row, _NULL_COUNT, 1))
        distinct_count = self._as_optional_int(self._get(scalar_row, _DISTINCT_COUNT, 2))

        top_values: List[TopValue] = []
        exhaustive_top = False
        if request.topN > 0 and self._wants_top_values(request, distinct_count):
            top_sql = self._build_top_values_sql(request, expr_sql, from_sql)
            rows = self._fetch_all(top_sql)
            # One extra row was requested; its absence proves the list is complete.
            exhaustive_top = len(rows) <= request.topN
            top_values = [
                TopValue(value=self._get(r, _TOP_VALUE, 0), count=self._as_int(self._get(r, _TOP_COUNT, 1)))
                for r in rows[:request.topN]
            ]

        approximate = request.approximate
        if exhaustive_top:
            # The grouped pass enumerated every distinct non-null value, so the
            # estimate can be replaced by the real count.
            distinct_count = len(top_values)
            approximate = False

        response = FieldProfileResponse(
            field=request.field,
            profile_kind=request.profileKind,
            approximate=approximate,
            row_count=row_count,
            null_count=null_count,
            distinct_count=distinct_count,
            duration_ms=int((time.perf_counter() - started) * 1000),
            query_sql=scalar_sql,
        )

        if request.profileKind == 'numeric':
            response.numeric = self._build_numeric_profile(scalar_row, row_count, null_count)
            self._load_numeric_distribution(request, expr_sql, from_sql, response)
        elif request.profileKind == 'datetime':
            response.datetime = self._load_datetime_profile(
                request, scalar_row, expr_sql, from_sql, row_count - null_count
            )
            response.string = StringProfile(top_values=top_values)
        else:
            response.string = StringProfile(
                min_length=self._as_optional_int(self._get(scalar_row, _MIN_LEN, 3)),
                max_length=self._as_optional_int(self._get(scalar_row, _MAX_LEN, 4)),
                empty_count=self._as_int(self._get(scalar_row, _EMPTY_COUNT, 5)),
                top_values=top_values,
            )

        return response

    # --- Query construction --- #

    @staticmethod
    def _wants_top_values(request: FieldProfileRequest, distinct_count: Optional[int]) -> bool:
        """Whether the grouped top-values pass is worth a round trip.

        Listing the most frequent timestamps of a real time column is noise --
        every value is unique. It only pays off for a coarse date column (a daily
        snapshot), which the distinct count identifies.
        """
        if request.profileKind == 'numeric':
            return False
        if request.profileKind != 'datetime':
            return True
        return distinct_count is not None and 0 < distinct_count <= _DISCRETE_VALUE_MAX

    def _profile_source_field(
        self, request: FieldProfileRequest, started: float
    ) -> FieldProfileResponse:
        """Profile `_source_table` / `_source_database` from the UNION branches.

        These are literals the union builder injects per branch, so selecting
        them from a table fails with an unknown-identifier error. Counting rows
        per branch reproduces exactly what a query over them would return.
        """
        sources = self._resolve_source_branches(request)
        use_table_name = request.field == '_source_table'
        labelled = [
            ((table if use_table_name else database) or '', database, table)
            for database, table in sources
        ]
        by_label = self._count_rows_per_label(labelled)

        ordered = sorted(by_label.items(), key=lambda kv: (-kv[1], kv[0]))
        total = sum(by_label.values())
        lengths = [len(label) for label in by_label]

        return FieldProfileResponse(
            field=request.field,
            profile_kind='string',
            # Every branch was enumerated, so nothing here is an estimate.
            approximate=False,
            row_count=total,
            null_count=0,
            distinct_count=len(by_label),
            string=StringProfile(
                min_length=min(lengths) if lengths else None,
                max_length=max(lengths) if lengths else None,
                empty_count=by_label.get('', 0),
                top_values=[
                    TopValue(value=label, count=count)
                    for label, count in ordered[:_MAX_SOURCE_VALUES]
                ],
            ),
            duration_ms=int((time.perf_counter() - started) * 1000),
        )

    def _resolve_source_branches(
        self, request: FieldProfileRequest
    ) -> List[Tuple[Optional[str], str]]:
        """(database, table) for every branch contributing rows, in query order."""
        virtual_table = request.virtualTable
        branches: List[Tuple[Optional[str], str]] = []

        if virtual_table and virtual_table.mode == 'union':
            primary = normalize_table_name(virtual_table.primary_table) or request.table
            branches.append((request.database, primary))
            for union_table in virtual_table.union_tables:
                name = normalize_table_name(union_table.table_name)
                if name:
                    branches.append((union_table.database or request.database, name))
        else:
            branches.append((request.database, request.table))

        seen = set()
        unique: List[Tuple[Optional[str], str]] = []
        for branch in branches:
            if branch not in seen:
                seen.add(branch)
                unique.append(branch)
        return unique

    def _count_rows_per_label(
        self, labelled: List[Tuple[str, Optional[str], str]]
    ) -> Dict[str, int]:
        """Row counts summed per label, in one round trip.

        Each branch selects its own label alongside its count, so the result does
        not depend on UNION ALL preserving branch order.
        """
        count_sql = self._dialect.count_star_sql()
        selects = [
            f"SELECT {self._alias(self._dialect.string_literal(label), _TOP_VALUE)}, "
            f"{self._alias(count_sql, _TOP_COUNT)} "
            f"FROM {self._dialect.table_ref(table, database)}"
            for label, database, table in labelled
        ]

        totals: Dict[str, int] = {}
        for row in self._fetch_all(' UNION ALL '.join(selects)):
            label = str(self._get(row, _TOP_VALUE, 0) or '')
            totals[label] = totals.get(label, 0) + self._as_int(self._get(row, _TOP_COUNT, 1))
        return totals

    def _resolve_expression(self, request: FieldProfileRequest) -> Tuple[str, str]:
        """Return (aggregated column alias, FROM clause projecting it).

        In UNION mode the column is read from every branch that has it, so the
        profile covers the combined rows rather than the primary table alone.
        """
        branches = self._union_branches_with_field(request)
        if branches:
            projections = [
                self._branch_projection(request, database, table)
                for database, table in branches
            ]
        else:
            projections = self._source_table_projections(request)
        from_sql = f"FROM ({' UNION ALL '.join(projections)}) AS _qv_sub"
        return self._quote(_EXPR), from_sql

    def _source_table_projections(self, request: FieldProfileRequest) -> List[str]:
        """The column read from its own table.

        One projection, or one per database of a UNION whose tables repeat the JOINs.
        """
        resolved = resolve_column_source(
            field=request.field,
            table=request.table,
            database=request.database,
            dialect=self._dialect,
            db_type=self.conn_details.type,
            type_provider=self._type_provider,
            virtual_columns=request.virtualColumns,
            virtual_table=request.virtualTable,
            source_table=request.sourceTable,
            log_context="Field profile",
        )
        return [
            self._projection_sql(resolved, request, database)
            for database in databases_with_column(
                resolved, request.virtualTable, request.database, self._type_provider
            )
        ]

    def _branch_projection(
        self, request: FieldProfileRequest, database: Optional[str], table: str
    ) -> str:
        # Each branch is resolved as a plain table: the union definition would
        # steer a dotted field to the one table named by its prefix.
        resolved = resolve_column_source(
            field=request.field,
            table=table,
            database=database,
            dialect=self._dialect,
            db_type=self.conn_details.type,
            type_provider=self._type_provider,
            virtual_columns=request.virtualColumns,
            log_context="Field profile",
        )
        return self._projection_sql(resolved, request, database)

    def _projection_sql(
        self, resolved: Any, request: FieldProfileRequest, database: Optional[str]
    ) -> str:
        term = build_column_expression(
            resolved,
            dialect=self._dialect,
            database=database,
            type_provider=self._type_provider,
            datetime_part=request.dateTimePart,
            datetime_mode=request.dateTimeMode,
        )
        column_sql = term.get_sql(quote_char=self._dialect.quote_char)
        table_ref = self._dialect.table_ref(resolved.resolved_table_name, database)
        return f"SELECT {self._alias(column_sql, _EXPR)} FROM {table_ref}"

    def _union_branches_with_field(
        self, request: FieldProfileRequest
    ) -> List[Tuple[Optional[str], str]]:
        """UNION branches that can supply the field; empty outside UNION mode.

        A branch lacking the column is left out rather than counted as NULLs,
        matching how UNION filters only scope the tables that have the field.
        """
        virtual_table = request.virtualTable
        if not (virtual_table and virtual_table.mode == 'union' and virtual_table.union_tables):
            return []
        # With JOINs a field is named `table.column` and has a table of its own.
        if virtual_table.joined_tables:
            return []

        # Unknown schema: assume the column exists, as the union builder does.
        branch_columns = [
            (database, table, set(self._type_provider.get_types(database, table) or ()))
            for database, table in self._resolve_source_branches(request)
        ]
        vc_sources = get_virtual_column_source_fields(
            request.virtualColumns, logger, set().union(*(columns for _, _, columns in branch_columns))
        )
        branches = []
        for database, table, columns in branch_columns:
            if request.field in vc_sources:
                present = can_compute_virtual_column(request.field, vc_sources, columns)
            else:
                present = not columns or request.field in columns
            if present:
                branches.append((database, table))
        return branches

    def _build_scalar_sql(
        self, request: FieldProfileRequest, expr_sql: str, from_sql: str
    ) -> str:
        d = self._dialect
        parts = [
            self._alias(d.count_star_sql(), _ROW_COUNT),
            self._alias(d.count_if_sql(f"{expr_sql} IS NULL"), _NULL_COUNT),
            self._alias(d.distinct_count_sql(expr_sql, approximate=request.approximate), _DISTINCT_COUNT),
        ]

        if request.profileKind == 'numeric':
            parts.extend([
                self._alias(d.aggregate_sql('min', expr_sql, finite_guard=True), _MIN),
                self._alias(d.aggregate_sql('max', expr_sql, finite_guard=True), _MAX),
                self._alias(d.aggregate_sql('avg', expr_sql, finite_guard=True), _MEAN),
                self._alias(d.aggregate_sql('stddev', expr_sql, finite_guard=True), _STDDEV),
                self._alias(d.quantile_sql(expr_sql, 0.25, finite_guard=True), _Q1),
                self._alias(d.quantile_sql(expr_sql, 0.5, finite_guard=True), _MEDIAN),
                self._alias(d.quantile_sql(expr_sql, 0.75, finite_guard=True), _Q3),
                self._alias(d.aggregate_sql('count', expr_sql, finite_guard=True), _FINITE_COUNT),
            ])
        elif request.profileKind == 'datetime':
            # Rendered as text so the wire format is unambiguous regardless of
            # how the engine types Date vs DateTime.
            parts.extend([
                self._alias(d.to_string_expr(d.aggregate_sql('min', expr_sql)), _MIN),
                self._alias(d.to_string_expr(d.aggregate_sql('max', expr_sql)), _MAX),
                self._alias(
                    f"{d.to_epoch_expr(d.aggregate_sql('max', expr_sql))} - "
                    f"{d.to_epoch_expr(d.aggregate_sql('min', expr_sql))}",
                    _SPAN_SECONDS,
                ),
            ])
            parts.extend(
                self._alias(
                    d.count_if_sql(f"{d.date_trunc_sql(unit, expr_sql)} = {expr_sql}"),
                    _RESOLUTION_ALIASES[unit],
                )
                for unit in _RESOLUTION_UNITS
            )
        else:
            length_sql = d.string_length_sql(d.to_string_expr(expr_sql))
            parts.extend([
                self._alias(d.aggregate_sql('min', length_sql), _MIN_LEN),
                self._alias(d.aggregate_sql('max', length_sql), _MAX_LEN),
                self._alias(d.count_if_sql(f"{d.to_string_expr(expr_sql)} = ''"), _EMPTY_COUNT),
            ])

        return f"SELECT {', '.join(parts)} {from_sql}"

    def _build_top_values_sql(
        self, request: FieldProfileRequest, expr_sql: str, from_sql: str
    ) -> str:
        d = self._dialect
        value_sql = expr_sql if request.profileKind != 'datetime' else d.to_string_expr(expr_sql)
        return (
            f"SELECT {self._alias(value_sql, _TOP_VALUE)}, "
            f"{self._alias(d.count_star_sql(), _TOP_COUNT)} "
            f"{from_sql} WHERE {expr_sql} IS NOT NULL "
            f"GROUP BY {value_sql} "
            f"ORDER BY {self._quote(_TOP_COUNT)} DESC, {self._quote(_TOP_VALUE)} ASC "
            f"LIMIT {request.topN + 1}"
        )

    def _build_numeric_profile(
        self, row: Any, row_count: int, null_count: int
    ) -> NumericProfile:
        finite_count = self._as_int(self._get(row, _FINITE_COUNT, 10))
        return NumericProfile(
            min=self._as_optional_float(self._get(row, _MIN, 3)),
            max=self._as_optional_float(self._get(row, _MAX, 4)),
            mean=self._as_optional_float(self._get(row, _MEAN, 5)),
            stddev=self._as_optional_float(self._get(row, _STDDEV, 6)),
            q1=self._as_optional_float(self._get(row, _Q1, 7)),
            median=self._as_optional_float(self._get(row, _MEDIAN, 8)),
            q3=self._as_optional_float(self._get(row, _Q3, 9)),
            non_finite_count=max(0, row_count - null_count - finite_count),
        )

    def _load_numeric_distribution(
        self,
        request: FieldProfileRequest,
        expr_sql: str,
        from_sql: str,
        response: FieldProfileResponse,
    ) -> None:
        """Fill in either the exact value list or a binned histogram.

        Binning a column that holds only a handful of values (a rating, a status
        code, a year) hides the very thing worth seeing, so those are listed
        value by value instead.
        """
        numeric = response.numeric
        if numeric is None or request.histogramBins <= 0:
            return
        low, high = numeric.min, numeric.max
        if low is None or high is None:
            return

        distinct = response.distinct_count
        if distinct is not None and 0 < distinct <= _DISCRETE_VALUE_MAX:
            values = self._load_numeric_value_counts(expr_sql, from_sql)
            if values is not None:
                numeric.value_counts = values
                # Only a trustworthy distinct count when nothing was dropped from
                # the grouped pass: NaN rows count towards uniq() but not here.
                if numeric.non_finite_count == 0:
                    response.distinct_count = len(values)
                    response.approximate = False
                return
            # The estimate was low; fall through and bin after all.

        if high > low:
            numeric.histogram = self._load_histogram(request, expr_sql, from_sql, low, high)

    def _load_numeric_value_counts(
        self, expr_sql: str, from_sql: str
    ) -> Optional[List[TopValue]]:
        """Every distinct value in ascending order, or None if there are too many."""
        sql = (
            f"SELECT {self._alias(expr_sql, _TOP_VALUE)}, "
            f"{self._alias(self._dialect.count_star_sql(), _TOP_COUNT)} "
            f"{from_sql} "
            f"WHERE {expr_sql} IS NOT NULL AND {finite_predicate_sql(expr_sql)} "
            f"GROUP BY {expr_sql} ORDER BY {expr_sql} "
            f"LIMIT {_DISCRETE_VALUE_MAX + 1}"
        )
        rows = self._fetch_all(sql)
        if len(rows) > _DISCRETE_VALUE_MAX:
            return None
        return [
            TopValue(
                value=self._as_json_number(self._get(row, _TOP_VALUE, 0)),
                count=self._as_int(self._get(row, _TOP_COUNT, 1)),
            )
            for row in rows
        ]

    def _load_histogram(
        self,
        request: FieldProfileRequest,
        expr_sql: str,
        from_sql: str,
        low: float,
        high: float,
    ) -> List[HistogramBin]:
        """Equal-width bin counts over the finite values, min..max."""
        bins = request.histogramBins
        width = (high - low) / bins
        bin_expr = (
            f"least(floor(({expr_sql} - {low}) / {width}), {bins - 1})"
        )
        sql = (
            f"SELECT {self._alias(bin_expr, _BIN)}, "
            f"{self._alias(self._dialect.count_star_sql(), _TOP_COUNT)} "
            f"{from_sql} "
            f"WHERE {expr_sql} IS NOT NULL AND {finite_predicate_sql(expr_sql)} "
            f"GROUP BY {bin_expr} ORDER BY {self._quote(_BIN)}"
        )

        counts: Dict[int, int] = {}
        for row in self._fetch_all(sql):
            index = self._as_optional_int(self._get(row, _BIN, 0))
            if index is not None and 0 <= index < bins:
                counts[index] = self._as_int(self._get(row, _TOP_COUNT, 1))

        return [
            HistogramBin(
                lower=low + i * width,
                upper=low + (i + 1) * width,
                count=counts.get(i, 0),
            )
            for i in range(bins)
        ]

    def _load_datetime_profile(
        self,
        request: FieldProfileRequest,
        scalar_row: Any,
        expr_sql: str,
        from_sql: str,
        non_null_count: int,
    ) -> DatetimeProfile:
        span_seconds = self._as_optional_float(self._get(scalar_row, _SPAN_SECONDS, 5))
        profile = DatetimeProfile(
            min=self._as_optional_str(self._get(scalar_row, _MIN, 3)),
            max=self._as_optional_str(self._get(scalar_row, _MAX, 4)),
            span_seconds=span_seconds,
            resolution=self._detect_resolution(scalar_row, non_null_count),
        )
        if request.histogramBins <= 0 or span_seconds is None:
            return profile

        profile.bucket = self._choose_bucket(span_seconds)
        bucket_expr = self._dialect.date_trunc_sql(profile.bucket, expr_sql)
        sql = (
            f"SELECT {self._alias(self._dialect.to_string_expr(bucket_expr), _TOP_VALUE)}, "
            f"{self._alias(self._dialect.count_star_sql(), _TOP_COUNT)} "
            f"{from_sql} "
            f"WHERE {expr_sql} IS NOT NULL "
            f"GROUP BY {bucket_expr} ORDER BY {bucket_expr} "
            f"LIMIT {_MAX_TIME_BUCKETS + 1}"
        )
        rows = self._fetch_all(sql)
        self._fill_bucket_series(profile, rows)
        return profile

    def _fill_bucket_series(self, profile: DatetimeProfile, rows: List[Any]) -> None:
        """Expand the populated buckets into a continuous series and find gaps.

        The engine only returns buckets that have rows, so a gap would otherwise
        arrive as a missing entry and render as a narrower chart instead of a
        hole. Emitting zeros makes the gap the visible thing it should be.
        """
        unit = profile.bucket
        raw = []
        for row in rows:
            start = self._parse_bucket(self._get(row, _TOP_VALUE, 0))
            if start is not None:
                raw.append((start, self._as_int(self._get(row, _TOP_COUNT, 1))))
        if not raw or unit is None:
            return

        truncated = len(raw) > _MAX_TIME_BUCKETS
        raw = raw[:_MAX_TIME_BUCKETS]

        counts = {start: count for start, count in raw}
        series: List[datetime] = []
        cursor, last = raw[0][0], raw[-1][0]
        while cursor <= last:
            if len(series) >= _MAX_TIME_BUCKETS:
                truncated = True
                break
            series.append(cursor)
            cursor = self._next_bucket(cursor, unit)

        if truncated:
            # A partial series cannot describe coverage over the whole range, so
            # report the populated buckets only and leave the derived stats unset.
            profile.truncated = True
            profile.buckets = [
                DatetimeBucket(start=self._format_bucket(start, unit), count=count)
                for start, count in raw
            ]
            return

        profile.buckets = [
            DatetimeBucket(start=self._format_bucket(start, unit), count=counts.get(start, 0))
            for start in series
        ]
        profile.expected_buckets = len(series)
        profile.populated_buckets = len(counts)
        profile.gaps = self._find_gaps(series, counts, unit)

    def _find_gaps(
        self, series: List[datetime], counts: Dict[datetime, int], unit: str
    ) -> List[DatetimeGap]:
        gaps: List[DatetimeGap] = []
        run_start: Optional[datetime] = None
        run_length = 0
        for start in series:
            if start in counts:
                if run_start is not None:
                    gaps.append(DatetimeGap(
                        start=self._format_bucket(run_start, unit), length=run_length
                    ))
                    run_start, run_length = None, 0
            else:
                if run_start is None:
                    run_start = start
                run_length += 1
        # A trailing run cannot happen: the series ends on a populated bucket.
        gaps.sort(key=lambda gap: -gap.length)
        return gaps[:_MAX_REPORTED_GAPS]

    def _detect_resolution(self, scalar_row: Any, non_null_count: int) -> Optional[str]:
        """Finest unit that every value already sits on, or None if sub-second."""
        if non_null_count <= 0:
            return None
        for offset, unit in enumerate(_RESOLUTION_UNITS):
            matching = self._as_int(self._get(scalar_row, _RESOLUTION_ALIASES[unit], 6 + offset))
            if matching >= non_null_count:
                return unit
        return None

    @staticmethod
    def _parse_bucket(value: Any) -> Optional[datetime]:
        text = str(value).strip() if value is not None else ''
        for fmt in _BUCKET_PARSE_FORMATS:
            try:
                return datetime.strptime(text, fmt)
            except ValueError:
                continue
        logger.debug("Could not parse time bucket %r", value)
        return None

    @staticmethod
    def _next_bucket(start: datetime, unit: str) -> datetime:
        if unit == 'hour':
            return start + timedelta(hours=1)
        if unit == 'day':
            return start + timedelta(days=1)
        if unit == 'month':
            return datetime(start.year + start.month // 12, start.month % 12 + 1, 1)
        return datetime(start.year + 1, 1, 1)

    @staticmethod
    def _format_bucket(start: datetime, unit: str) -> str:
        return start.strftime(_BUCKET_LABEL_FORMATS[unit])

    @staticmethod
    def _choose_bucket(span_seconds: float) -> str:
        for threshold, unit in _BUCKET_THRESHOLDS:
            if span_seconds <= threshold:
                return unit
        return 'year'

    def _alias(self, expr_sql: str, alias: str) -> str:
        return f"{expr_sql} AS {self._quote(alias)}"

    def _quote(self, identifier: str) -> str:
        return self._dialect.quote_identifier(identifier)

    # --- Execution and row access --- #

    def _fetch_all(self, sql: str) -> List[Any]:
        logger.info("Executing field profile query: %s", sql)
        try:
            _columns, rows = self.connector.fetch_data(sql)
            return list(rows or [])
        except QueryExecutionError:
            logger.exception("Field profile query failed: %s", sql)
            raise
        except Exception as e:
            logger.exception("Field profile query failed: %s", sql)
            raise QueryExecutionError(f"Failed to profile field: {e}")

    def _fetch_one(self, sql: str) -> Any:
        rows = self._fetch_all(sql)
        return rows[0] if rows else {}

    @staticmethod
    def _get(row: Any, alias: str, position: int) -> Any:
        """Read one value by alias, falling back to position.

        ClickHouse sometimes echoes the aggregate expression as the column name
        instead of the alias, so positional access is the reliable fallback.
        """
        if isinstance(row, dict):
            if alias in row:
                return row[alias]
            values = list(row.values())
            return values[position] if position < len(values) else None
        if isinstance(row, (list, tuple)):
            return row[position] if position < len(row) else None
        return None

    @staticmethod
    def _as_int(value: Any) -> int:
        try:
            return int(value) if value is not None else 0
        except (TypeError, ValueError):
            return 0

    @staticmethod
    def _as_optional_int(value: Any) -> Optional[int]:
        try:
            return int(value) if value is not None else None
        except (TypeError, ValueError):
            return None

    @staticmethod
    def _as_optional_float(value: Any) -> Optional[float]:
        if value is None:
            return None
        try:
            result = float(value)
        except (TypeError, ValueError):
            return None
        # NaN/Inf are not valid JSON; the guards should exclude them already.
        return result if result == result and abs(result) != float('inf') else None

    @staticmethod
    def _as_optional_str(value: Any) -> Optional[str]:
        return None if value is None else str(value)

    @staticmethod
    def _as_json_number(value: Any) -> Any:
        """Widen DECIMAL to float so it serialises as a JSON number, not a string.

        int is left alone: converting it would lose precision above 2^53.
        """
        if isinstance(value, Decimal):
            return float(value)
        return value
