# Local cache: remove DuckDB WASM, cache query results

**Status (Dec 28, 2026):** step 1 is done (not committed yet): the DuckDB WASM path, the filter tiers and their settings are removed, and the website no longer advertises the cache. Dashboards stored with their data are parked by Henry ("no action for this now"); steps 2 and 3 and browser-local files are not decided. The sections below up to "Options" describe the state before the removal.

## Recommendation

1. Remove the DuckDB WASM path and the filter tiers.
2. Add a small cache of exact query results.
3. If a slow or distant database is still a problem after that, load the data once into DuckDB on the backend, not in the browser.

## What the DuckDB WASM cache does today

Checked at `df6ce283` by reading the code and by running the real query hook and cache services with a fake backend and a fake DuckDB. Rendered charts were not checked.

It is off by default ("Force remote query" on, per sheet); dashboard tiles always query remotely. When on, it is not a column cache: it keeps one raw snapshot per table and base-filter hash, with the columns of the last chart that fetched.

| Action | Result |
|---|---|
| Change SUM to AVG, or use a subset of the cached columns | local, no data fetch |
| Swap a field for an uncached one, then swap back | full raw refetch both times |
| Change any filter, also on a cached column | snapshot dropped, full raw refetch |
| Table above the row threshold (default 5M) | backend query, nothing cached |

**The filter tiers never run.** `getBaseFiltersOnly` and `getRefinementFilters` are always called without the cache context, so every filter counts as a base filter.

**Wrong data is possible:**

- A scatter with an aggregated measure above the point limit: the raw slice is sampled first and aggregated afterwards, so SUM and COUNT come out too low, also on the first query.
- A later chart can aggregate over such a sampled slice (the item "Sampled DuckDB slice reused for aggregation" in [todo.md](../../todo.md); the reuse is confirmed).
- A virtual column edited under the same name keeps its old values until Refresh.
- The cache key also leaves out the connection, joins and unions (from the code, not tested).
- A date part without a measure: the first, uncached result lacks the date part column.

**Other limits:** no memory limit or eviction, wasm loaded from the jsDelivr CDN, and many cases always go to the backend (measure filters, window calculations, `arg_min`/`arg_max`, box plots, CDFs, binned or zoomed maps, Measure Values).

## Evidence

### Query log

`backend/backend.log`, Dec 15 to 28, 2026: 739 ClickHouse and 1,852 CSV chart queries, without the single-column DISTINCT queries. The log includes test sessions and deliberate refreshes, and its times have a resolution of one second.

| ClickHouse queries | Share |
|---|---|
| Finished in under 2 s | 88% |
| Exact repeat (same SQL) within 30 min | 38% |
| Only the WHERE clause changed | 12% |

- Exact repeats within 30 minutes took 187 s of 697 s of total latency (27%), and were 27 of the 89 queries of 2 s or more (30%).
- Working filter tiers could help at most the 12%.
- CSV: 37% exact repeats, 30% filter-only changes, but only 4% of the queries took 2 s or more.

### DuckDB WASM speed

`@duckdb/duckdb-wasm` 1.32.0 in Node on Henry's Mac, 5 columns (timestamp, text, integer, 2 doubles). A browser can differ.

| Rows | Arrow size | Load | Filter + aggregate |
|---|---|---|---|
| 100k | 3.8 MB | 26 ms | 3 ms |
| 1M | 37.5 MB | 76 ms | 17 ms |
| 5M | 187.5 MB | 366 ms | 83 ms |

The engine is fast; the transfer is the problem. The aggregated result is about 0.5 KB. Fetching 1M raw rows takes about 15 s at 20 Mbit/s, 3 s at 100 Mbit/s and 0.3 s at 1 Gbit/s (calculated). The wasm file adds a download of 8 to 9 MB (gzip).

So a browser copy only pays off for tables up to about 1M rows on a slow database, with many filter or aggregation changes on the same few columns.

## Options

| | Benefit | Risk of wrong data | Effort |
|---|---|---|---|
| **A. Exact result cache** | instant undo, going back and returning to a sheet; may help dashboards | low: same query, same result | small |
| **B. Backend extract** ("load this table locally") | fast filters and aggregations on slow databases, for all chart types | low to medium: data is as old as the extract | medium |
| **C. Repair the WASM cache** | fast filters for small tables on slow databases | high: two SQL paths, sampling, invalidation | large |

