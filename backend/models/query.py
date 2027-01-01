# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Pydantic models related to query descriptions and results."""
from pydantic import BaseModel, ConfigDict, Field, field_validator
from typing import List, Dict, Any, Optional, Literal, TYPE_CHECKING

# Always import for type annotation
from backend.models.data_source import (
    VirtualTableDefinition,
    VirtualColumnDefinition,
    validate_sql_type_name,
)

class WindowCalc(BaseModel):
    """Post-aggregation table calculation applied to a measure via window functions.

    ``order_by_field`` and ``partition_by`` reference the OUTPUT aliases of the
    query's dimensions (e.g. ``ts_day_timeline``), not raw column names, because
    the calculation runs in an outer SELECT wrapped around the aggregated query.
    ``order_by_field`` is required by every function except 'rank', which orders
    by the measure itself, and 'percent_of_total', which has no order.
    """
    function: Literal['difference', 'percent_difference', 'running_sum', 'first_only', 'rank', 'percent_of_total']
    order_by_field: Optional[str] = None
    partition_by: List[str] = []


class Measure(BaseModel):
    field: str
    aggregation: Literal[
        'sum', 'avg', 'count', 'count_distinct', 'min', 'max', 'median',
        'arg_max', 'arg_min',
    ]
    alias: str
    # Ordering column for arg_max/arg_min ("value of `field` at the row where
    # `aggregation_arg` is maximal/minimal"). Required for those aggregations.
    aggregation_arg: Optional[str] = None
    # Optional table calculation (e.g. per-bucket difference) computed over the
    # aggregated result in an outer window-function SELECT.
    window_calc: Optional[WindowCalc] = None
    # Datetime handling for the aggregated column. Needed so MIN/MAX of a
    # text-stored datetime column compare as timestamps rather than
    # lexicographically -- otherwise a filter's initial bounds are wrong.
    date_part: Optional[Literal['year', 'month', 'week', 'day', 'weekday', 'hour', 'minute', 'second', 'millisecond', 'microsecond', 'nanosecond']] = None
    date_mode: Optional[Literal['distinct', 'timeline']] = None

class Dimension(BaseModel):
    field: str
    flavour: Literal['discrete', 'continuous']
    axis: Optional[Literal['x', 'y']] = None  # Optional: which axis the dimension is on
    date_part: Optional[Literal['year', 'month', 'week', 'day', 'weekday', 'hour', 'minute', 'second', 'millisecond', 'microsecond', 'nanosecond']] = None
    date_mode: Optional[Literal['distinct', 'timeline']] = None

class Filter(BaseModel):
    field: str
    # Define allowed operators - expand later as needed
    operator: Literal['=', '!=', '>', '<', '>=', '<=', 'in', 'not in', 'like', 'ilike', 'not like', 'not ilike', 'is null', 'is not null']
    value: Any # Value type depends on operator (e.g., list for 'in')
    date_part: Optional[Literal['year', 'month', 'week', 'day', 'weekday', 'hour', 'minute', 'second', 'millisecond', 'microsecond', 'nanosecond']] = None
    date_mode: Optional[Literal['distinct', 'timeline']] = None
    # 'row' → WHERE clause (default); 'group' → HAVING clause (filters on aggregated values)
    scope: Literal['row', 'group'] = 'row'
    # Also let rows through where the field is NULL. Only applies to comparison
    # operators; 'in'/'not in' express NULL through their value list.
    include_nulls: bool = False
    # UNION only: table names this filter applies to; other branches skip it even
    # when they carry the column. None/empty applies it to every table that has it.
    tables: Optional[List[str]] = None

class OrderBy(BaseModel):
    field: str # Can be a dimension field or a measure alias
    direction: Literal['asc', 'desc'] = 'asc'

class FieldOptimizationHint(BaseModel):
    """
    Field-level optimization hint.
    Specifies optimization settings for a specific field based on its characteristics.
    """
    
    field: str  # Field name (column name)
    enable_rounding: bool = False  # Apply rounding to this field
    rounding_threshold: Optional[int] = Field(None, ge=0)  # Custom threshold for this field
    enable_sampling: bool = False  # Apply sampling for this field (future)
    sampling_rate: Optional[float] = Field(None, ge=0.0, le=1.0)  # Sampling rate
    reason: str  # Why this optimization (e.g., "continuous_dimension")

