---
name: frontend-query-pipeline-review
description: >-
  Reviews the frontend's query & execution pipeline: how a QueryDescription is
  built, budgeted and sent to the backend, Arrow result decoding, side ("layer")
  queries, result caches and their keys, and request concurrency/abort handling.
  The central concern is data correctness — that the query matches the shelves,
  that cached results belong to the query that asks for them, and that Arrow
  decoding preserves values. Use when the user asks for a review of the query
  pipeline, point/line budgets, result caching, or Arrow/result handling. This is
  distinct from frontend-architecture-review (structure/cycles/wiring/Observable
  Plot) and frontend-react-review (render perf, idioms, a11y).
---

# Frontend Query Pipeline Review

Review the frontend's **query and execution pipeline** as a senior staff engineer.
This skill is about **data correctness and execution behavior**, not component
structure or render performance. A bug here is silent wrong data on a chart, not
a layout glitch — so the bar for evidence is high.

Every query runs on the backend. There is no SQL engine in the browser: the
former DuckDB WASM cache and its filter tiers were removed in December 2026
(see [doc/plans/local-cache.md](../../../doc/plans/local-cache.md)).

Focus on:

- **Query building** — does the `QueryDescription` say what the shelves, filters and calculations say?
- **Budget reduction & sampling** — point/line budgets preserving extremes and axis domains, and the "sampled" note.
- **Arrow decoding fidelity** — numeric coercion, BigInt, nulls, dotted ClickHouse column names, quoting.
- **Result caches** — sheet render cache, layer query cache, field profile cache: complete keys, invalidation, staleness.
- **Concurrency** — abort propagation, a `queryVersion` that advances while a query runs, stale results.

## Scope

- Default target: `frontend/src/queryBuilder/`, `frontend/src/viewPlanner/`, `frontend/src/services/` and the query hooks under `frontend/src/components/Visualization/ChartArea/hooks/`.
- Read the docs first, then verify against source:
  - [QUERY_BUILDER.md](../../../frontend/src/queryBuilder/QUERY_BUILDER.md) — how a `QueryDescription` is assembled.
  - [ChartArea.md](../../../frontend/src/components/Visualization/ChartArea/ChartArea.md) — the hooks and their order.
  - [ARROW.md](../../../frontend/ARROW.md) — Arrow transport and decoding.
  - [api.md](../../../frontend/api.md) — backend endpoints the pipeline calls.
- Key source modules:
  - [useQueryExecution.ts](../../../frontend/src/components/Visualization/ChartArea/hooks/useQueryExecution.ts) — when a query runs.
  - [useQueryBuilder.ts](../../../frontend/src/components/Visualization/ChartArea/hooks/useQueryBuilder.ts) — what is asked.
  - [useQueryExecutor.ts](../../../frontend/src/components/Visualization/ChartArea/hooks/useQueryExecutor.ts) and [queryExecutorPlan.ts](../../../frontend/src/components/Visualization/ChartArea/hooks/queryExecutorPlan.ts) — budget, request, post-processing.
  - [useLayerQuery.ts](../../../frontend/src/components/Visualization/ChartArea/hooks/useLayerQuery.ts) — side queries (map regions, events) and their cache.
  - [chartTypeClassifier.ts](../../../frontend/src/services/chartTypeClassifier.ts) — which budget applies.
  - [queryApi.ts](../../../frontend/src/services/api/queryApi.ts), [arrowResultAdapter.ts](../../../frontend/src/services/arrowResultAdapter.ts) — transport and decoding.
  - [optimizationHintGenerator.ts](../../../frontend/src/services/optimizationHintGenerator.ts) — hints sent to the backend.
- Cite path:line for every significant finding. Quote at most 5–10 lines per finding. Target a report under ~2000 words.
- Do **not** refactor or fix unless the user asks. This skill produces a review report.

## Workflow

```
Query Pipeline Review Progress:
- [ ] Step 1: Map the pipeline
- [ ] Step 2: Audit query building
- [ ] Step 3: Audit budgets and sampling
- [ ] Step 4: Verify Arrow decoding fidelity
- [ ] Step 5: Audit result caches
- [ ] Step 6: Audit concurrency, abort and dedup
- [ ] Step 7: Synthesize and deliver the report
```

