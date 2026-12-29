# Query Optimization Inventory

This document provides a comprehensive inventory of all query optimization techniques currently implemented in Data Slicer, across backend and frontend. Every query runs on the backend.

**Last Updated**: December 2026 (browser-side DuckDB cache removed; the rest is from January 2026)

## Summary Table

| # | Technique | Location | DB Target | Scope | Trigger | Purpose |
|---|-----------|----------|-----------|-------|---------|---------|
| **1** | Small Table Detection | Backend: `table_size_detector.py` | All (ClickHouse, DuckDB/CSV) | Remote | Auto (< 5000 rows) | Skip all optimizations for small tables to avoid overhead |
| **2** | Adaptive Rounding | Backend: `adaptive_rounding.py` | All | Remote | Hints + Auto | Round continuous dimensions to reduce cardinality |
| **3** | DateTime Binning | Backend: `datetime_binning.py` | All | Remote | Hints + Auto | `date_trunc()` binning for timeline dimensions |
| **4** | DISTINCT (Distinct Pairs) | Backend: `distinct_pairs.py` | All | Remote | Hints + Auto | Apply DISTINCT to raw queries to remove duplicates |
| **5** | Discrete Deduplication | Backend: `discrete_dedup.py` | All | Remote | Auto | DISTINCT for discrete-only dimension queries |
| **6** | Category Deduplication | Backend: `category_dedup.py` | All | Remote | Auto | GROUP BY + any() for scatter with color encoding |
| **7** | Random Sampling | Backend: `sampling_limits_builder.py` | All | Remote | Auto + Flag | ORDER BY random() LIMIT for large raw queries |
| **8** | Distinct Value Regex Filter | Backend: `filter_builder.py` | All | Remote | API param | LIKE filter on distinct value queries |
| **9** | Result Budget (Stratified) | Backend: `query_service.py` | All | Remote | API param | Stratified/random sampling for oversize results |
| **10** | Force Raw Rows | Backend: `grouping_ordering_builder.py` | All | Remote | API param | Disable DISTINCT/GROUP BY for the table view |
| **11** | Line Auto-Aggregation | Frontend: `lineChart.ts` | N/A (in-memory) | Render | Auto | Bin-aggregate dense line series to avoid hairball |
| **12** | Frontend Optimization Hints | Frontend: `optimizationHintGenerator.ts` | → Backend | Hints | Auto | Generate field-level hints for backend |

---

## Detailed Breakdown by Layer

### A. Backend Optimization Strategies

Located in `backend/services/optimization/`

| Strategy | File | DB Support | When Applied | Description |
|----------|------|------------|--------------|-------------|
| **SmallTableDetector** | `table_size_detector.py` | ClickHouse, DuckDB | Before all | If `row_count < 5000`, skip all optimizations |
| **AdaptiveRoundingStrategy** | `strategies/adaptive_rounding.py` | All | Raw data, ≥1 continuous dim | `ROUND(field, precision)` to reduce unique values |
| **DateTimeBinningStrategy** | `strategies/datetime_binning.py` | All | Timeline dimensions | `date_trunc('unit', field)` to bin timestamps |
| **DistinctPairStrategy** | `strategies/distinct_pairs.py` | All | Raw data queries | Apply `DISTINCT` to reduce duplicate rows |
| **DiscreteDeduplicationStrategy** | `strategies/discrete_dedup.py` | All | Discrete-only queries | `DISTINCT` for category/filter value queries |
| **CategoryDeduplicationStrategy** | `strategies/category_dedup.py` | All | Scatter with color | `GROUP BY x,y` with `any(category)` for dedup |

#### Configuration

File: `backend/services/optimization/config.py`

```python
@dataclass
class OptimizerConfig:
    enable_distinct_pairs: bool = True
    enable_adaptive_rounding: bool = True
    rounding_threshold: int = 10000
    target_buckets: int = 100
    enable_small_table_detection: bool = True
    small_table_threshold: int = 5000
    enable_count_cache: bool = True
    count_cache_ttl_seconds: int = 300
```

Environment variables:
- `OPTIMIZER_ENABLE_DISTINCT_PAIRS`
- `OPTIMIZER_ENABLE_ADAPTIVE_ROUNDING`
- `OPTIMIZER_ROUNDING_THRESHOLD`
- `OPTIMIZER_TARGET_BUCKETS`
- `OPTIMIZER_ENABLE_SMALL_TABLE_DETECTION`
- `OPTIMIZER_SMALL_TABLE_THRESHOLD`

---

### B. Backend Query-Level Optimizations

Located in `backend/services/query_components/`

| Mechanism | File | Trigger | Description |
|-----------|------|---------|-------------|
| **Sampling & Limits** | `sampling_limits_builder.py` | Raw single-dim query | `ORDER BY rand() LIMIT 5000` for ClickHouse |
| **Random Sample Flag** | `sampling_limits_builder.py` | `use_random_sample=True` | `ORDER BY random()` for filter dropdowns |
| **Distinct Value Regex** | `filter_builder.py` | `distinct_value_regex` param | `LIKE '%pattern%'` for search-as-you-type |
| **Result Budget** | `query_service.py` | `result_budget` in QueryDescription | Stratified or random sampling post-query |
| **Force Raw Rows** | `grouping_ordering_builder.py`, `distinct_applier.py` | `force_raw_rows=True` | Disable DISTINCT/GROUP BY for the table view |

