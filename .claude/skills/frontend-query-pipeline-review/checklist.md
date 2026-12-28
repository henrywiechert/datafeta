# Frontend Query Pipeline Review — Investigation Checklist

Use with [SKILL.md](SKILL.md). Skip irrelevant rows and note why.
All grep examples assume `cd frontend`.

## Query building

- [ ] Every encoding field reaches the query (`ENCODING_FIELDS`)
- [ ] Measure filters go to HAVING; table-calculation columns are skipped
- [ ] Charts and overlays that count rows switch the global DISTINCT off

```bash
rg "ENCODING_FIELDS|listEncodingFields" src -l
rg "convertFilterConfigsToFilters" src --glob '*.{ts,tsx}' -n
rg "needsDuplicateRows|drawsOverlayThatCountsRows|enable_global_distinct" src -n
```

## Budgets & sampling

- [ ] Preserved fields are the ones that set the axis domains
- [ ] `sampled` is set exactly when rows are missing

```bash
rg "result_budget|preserve_fields|min_per_stratum|lineBudgetMaxRows" src/services src/components/Visualization/ChartArea -n
rg "\.sampled|total_cnt" src -n
rg "result_budget|stratif|preserve_extremes" ../backend/services/query_components/result_budget_applier.py -n
```

## Arrow decoding (arrowResultAdapter.ts)

- [ ] Numeric coercion leaves text such as `01234` alone
- [ ] BigInt beyond MAX_SAFE_INTEGER is not rounded
- [ ] Null stays null

```bash
rg "coerceNumericString|unwrapQuoted|BigInt|MAX_SAFE_INTEGER" src/services/arrowResultAdapter.ts -n
```

## Result caches

- [ ] Each key contains connection, database, table, joins/unions, virtual columns, filters and fields
- [ ] Render cache: same hash for save and lookup (known issue in `todo.md`)
- [ ] Refresh and disconnect clear what they should

```bash
rg "sheetRenderCacheStore|computeFullConfigHash|computeQueryConfigHash" src -n
rg "clearLayerQueryCache|clearFieldProfileCache" src -n
rg "new Map<" src/services src/stores src/components/Visualization/ChartArea/hooks -n
```

## Concurrency

- [ ] Cancel reaches the fetch; a cancelled query is not an error
- [ ] A version that advances during a query is run afterwards (`querySettledTick`)
- [ ] A failing query is sent once

```bash
rg "AbortController|signal|isCancelled" src/components/Visualization/ChartArea/hooks src/services/api -n
rg "queryVersion|lastExecutedVersionRef|querySettledTick" src/components/Visualization/ChartArea/hooks -n
```

## Existing tests

`useQueryExecution.test.ts`, `useQueryExecutor.test.ts`, `queryExecutorPlan.test.ts`,
`arrowResultAdapter.test.ts`, `chartTypeClassifier` tests, `apiClient.test.ts`.