### Step 1: Map the pipeline

```
useQueryExecution
  → useQueryBuilder   → ViewSpec + QueryDescription + optimization hints
  → useQueryExecutor
        → prepareBudgetedQuery()        → QueryDescription with result_budget
        → apiService.executeQueryArrow  → POST /query-arrow
        → arrowTableToRows()            → rows
        → postProcessQueryResult()      → remapped, cleaned, "sampled" flag
  (MeasureValues: buildUnpivotedQuery() instead)
  (map regions, events: useLayerQuery, next to the main query)
```

### Step 2: Audit query building

- Every field that changes the result is in the query: axes, encodings (`ENCODING_FIELDS`), labels, tooltips, virtual columns.
- Fields that a layer query answers (Regions, Fill by) are left out of the main query and of its remapping.
- Aggregated measure filters go to HAVING, the others to WHERE; configs on a table calculation's column are skipped.
- `enable_global_distinct` is off for charts and overlays that count rows (`needsDuplicateRows`, `drawsOverlayThatCountsRows`).

### Step 3: Audit budgets and sampling

- Extremes: the preserved fields are the ones that set the axis domains.
- Stratified sampling keeps every stratum (`min_per_stratum`).
- A budget never cuts an aggregated result that the user expects to be complete, except the line budget, which has to be reported.
- `sampled` is set exactly when rows are missing (reserved rows, `total_cnt` of stratified samples).

### Step 4: Verify Arrow decoding fidelity

- Numeric strings are coerced only where the Arrow type or the column says so; text such as `01234` stays text.
- Integers beyond `Number.MAX_SAFE_INTEGER` are kept as strings, not rounded.
- Null stays null, not 0 or ''.
- Quote unwrapping cannot damage a value that really contains quotes.
- Sub-millisecond timestamps and decimals keep their value.

### Step 5: Audit result caches

For each cache list the inputs that change the result and check that the key has them: connection, database, table, joins/unions, virtual columns, filters, fields, settings.

- Sheet render cache (`sheetRenderCacheStore`): save and lookup must use the same hash.
- Layer query cache (`useLayerQuery`): connection in the key, cleared by Refresh, bounded size.
- Field profile cache: age limit, cleared on a connection change.

### Step 6: Audit concurrency, abort and dedup

- Cancel aborts the request, and a cancelled query sets neither a result nor an error.
- A `queryVersion` that advances while a query is running is picked up when it settles.
- A result is drawn with the view spec it was queried for (`useResultPairedViewSpec`).
- A failing query is sent once.

### Step 7: Synthesize and deliver

For each finding record **Severity**, **Location** (path:line), **Observation**, **Impact** (which wrong data) and **Recommendation** (one sentence). Name the guards that already work.

## Output template

```markdown
# Frontend Query Pipeline Review

## Executive summary
[2–4 sentences: correctness maturity, top risks, top strengths]

## Pipeline map
## Query building
## Budgets & sampling
## Arrow decoding fidelity
## Result caches
| Cache | Key | Missing inputs | Invalidated by |
|-------|-----|----------------|----------------|
## Concurrency, abort & dedup

## Prioritized recommendations
| Priority | Action | Effort |
|----------|--------|--------|
```

## Severity guide

| Level | When to use |
|-------|-------------|
| **Critical** | A cache returns another query's rows; the query leaves out a filter or field; a superseded result replaces a newer one |
| **High** | Numeric or date values change while decoding; a sampled result is not marked as sampled |
| **Medium** | Sampling that shrinks axis domains; stale cached data after a connection change |
| **Low** | Naming drift, dead code, test-coverage gaps |

## Review principles

1. **Correctness over performance** — a fast wrong number is the worst outcome.
2. **Keys must be total** — a cache key is correct only if it includes *every* input that changes the result.
3. **Abort is correctness, not just cleanup** — a query that cannot be cancelled can bring back old data.
4. **The backend owns the SQL** — do not propose a second SQL builder in the browser.

## Additional resources

- Investigation checklist & grep patterns: [checklist.md](checklist.md)
- Companion skills: `frontend-architecture-review`, `frontend-react-review`, `frontend-filters-review`, `backend-python-review` (SQL generation).