#### QueryDescription Optimization Fields

From `backend/models/query.py`:

```python
class QueryDescription(BaseModel):
    # Optimization hints from frontend
    optimization_hints: Optional[OptimizationHints] = None
    
    # For distinct value queries
    distinct_value_regex: Optional[str] = None  # SQL LIKE pattern
    use_random_sample: Optional[bool] = None    # ORDER BY RANDOM()
    fetch_filter_values: Optional[bool] = None  # Explicit filter query flag
    
    # Result reduction
    result_budget: Optional[ResultBudget] = None  # Stratified sampling
    force_raw_rows: Optional[bool] = None         # Table view: every row as it is
```

---

### C. Frontend Render-Time Optimizations

| Technique | File | Purpose |
|-----------|------|---------|
| **Line Auto-Aggregation** | `lineChart.ts` (`binAggregateLine`) | Bin-average dense X values to prevent hairball |

This runs in-memory after data is fetched, binning many X values into ~maxBins buckets with averaged Y values.

---

## Flow: Frontend → Backend Optimization Hints

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  Frontend: optimizationHintGenerator.ts                                     │
│  ─────────────────────────────────────────                                  │
│  Analyzes fields and generates:                                             │
│  • field_hints[]: enable_rounding, rounding_threshold per field             │
│  • enable_global_distinct: true for raw queries                             │
│  • optimization_level: 'light' | 'balanced' | 'aggressive'                  │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  Backend: QueryOptimizer.create_plan()                                      │
│  ─────────────────────────────────────                                      │
│  1. SmallTableDetector.check() → skip all if < 5000 rows                    │
│  2. If hints provided → StrategyPlanner.create_from_hints()                 │
│  3. Else → StrategyPlanner.create_from_query_structure()                    │
│  4. Returns OptimizationPlan with ordered strategies                        │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  Backend: OptimizationPlan.apply()                                          │
│  ─────────────────────────────────                                          │
│  Applies strategies in priority order:                                      │
│  • DiscreteDeduplicationStrategy (priority 5)                               │
│  • DistinctPairStrategy (priority 10)                                       │
│  • AdaptiveRoundingStrategy (priority 20)                                   │
│  • DateTimeBinningStrategy (priority 20)                                    │
│  • CategoryDeduplicationStrategy (priority 25)                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Threshold Reference

| Threshold | Value | Location | Purpose |
|-----------|-------|----------|---------|
| `small_table_threshold` | 5,000 | Backend config | Skip all optimizations |
| `rounding_threshold` | 10,000 | Backend config | Apply rounding above this cardinality |
| `target_buckets` | 100 | Backend config | Target distinct values after rounding |
| `count_cache_ttl_seconds` | 300 | Backend config | Table size cache TTL |

---

## Issues & Inconsistencies

### 1. Hints Flow Complexity
Frontend generates hints → backend may override. The interplay can be confusing.

### 2. DB-Specific Gaps
- `result_budget` stratified sampling SQL differs between ClickHouse/DuckDB but implemented in single `query_service.py`
- Some estimators (cardinality) are DB-specific but strategy selection is generic

### 3. Feature Flags Scattered
Configuration spread across:
- Backend `OptimizerConfig` dataclass
- Backend environment variables
- Frontend service constants
- Frontend config objects

---

## Recommendations for Harmonization

### 1. Unified Configuration
Create single source of truth for thresholds, possibly shared via API endpoint or build-time injection.

### 2. Clear Responsibility Boundaries

| Responsibility | Backend | Frontend |
|----------------|---------|----------|
| SQL generation | ✅ | ❌ |
| DB-specific syntax | ✅ | ❌ |
| Large dataset handling | ✅ | ❌ |
| Render-time reduction | ❌ | ✅ |

### 3. Simplify Hint Flow
Consider making backend fully authoritative:
- Frontend sends field types and chart context only
- Backend decides all optimization strategies
- Frontend only applies render-time (post-fetch) optimizations

### 4. Document DB-Specific Behaviors
Create compatibility matrix:

| Optimization | ClickHouse | DuckDB |
|--------------|------------|--------|
| `rand()` / `random()` | `rand()` | `random()` |
| `date_trunc` | ✅ | ✅ |
| `APPROX_COUNT_DISTINCT` | `uniq()` | ❌ |
| Stratified sampling | Custom SQL | Custom SQL |

---

## File Reference

### Backend
- `backend/services/optimization/optimizer.py` - Main coordinator
- `backend/services/optimization/strategy_planner.py` - Strategy factory
- `backend/services/optimization/config.py` - Configuration
- `backend/services/optimization/table_size_detector.py` - Small table detection
- `backend/services/optimization/strategies/*.py` - Individual strategies
- `backend/services/query_components/sampling_limits_builder.py` - Sampling logic
- `backend/services/query_service.py` - Query generation with optimizations

### Frontend
- `frontend/src/services/optimizationHintGenerator.ts` - Hint generation
- `frontend/src/observable-plot-generator/chartTypes/lineChart.ts` - Line auto-aggregation