class OptimizationHints(BaseModel):
    """
    Optimization hints provided by frontend to guide query optimization.
    
    These hints reflect the frontend's knowledge about:
    - Field characteristics (continuous/discrete, cardinality, data type)
    - User preferences for speed vs precision
    - Dataset size expectations
    - Context (preview vs final result)
    """
    
    # NEW: Field-level hints (each field gets its own optimization config)
    field_hints: Optional[List[FieldOptimizationHint]] = None
    
    # Global optimizations (apply to entire query)
    enable_global_distinct: Optional[bool] = None  # Apply DISTINCT to remove duplicate rows
    
    # DEPRECATED but kept for backward compatibility
    enable_distinct: Optional[bool] = None  # Use enable_global_distinct instead
    enable_rounding: Optional[bool] = None  # Use field_hints instead
    enable_sampling: Optional[bool] = None  # Use field_hints instead
    enable_binning: Optional[bool] = None  # Use field_hints instead
    
    # Thresholds and limits (deprecated in favor of field-level settings)
    rounding_threshold: Optional[int] = Field(None, ge=0)
    max_result_size: Optional[int] = Field(None, ge=0)
    sampling_rate: Optional[float] = Field(None, ge=0.0, le=1.0)
    
    # Precision requirements
    required_precision: Optional[Dict[str, int]] = None
    
    # Performance vs accuracy preference
    optimization_level: Optional[Literal['none', 'light', 'balanced', 'aggressive']] = None
    
    # Context information (for logging/debugging)
    purpose: Optional[str] = None
    chart_context: Optional[Dict[str, Any]] = None

class OptimizationOverride(BaseModel):
    """
    Backend-determined override that supersedes frontend hints.
    
    Used when backend detects conditions that make frontend hints
    inappropriate or unnecessary (e.g., very small tables).
    """
    
    skip_all_optimizations: bool = False
    reason: Optional[str] = None  # e.g., "table_too_small", "already_aggregated"
    table_stats: Optional[Dict[str, Any]] = None  # e.g., {"row_count": 1234, "column_count": 5}

class ResultDimensions(BaseModel):
    """Information about result dimensions for UI display."""
    
    rows: int
    columns: int
    size_display: str  # e.g., "1,234 × 5"

class ResultBudget(BaseModel):
    """
    Frontend-provided safety budget for large result sets.
    
    Used primarily to avoid rendering failures (e.g. scatter with too many points).
    Backend treats this as best-effort and may fall back depending on DB support.
    
    Strategies:
    - 'none': No sampling applied
    - 'random': Random sampling with ORDER BY rand() LIMIT n
    - 'stratified': Proportional sampling across categories (stratify_field)
    - 'preserve_extremes': Random sampling that guarantees min/max rows are included
                          for stable axis scales in scatter plots
    """
    max_rows: int = Field(..., ge=1)
    strategy: Literal['none', 'random', 'stratified', 'preserve_extremes'] = 'none'
    stratify_field: Optional[str] = None
    min_per_stratum: Optional[int] = Field(None, ge=0)
    # Fields to preserve extremes for (used with preserve_extremes and stratified).
    # If not specified, preserve_extremes auto-detects continuous dimensions, and
    # stratified keeps no extremes.
    preserve_fields: Optional[List[str]] = None

class CdfField(BaseModel):
    """A column for which cume_dist() should be computed."""
    field: str       # source column name
    alias: str       # output alias for the CDF value (e.g., "revenue__cdf")


class BoxPlotField(BaseModel):
    """A continuous field for which box-plot summary statistics should be computed."""
    field: str
    alias: str
    date_part: Optional[Literal['year', 'month', 'week', 'day', 'weekday', 'hour', 'minute', 'second', 'millisecond', 'microsecond', 'nanosecond']] = None
    date_mode: Optional[Literal['distinct', 'timeline']] = None