B follows the InfluxDB connector (`backend/connectors/influxdb_connector.py`), which loads its data once into DuckDB and uses the normal DuckDB dialect.

## Is there another use for DuckDB WASM? (second evaluation, Dec 28)

Henry's question: DuckDB WASM is a selling point, so is there a useful and reliable use for it?

**Answer:** not as a cache. One use is real: opening a local file in the browser without uploading it. It only helps where the server is not the user's own machine (the hosted demo, a shared team server). For the localhost install and the desktop app it adds nothing, because DuckDB already runs natively next to the file.

Every other idea fails for the same reason: the backend always has the data, runs the same engine natively and writes the SQL. Checked and dropped: result cache inside DuckDB (a plain map does it), dashboard cross-filtering (needs raw rows in the browser and a second SQL builder), re-querying fetched results (plain JavaScript does it), a demo without any server (needs the SQL generation in the browser).

### Test: the backend's SQL on DuckDB WASM

508 distinct queries that the backend logged for the US accidents table (7.7M rows, 46 columns, 807 MB as Parquet) were replayed unchanged on native DuckDB 1.5.6 and on `@duckdb/duckdb-wasm` 1.32.0 (engine 1.4.3), in Node on Henry's Mac. Each result was compared by row count and per-column checksums, so the row order was not compared. The times include writing the result into a temporary table, not the transfer or the drawing.

| | Native, all cores | WASM (one thread) |
|---|---|---|
| Same result as native | | 508 of 508 with the session set to UTC; 386 of 508 with the default zone |
| Median | 26 ms | 203 ms |
| 90% of the queries under | 0.2 s | 2.8 s |
| Slowest | 0.9 s | 11.9 s |
| Queries of 2 s or more | 0 | 59 (12%) |

- WASM takes a fixed offset as its default time zone (`Etc/GMT-1` here, no daylight saving time), so date parts differ until the session is set to UTC. `duckdbService.ts` already does that.
- Native on one thread: median 135 ms. Most of the gap is the missing threads; they need cross-origin isolation headers, which the app does not send.
- Peak memory of the Node process: 2.1 GB. WASM's own limit was 3.1 GiB.
- Opening the raw CSV (676 MB gzip) in WASM: converting to Parquet took 57 s (native: 7 s); querying the CSV directly took 14 s per query; loading it into an in-memory table ran out of memory.
- Not covered: a real browser, joins, unions, window calculations, box plots and CDFs (the replayed queries had none), JSON (its extension is not built into WASM) and Excel (read with Python).

### What browser-local files would need

- The backend writes the SQL and the browser runs it. Today the SQL generation queries the data itself (table size, adaptive rounding, estimators), and so do row counts, distinct values, field profiles and join suggestions: about ten endpoints to split.
- A check in CI that runs the generated SQL on both engines, as the engine versions differ (1.4.3 and 1.5.6).
- A place for the converted Parquet file of a large CSV (memory or the browser's private file system; not tested).
- Answers for: the file must be picked again after a reload in most browsers, and sheets on a local file cannot be shared as snapshots or dashboards.
- The wasm file served by the app itself, not by the jsDelivr CDN.

This is a large feature and independent of steps 1 and 2 below. Decision for Henry: is the hosted demo or a shared server important enough for it?

### A dashboard stored together with its data (asked Dec 28)

Today a snapshot holds the configuration only. Uploaded files belong to the session and are deleted on disconnect, so whoever opens a saved or shared dashboard on a file has to supply the file again.

| Where the stored dashboard opens | Engine | Assessment |
|---|---|---|
| On a DataSlicer server (share link) or in the desktop app (one file) | native DuckDB in the backend, on a Parquet copy kept with the snapshot | Good feature, all chart types and filters work. This is option B used as a save format. No WASM. |
| With no backend, results frozen | none: the stored query results are drawn | Works, but no filter can change. No WASM. |
| With no backend, filters working | DuckDB WASM | Blocked by the SQL generation, which is Python. A second SQL builder in the browser is the risk this plan removes. |

Nothing built or designed. Open for Henry: must such a dashboard open without any DataSlicer backend?

## Steps

### Step 1: remove the WASM path and the filter tiers (done Dec 28)

Also changed on the way: a failing query is no longer sent a second time (the retry was the fallback for failed local queries), and the SQL log viewer lost its origin filter and scratchpad. Saved sheets that still contain `forceRemote` or `sizeThreshold` load; the two keys are ignored.

About 2,700 lines of code and 1,100 lines of tests.

| What | Where |
|---|---|
| Delete, with their tests | `frontend/src/services/`: `duckdbService`, `columnCacheManager`, `filterTierManager`, `queryDecisionEngine`, `queryExecutionOrchestrator`, `localSqlBuilder` (also `localSqlBudget.test.ts`); `frontend/src/types/duckdb-wasm.d.ts` |
| Simplify | `useQueryExecutor.ts` (always `executeQueryArrow`), `useQueryExecution.ts` (`useDuckDBInit`, `lastQueryDecision`), `useChartActions.ts` (Refresh), `useChartPipeline.ts` and `SheetView.tsx` (`forceRemote` option), `services/index.ts` |
| UI | "Force remote query" and "Large dataset threshold" in `OptimizationSettingsDialog.tsx`; the DuckDB, cache and tier sections of `DebugView.tsx`; "Run locally" in `devtools/SqlQueryViewerDialog.tsx` |
| Now unused | `localSql` and `canComputeLocally` in `aggregations/index.ts` (`rollup` stays), `executeQueryArrowRaw` in `services/api/queryApi.ts` (`getRowCount` stays: the table rows view and the table list use it) |
| Settings type | `forceRemote` and `sizeThreshold` in `types/field.ts` and `initialState.ts` |
| Dependency | `@duckdb/duckdb-wasm` in `package.json`, the lock file and `.github/dependabot.yml` |
| Docs | delete `frontend/DUCKDB_WASM.md`; update `README.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `.github/copilot-instructions.md`, `frontend/README.md`, `ARROW.md`, `datetime-parts.md`, `Filters.md`, `ChartArea.md`, `CONTEXTS.md`, `DEVTOOLS.md`, `doc/QUERY_OPTIMIZATION_INVENTORY.md`, the stage 3 notes in `dashboard.md`, `todo.md`, and the review skills in `.claude/skills` that describe the tiers |
| Website | `datafeta-website/src/pages/index.astro` advertises the cache in three places ("Fast re-queries", "DuckDB WASM result cache in the browser", "Results cache locally"), although it is off by default |

Watch out for:

- `force_raw_rows` and `keep_null_rows` stay: `useTableRowsQuery.ts` uses them.
- Saved sheets and configurations that contain `forceRemote` or `sizeThreshold` must still load.
- "Base" and "refinement" filters in the user manual (`docs/filtering/global-filters.md`) mean global and sheet filters, not the tiers. That page stays.
- `apache-arrow` stays: it decodes every query result.

### Step 2: exact result cache

- **Key:** the full query description plus the connection.
- **Limits:** a memory limit with the oldest entries dropped first, and a maximum age (proposal: 5 minutes).
- **Cleared by** Refresh and disconnect.
- **UI:** show the age next to Refresh ("cached, 3 min ago"), because a live ClickHouse table can have newer data.
- **Could replace:**
  - the sheet render cache (`sheetRenderCacheStore.ts`), which never hits, because it is saved and looked up under different hashes ([todo.md](../../todo.md));
  - the layer cache in `useLayerQuery.ts` (map regions, events). Its key leaves out the connection and only Refresh clears it, so it may show old data after switching connections (from the code, not tested).

### Step 3: backend extract, only if still needed

Decide after step 2, if a slow database is still a problem.

## Open decisions

1. Start with step 1, as its own change? Yes, done Dec 28.
2. Step 2: maximum age, and whether the cache's age is shown.
3. Step 3: wanted at all?
4. Browser-local files as a feature of their own (see the second evaluation)?

A patch from Dec 27 that locks the "Force remote query" switch was made in a cloud session; it is obsolete.