class QueryDescription(BaseModel):
    target_table: str
    target_database: Optional[str] = None # Required for database sources like ClickHouse

    dimensions: List[Dimension] = []
    measures: List[Measure] = []
    filters: List[Filter] = []
    orderBy: List[OrderBy] = []
    limit: Optional[int] = None
    offset: Optional[int] = None

    # CDF (cumulative distribution function) query mode.
    # When set to 'cdf', the backend uses quantile-breakpoint queries instead
    # of GROUP BY aggregation.  cdf_fields lists the columns to compute CDF for;
    # cdf_partition_fields lists discrete columns for GROUP BY (color + faceting).
    # Box-plot mode uses grouped summary statistics instead of raw rows.
    query_mode: Optional[Literal['standard', 'cdf', 'box_plot']] = None
    cdf_fields: Optional[List[CdfField]] = None
    cdf_partition_fields: Optional[List[str]] = None
    box_plot_fields: Optional[List[BoxPlotField]] = None
    box_plot_color_field: Optional[str] = None
    
    # NEW: Optimization hints from frontend
    optimization_hints: Optional[OptimizationHints] = None
    
    # Column-level casting for handling quoted numbers and special formats
    # Maps column_name to {cast_type, replacement_pattern}
    # Example: {'Revenue': {'cast_type': 'DOUBLE', 'replacement_pattern': ','}}
    column_casts: Optional[Dict[str, Dict[str, str]]] = None
    
    # For distinct value queries: apply LIKE pattern filter and random sampling
    distinct_value_regex: Optional[str] = None  # SQL LIKE pattern to filter distinct values
    use_random_sample: Optional[bool] = None  # Whether to use ORDER BY RANDOM() for sampling
    
    # NEW: Explicit flag for filter value queries
    # When True, indicates this query is fetching distinct values for a filter dropdown
    # In UNION mode, this triggers special handling to deduplicate across tables
    fetch_filter_values: Optional[bool] = None

    # When fetching filter values from a JOINed source table directly, the SELECT may
    # use an unqualified column name while the frontend expects the original qualified
    # field name (e.g. "races.status") in the result rows.
    filter_value_result_alias: Optional[str] = None
    
    # NEW: Fields needed for point/segment labels in visualization.
    # Frontend treats order as irrelevant; backend simply ensures these columns are selected.
    label_fields: Optional[List[str]] = None
    
    # NEW: Multi-table support - virtual table definition for joined queries
    virtual_table: Optional[VirtualTableDefinition] = None
    
    # NEW: Virtual columns - calculated columns defined by SQL expressions
    virtual_columns: Optional[List[VirtualColumnDefinition]] = None

    # NEW: Result budget / reduction hints for oversize results (best-effort)
    result_budget: Optional[ResultBudget] = None

    # NEW: Force raw row output (no DISTINCT / no GROUP BY) for the table view.
    # Backend will also use this to disable optimizations/sampling to preserve fidelity.
    force_raw_rows: Optional[bool] = None

    # Skip the automatic `IS NOT NULL` guard on continuous dimensions. The table
    # view lists rows as they are: a NULL in one column (e.g. an all-NULL
    # measure) must not hide the row.
    keep_null_rows: Optional[bool] = None

    @field_validator('column_casts')
    @classmethod
    def validate_cast_types(
        cls, v: Optional[Dict[str, Dict[str, str]]]
    ) -> Optional[Dict[str, Dict[str, str]]]:
        for cast_config in (v or {}).values():
            cast_type = cast_config.get('cast_type')
            if cast_type:
                validate_sql_type_name(cast_type)
        return v

class QueryResult(BaseModel):
    columns: List[Dict[str, str]] # e.g., [{"name": "col1", "type": "string"}, ...]
    rows: List[Dict[str, Any]] # e.g., [{"col1": "valA", "col2": 123}, ...]
    row_count: int
    query_sql: Optional[str] = None
    error: Optional[str] = None # Include error message if query failed
    
    # Optimization metadata
    optimizations_applied: Optional[List[Dict[str, Any]]] = None
    original_estimate: Optional[int] = None
    reduction_factor: Optional[float] = None 
    
    # NEW: Optimization hints and overrides
    optimization_hints_used: Optional[OptimizationHints] = None  # What hints were actually used
    optimization_override: Optional[OptimizationOverride] = None  # Backend override info
    
    # NEW: Result dimensions for UI display
    result_dimensions: Optional[ResultDimensions] = None


# --- Typed request/response models for query endpoints --- #

class FilterConfigEntry(BaseModel):
    """
    A single frontend filter-config entry (camelCase wire format).

    This types the format consumed by FilterConversionService.convert_filters.
    `type` is a plain string (not a Literal) so unknown filter types are
    tolerated and ignored during conversion, matching previous behavior.
    """
    model_config = ConfigDict(extra='allow')

    columnName: Optional[str] = None
    type: Optional[str] = None  # 'discrete' | 'continuous' | 'range' | 'measure' | 'datetime'
    selectedValues: Optional[List[Any]] = None
    excludedValues: Optional[List[Any]] = None
    totalAvailableCount: Optional[int] = None
    minValue: Optional[Any] = None
    maxValue: Optional[Any] = None
    min: Optional[Any] = None  # legacy aliases for minValue/maxValue
    max: Optional[Any] = None
    includeNulls: Optional[bool] = None  # continuous: also keep NULL rows
    unionTables: Optional[List[str]] = None  # continuous: UNION tables the filter applies to
    startDate: Optional[Any] = None
    endDate: Optional[Any] = None
    dateTimePart: Optional[str] = None
    dateTimeMode: Optional[str] = None


class RowCountRequest(BaseModel):
    """Request body for POST /row-count."""
    table: str
    database: Optional[str] = None
    filters: Dict[str, FilterConfigEntry] = Field(default_factory=dict)
    virtualColumns: Optional[List[VirtualColumnDefinition]] = None
    virtualTable: Optional[VirtualTableDefinition] = None


class DistinctCountRequest(BaseModel):
    """Request body for POST /distinct-count."""
    field: str
    table: str
    database: Optional[str] = None
    regexPattern: Optional[str] = None  # SQL LIKE pattern
    dateTimePart: Optional[str] = None
    dateTimeMode: Optional[str] = None
    unionTables: Optional[str] = None  # comma-separated union table names
    sourceTable: Optional[str] = None  # explicit source table (multi-table JOIN support)
    virtualColumns: Optional[List[VirtualColumnDefinition]] = None
    virtualTable: Optional[VirtualTableDefinition] = None
    # Sibling filters for cascading discrete picker lists (Relevant mode; excludes self).
    # Same wire shape as QueryDescription.filters so the count and the value list are
    # always constrained identically.
    filters: List[Filter] = Field(default_factory=list)


class VirtualColumnCheckRequest(BaseModel):
    """Request body for POST /virtual-column-check."""
    virtualColumn: VirtualColumnDefinition
    table: str
    database: Optional[str] = None
    virtualTable: Optional[VirtualTableDefinition] = None


class VirtualColumnCheckResponse(BaseModel):
    """The database type a virtual column has, or why it cannot be used."""
    type: Optional[str] = None
    error: Optional[str] = None


class CountResponse(BaseModel):
    """Response body for count endpoints."""
    count: int


ProfileKind = Literal['numeric', 'string', 'datetime', 'boolean']


class FieldProfileRequest(BaseModel):
    """Request body for POST /field-profile.

    Describes the raw column: no active filters are applied, so the profile stays
    valid (and cacheable) while the user edits filters. The table/join/union/cast
    context is still required because it defines what the column *is*.
    """
    field: str
    table: str
    database: Optional[str] = None
    sourceTable: Optional[str] = None  # explicit source table (multi-table JOIN support)
    dateTimePart: Optional[str] = None
    dateTimeMode: Optional[str] = None
    virtualColumns: Optional[List[VirtualColumnDefinition]] = None
    virtualTable: Optional[VirtualTableDefinition] = None
    profileKind: ProfileKind = 'string'
    topN: int = Field(5, ge=0, le=50)
    histogramBins: int = Field(24, ge=0, le=100)
    approximate: bool = True


class TopValue(BaseModel):
    """One of the most frequent values of a column."""
    value: Any
    count: int


class HistogramBin(BaseModel):
    """One equal-width bucket of a numeric distribution."""
    lower: float
    upper: float
    count: int


class NumericProfile(BaseModel):
    min: Optional[float] = None
    max: Optional[float] = None
    mean: Optional[float] = None
    stddev: Optional[float] = None
    q1: Optional[float] = None
    median: Optional[float] = None
    q3: Optional[float] = None
    # Rows excluded from the statistics above because they were NaN or +/-Inf.
    non_finite_count: int = 0
    # Equal-width bins spanning min..max, with empty bins present as count 0.
    histogram: List[HistogramBin] = Field(default_factory=list)
    # Complete, value-ordered list of distinct values, set instead of `histogram`
    # when the column has few enough of them that binning would only blur them.
    value_counts: List[TopValue] = Field(default_factory=list)


class StringProfile(BaseModel):
    min_length: Optional[int] = None
    max_length: Optional[int] = None
    empty_count: int = 0
    top_values: List[TopValue] = Field(default_factory=list)


class DatetimeBucket(BaseModel):
    """Row count for one time bucket."""
    start: str
    count: int


class DatetimeGap(BaseModel):
    """A run of consecutive empty buckets."""
    start: str
    length: int


class DatetimeProfile(BaseModel):
    min: Optional[str] = None
    max: Optional[str] = None
    span_seconds: Optional[float] = None
    # Finest unit every value lands on: 'day' | 'hour' | 'minute' | 'second'.
    # None means sub-second precision is in use.
    resolution: Optional[str] = None
    # Granularity chosen from the span: 'hour' | 'day' | 'month' | 'year'.
    bucket: Optional[str] = None
    # Complete series from the first to the last populated bucket; empty buckets
    # are present with count 0 so gaps are visible rather than absent.
    buckets: List[DatetimeBucket] = Field(default_factory=list)
    expected_buckets: int = 0
    populated_buckets: int = 0
    # Longest gaps first. Only meaningful when `truncated` is False.
    gaps: List[DatetimeGap] = Field(default_factory=list)
    # The series hit the bucket cap, so coverage and gaps were not computed.
    truncated: bool = False


class FieldProfileResponse(BaseModel):
    """Response body for POST /field-profile."""
    field: str
    profile_kind: ProfileKind
    # True when distinct_count came from HyperLogLog rather than an exact count.
    approximate: bool
    row_count: int
    null_count: int
    distinct_count: Optional[int] = None
    numeric: Optional[NumericProfile] = None
    string: Optional[StringProfile] = None
    datetime: Optional[DatetimeProfile] = None
    duration_ms: int = 0
    query_sql: Optional[str] = None