# Refactoring scan: where the code should change before the next features

**Status (Dec 24, 2026):** findings recorded at commit `15a399d9`; line numbers refer to that state. The defects D1 to D8 are fixed, one commit each, with a status line in each section. R1, R9 and the quick win of R7 are implemented and committed (`ce8e4a01`). The other refactorings are undecided, except R2, which is next.

**Update (Dec 26, 2026):** a frontend architecture review followed this scan. Its [next-steps.md](../reviews/2026-12-26-frontend-architecture/next-steps.md) is the current starting point: four small fixes are done, and R2 step 1 is next, once the user has approved a plan. The commit states below were checked on that day; everything from this scan that is marked done is on `master`.

## Resume here

The user decided three steps on Dec 24, 2026. State at the end of that day:

| Step | State |
|---|---|
| 1. Verification gaps: D3, D8 | done, see the status lines in D3 and D8 |
| 1. Verification gap: D1 against ClickHouse | done, see the status lines in D1 |
| 2. Arrow column lookup (quick win of R7) | done, committed (`ce8e4a01`) |
| 2. R9, DuckDB WASM only in local mode | done, committed (`ce8e4a01`) |
| 2. Why a field drop generates the chart three times | investigated; option A done, committed (`d07da0a6`), option B open, see the finding under R8 |
| 3. R1 | done, committed (`ce8e4a01`) |

**Still to do**

1. **Decide on option B for the stale chart generations** (finding under R8). Option A is done.
2. **Decide on two things seen on the way**, both in `ChartArea/hooks/useQueryExecutor.ts`:
   - A remote query that fails is sent a second time. The default (remote) branch sits inside the `try` whose `catch` is the fallback for a failed local execution, so every backend error costs a second identical request (seen in the running app: two 400 responses for one refresh).
   - After Cancel the chart keeps the previous result while the shelves already show the new fields, for example a color legend with the single entry "NULL". It stays like that until the next query.
   - Both are still open on Dec 26, 2026. The second request was confirmed by reading the code again; the behaviour after Cancel was not checked again.
3. **Defect found in the ClickHouse check, fixed, committed (`4ef837ad`):** a calculated column with an output type ("text" in the editor) failed on ClickHouse as soon as its expression was NULL for a row. The query cast with `CAST(... AS TEXT)`, a non-nullable `String` there: "Cannot convert NULL value to non-Nullable type" (code 349). The cast target now comes from the dialect (`SqlDialect.nullable_cast_type`); ClickHouse returns `Nullable(<type>)` with the type names that `cast_null_expr` already uses, DuckDB SQL is unchanged. Confirmed on the ClickHouse 23.7 server for the output types text, VARCHAR, datetime, DateTime64(6), DOUBLE and INTEGER: each query runs and returns the NULL row where the data has one.
4. **Rows that are entirely NULL, done, committed (`4ef837ad`).** The frontend used to drop a result row whose columns were all NULL or empty text (`dataValidation.ts`, since Dec 2025, any data source). A single discrete field therefore lost its NULL value, and whether an empty "null" facet showed depended on the aggregation: SUM and AVG come back as 0 from the backend (`COALESCE(..., 0)`), MIN as NULL.
   - Now the result keeps every row. Tables show the NULL group. Charts and legends get the result without fully empty rows (`withoutEmptyRows`, applied once in `useChartPipeline`), so nothing changes for them from that alone.
   - Facet rows/columns and bar categories are listed from the rows that put a mark on a value axis (`createValueToDrawTest` in `faceting/facetUtils.ts`): a bar needs its measure, a point both coordinates. A group whose values are all NULL gets no facet and no bar slot, also when its dimensions are not NULL; before, such a group left empty slots. The facet limit counts the same facets.
   - Unchanged: with SUM or AVG a group without values still shows (0 is a value). Whether those should be NULL is a backend question. A color that occurs only in hidden rows stays in the legend. Heatmaps and box plots list all rows.
   - Checked in the running app with a small CSV: single field (NULL shown), table of two fields (NULL row and column), faceted and plain bar chart with SUM (as before) and MIN (no "null" facet, no empty slots). Tests: `faceting/__tests__/valueToDraw.test.ts`, `ChartArea/utils/dataValidation.test.ts`.

## Purpose and method

Question: where is a refactoring recommended now, so that these planned features stay cheap to build: more data sources, user management, more dashboard features, maybe 3D, maybe an LLM chat bot, PDF/SVG/PNG export.

Rules of the scan:

- Report only what makes a planned feature materially harder, or what is a structural cause of defects. Large files and style are not findings.
- Performance first. Every item states its performance effect. Nothing here trades speed for structure.
- Plans already in `doc/plans/` and `todo.md` are not repeated.

Seven reviewers each read one area (backend connectors and SQL, backend shell, frontend↔backend contract, frontend state, frontend query pipeline, chart rendering, app shell and tooling). The "Checked" column and lines say how far each claim was confirmed:

| Mark | Meaning |
|---|---|
| **re-read** | I read the cited code again after the reviewer and it is as described |
| **reproduced** | the reviewer ran it outside the app (generated SQL, in-memory DuckDB, a node benchmark) |
| **read** | read by the reviewer only |
| **inferred** | follows from the code, but nobody ran it |

Nothing was checked in the running app.

## Verdict

The architecture is sound. No area needs a rewrite, and several feared problems turned out not to exist (see "Sound, leave alone"). What the scan found:

1. **Eight defects** that exist today, two of them security-relevant for any shared deployment. They are bugs, not refactorings, and are listed first because they need no design decision.
2. **Six refactorings worth doing before the feature they block.** The largest is how a workbook is opened, saved and restored.
3. **Nine smaller refactorings** to do when the area is next touched.
4. **Five items to leave until their feature is scheduled**, including the build tooling and everything for 3D.

Priorities:

| Priority | Meaning |
|---|---|
| **Now** | defect, fix independently of any feature |
| **P1** | do before the named feature starts; doing it later costs clearly more |
| **P2** | do when next working in the area |
| **Later** | do only once the named feature is scheduled |

## Overview

| Id | Item | Side | Priority | Effort | Performance |
|---|---|---|---|---|---|
| D1 | String literals not escaped for ClickHouse (SQL injection) | backend | Now | S–M | none |
| D2 | Session cookie used as a file path; session list endpoint open by default | backend | Now | S | none |
| D3 | Shared abort controller cancels unrelated requests; Cancel does not stop the chart query | frontend | Now | S | none |
| D4 | Stacked tables fail with a distinct date part (DuckDB sources) | backend | Now | S | none |
| D5 | HuggingFace connector shares one DuckDB connection across threads | backend | Now | S | none |
| D6 | Row-count cache is process-wide and keyed by table name only | backend | Now | S | none |
| D7 | Kaggle and HuggingFace search block the event loop | backend | Now | S | positive |
| D8 | Band-axis charts are generated and drawn twice | frontend | Now | S–M | positive |
| R1 | One HTTP request core with a typed error | both | P1, before users | S–M | none |
| R2 | Workbook capture, restore and metadata loading | frontend | P1, before users, export, chat bot | L | none |
| R3 | Backend session scope and a principal seam | backend | P1, before users | M | none |
| R4 | One data-scope key for all frontend caches | frontend | P1, before users or several connections | S–M | none, frees memory |
| R5 | Frontend connector registry | both | P1, before the next two sources | M | none |
| R6 | Shared DuckDB runner for DuckDB-backed connectors | backend | P1, before the next DuckDB-backed source | M | neutral, maybe positive |
| R7 | Result column types instead of value guessing | both | P2 | S + M | positive |
| R8 | Latest-wins for superseded chart queries | frontend | P2 | M | positive |
| R9 | Load DuckDB WASM only when local mode is used | frontend | P2 | S | positive |
| R10 | Migrations at the load boundary, newer-version guard | frontend | P2 | S–M | slightly positive |
| R11 | Chart settings passed as grouped objects | frontend | P2 | M | none |
| R12 | Local and backend filter parity | both | P2, with the local-mode decision | M | none |
| R13 | Typed contract from the backend schema | both | P2, before chat bot | S–M | none |
| R14 | Union builder without string splitting | backend | P2 | M | none |
| R15 | Sheet command entry and pure shelf rules | frontend | P2, before chat bot | M | none |
| L1 | Static render mode for the chart grid | frontend | Later, with export | M | none |
| L2 | Snapshot store with owner, revision and index | both | Later, with users | M–L | positive for listing |
| L3 | Engine branches outside the dialect layer | backend | Later, with a native third engine | M–L | none |
| L4 | Create React App replacement | frontend | Later, on a trigger | M–L | faster builds |
| L5 | Small optional items | both | Later | S each | see item |

## Defects found on the way (fix now)

### D1. String literals are not escaped for ClickHouse

- **What:** filter values reach SQL through PyPika, which only doubles the quote. ClickHouse also treats `\'` as an escaped quote, so a value containing `\'` closes the string early and the rest runs as SQL.
- **Evidence:** a filter value `x\' OR 1=1 -- ` produces `WHERE "name"='x\'' OR 1=1 -- '` (**re-read**, SQL generated with PyPika; the reviewer got the same through `QueryService.translate_to_sql`). Not run against a ClickHouse server. The same quote-doubling is hand-written in `backend/services/cardinality_service.py:252`, `field_profile_service.py:307`, `query_components/terms.py:83,145`. Unescaped `'{database}'` and `'{table_name}'` literals in `query_components/union/union_query_builder.py:384-385` (**re-read**). About 30 hand-built identifier quotings without escaping (**read**).
- **Why it matters today:** `backend/routers/demo.py` connects visitors with server-held ClickHouse credentials. A legitimate value ending in `\` also breaks the query.
- **Direction:** `dialect.string_literal()` and `dialect.quote_identifier()` as the only way to render both; pre-escape backslashes for PyPika values on dialects that need it. This is also the structural fix that every later dialect and the chat bot need.
- **Risk:** low.
- **Status (Dec 24, 2026): fixed, string literals and identifiers.**
  - Every string literal now gets the dialect's escaping. SQL rendered by PyPika is covered in one place: `backend/dialects/pypika_quoting.py` wraps PyPika's literal formatter and applies `SqlDialect.escape_string_value`. PyPika has no hook for this, so it is a patch of its `ValueWrapper` class; a test fails if a PyPika upgrade breaks it. Hand-assembled SQL uses the new `SqlDialect.string_literal`.
  - Found while fixing, same class, fixed in the same commit: source-table filter values in stacked-table queries were inserted with no escaping at all (any dialect), and the cast type and the calculated-column output type were written into SQL as they came. Both type names are now validated in the request models.
  - Tests: `backend/tests/unit/services/query/test_string_literal_escaping.py`. Not run against a ClickHouse server.
  - **Identifiers (separate commit).** `SqlDialect.quote_identifier` doubles the quote character and, on ClickHouse, the backslash. The roughly 60 hand-built sites in the query builders use it, and so do the dialect's own `table_ref`, `star_except` and `cast_null_expr`. Names that PyPika renders get the same escaping through a second wrapper in `pypika_quoting.py`, on its `format_quotes`.
  - Found on the way and fixed with it: the row count behind small-table detection wrote `database.table` with no quotes at all; the ClickHouse connector's `SHOW TABLES` and `DESCRIBE` rejected backticks but not backslashes; a Hive partition name with a quote broke its view.
  - Output for ordinary names is byte-identical (the existing SQL assertions pass unchanged). Names that contain a quote character now work in every query mode; this runs against DuckDB in `backend/tests/unit/services/query/test_identifier_quoting.py`. Not run against a ClickHouse server.
  - **Checked against a ClickHouse server (Dec 24, 2026)**, version 23.7, on a table with 32.7M rows whose column names contain dots (`dlFdSchedData.dciFormat`). The fields that were used hold no value with a quote or backslash, so those came from filter values and a calculated column.
    - Injection value `x\' OR 1=1 -- `: as `=`, in an `IN` list, as a LIKE pattern typed into the filter's pattern mode in the app, and as a source-table filter of a stacked query. Every time the query ran and matched nothing; the SQL reads `'x\\'' OR 1=1 -- '`.
    - A value ending in a backslash runs without error.
    - Round trip: a calculated column that appends a quote and backslashes to a column, filtered with the same text, returns exactly its row; with one backslash less it returns none.
    - LIKE and ILIKE with an escaped underscore (`DL\_10%`) match as intended.
    - Dotted column names work in every query that was run: bar chart with color, value-list filter, date parts on the time column `utc`, box plot, CDF, stacked tables.
    - Not run: a column or table name that contains a backtick or backslash (the data has none), window calculations, joins, the field profile.
  - **Known limit, not a hole:** in stacked-table queries a measure alias that contains a backslash or the quote character is not recognised when the per-table SELECT is rebuilt: the alias is then read as a column and the query fails. It failed before too. It goes away with R14.

### D2. Session cookie used as a file path; session list endpoint open by default

- **What:** the `session_id` cookie is joined into the upload path without validation, so a crafted cookie writes outside the upload root. Separately, `GET /debug/sessions` lists every `session_id:tab_id` and is on by default outside demo mode; with those ids another client can use someone's live connection.
- **Evidence:** `backend/services/connection_service.py:91-95` and `backend/connectors/registry.py:94-103` (**re-read**: plain `os.path.join(upload_root_dir, session_id)`); the reviewer confirmed the escape with Starlette's cookie parser (**reproduced**). `backend/config.py:70-71` and `backend/routers/connection.py:311-330` (**re-read**).
- **Direction:** validate the cookie as a UUID, or better use a server-generated directory (part of R3); default the debug endpoint to off.
- **Risk:** low.
- **Status (Dec 24, 2026): fixed.** The session cookie is accepted only if it is a UUID as the server issues them; anything else is treated as "no session yet" and gets a fresh id (`valid_session_id` in `backend/dependencies.py`, also used by the disconnect beacon). `DEBUG_API_ENABLED` now defaults to off everywhere, so `/debug/sessions` needs `DEBUG_API_ENABLED=true`. The server-generated directory stays part of R3.

### D3. Shared abort controller; Cancel does not stop the chart query

- **What:** 16 API functions fall back to one module-level abort controller when the caller passes no signal, and creating it aborts the previous one. Any signal-less call therefore cancels the previous signal-less call from any other module.
- **Evidence:** `frontend/src/services/api/apiClient.ts:22-36` and its 16 callers in `metadataApi.ts`, `connectionApi.ts`, `queryApi.ts` (**re-read**).
- **Consequences:**
  - `frontend/src/hooks/useColorValueDomain.ts` fetches without a signal and stores `null` on any failure, with no retry. Two tiles colored by different fields can cancel each other and lose their fixed color slots until reconnect (**re-read** for the code, **inferred** for the overlap).
  - The Cancel button calls `cancelAllRequests()` (`frontend/src/pages/VisualizationPage.tsx:385`), which only reaches this shared controller. The chart query has its own controller in `ChartArea/hooks/useQueryExecutor.ts:140` that nothing ever aborts (**re-read**: no `.abort()` call exists). The dialog closes and the query keeps running.
  - In local mode an aborted row-count probe returns `sizeThreshold - 1` and routes a large table to a raw fetch (`frontend/src/services/queryDecisionEngine.ts:228,244`, **read**).
- **Direction:** no signal means no shared controller; Cancel aborts the sheet's own query controller. Check that cancelling connect and upload still works.
- **Risk:** low.
- **Status (Dec 24, 2026): fixed.** The shared controller is removed: a request is cancelled by the signal its caller passes and by nothing else. No caller relied on the implicit cancellation (checked all 16 functions' call sites; connect, upload and the staged-file calls never passed through a cancel button). `startOperation` takes an optional cancel handler; the chart query registers one that aborts its request, and Cancel in the loading dialog runs it.
  - **Checked in the running app (Dec 24, 2026)** with the chart request slowed down in the browser: Cancel before the request left the browser, and Cancel while the answer was held back. Both times the request was aborted, the dialog closed, no error appeared and no result was drawn; the next query ran normally.
  - Since R1 a cancelled query is not retried (one request instead of two).
  - Not covered: the backend does not stop a query that is already running there; the browser only drops the answer (see R8). Cancel in local mode was not tried.

### D4. Stacked tables fail with a distinct date part

- **What:** the union builder cuts compiled SQL at the first `FROM`. `EXTRACT(HOUR FROM ...)` contains one, so stacked tables plus a datetime dimension in distinct mode give a parser error on DuckDB-backed sources. Timeline mode and ClickHouse are unaffected.
- **Evidence:** `backend/services/query_components/union/union_query_builder.py:379,500,772`, `union/null_column_builder.py:262`, `result_budget_applier.py:28` (**re-read**: the split sites); failure **reproduced** by the reviewer against in-memory DuckDB.
- **Direction:** split at the top-level `FROM`. The structural follow-up is R14.
- **Status (Dec 24, 2026): fixed.** `split_at_top_level_from` in `backend/services/query_components/sql_text.py` finds the statement's own `FROM` and skips one inside parentheses, string literals and quoted identifiers; all five sites use it. That also covers a column whose name contains the keyword (`"FROM_CITY"`), which the old substring split cut as well. The failing query now runs against in-memory DuckDB in a test.

### D5. HuggingFace connector shares one DuckDB connection across threads

- **Evidence:** `backend/connectors/huggingface_connector.py:172-196,418-422` (**read**). In a standalone test with DuckDB 1.5.6 and 8 threads, a shared connection returned another query's result in 7 of 320 runs and failed in 22; a cursor per call was correct 320 of 320 (**reproduced**). `influxdb_connector.py:344` already uses a cursor per call.
- **Direction:** cursor per call. The structural follow-up is R6.
- **Status (Dec 24, 2026): fixed.** Both query methods use a cursor per call. A second defect showed up in the test: the connection is built on the first query, without a lock, so the first queries of a session each materialized the whole dataset (8 concurrent queries, up to 8 downloads). It is now built once. The other DuckDB-backed connectors open a connection per query and were not affected.

### D6. Row-count cache is process-wide and keyed by table name only

- **Evidence:** `backend/services/optimization/table_size_detector.py:109` (key `table_size::<table>`), `optimization/count_cache.py:86-94` (module singleton, 300 s, never invalidated) (**re-read**). With stub connectors a 10M-row table in one session received another session's count of 10, which switches all optimizations off (**reproduced**). The count is also stale after adding files.
- **Direction:** scope the cache to the connector instance. The cache itself stays, so no query gets slower.
- **Status (Dec 24, 2026): fixed.** One cache per connector, held by weak reference so it goes away with the connector (`get_count_cache` in `backend/services/optimization/count_cache.py`). It is cleared when files are added or a partition is loaded, because a file can be stacked onto an existing table. The class-name check for `FileConnector` in the table reference is unchanged and stays with R6.

### D7. Kaggle and HuggingFace search block the event loop

- **Evidence:** `backend/services/kaggle_search_service.py:83` and `huggingface_search_service.py:71` are `async def` and call synchronous clients (**re-read**); the reviewer counted up to 50 sequential Kaggle calls and up to 200 `requests.get` per search (**read**). The InfluxDB router does it correctly with `run_in_threadpool`.
- **Why it matters:** during such a search every other request of every user waits. A streaming chat endpoint would stall too.
- **Direction:** plain `def` endpoints or `run_in_threadpool`.
- **Status (Dec 24, 2026): fixed.** The four discovery endpoints and the service methods behind them are plain `def`, so FastAPI runs them in its thread pool. The services had no real asynchronous work; the one `asyncio.sleep` became `time.sleep`. A test checks that the endpoint runs off the event loop.

### D8. Band-axis charts are generated and drawn twice

- **What:** after layout, the grid reports the axis gutter size back into chart generation. For bar charts and other band-axis charts the new value reruns `generatePlot` and redraws every facet cell. The value only serves to truncate category tick labels.
- **Evidence:** `frontend/src/components/Visualization/ChartGrid/ChartGrid.tsx:217-228`, whose own comment names the "second, identical generatePlot + full facet re-render"; `ChartArea/useChartPipeline.ts:125-128,252-263`; dependency entries in `ChartArea/hooks/useChartGeneration.ts:486-487` (**re-read**). The reviewer reads the reset at `useChartPipeline.ts:252-254` as causing up to two more generations per re-query; that part is **inferred**.
- **Direction:** build the tick formatter where the axis strip is drawn (the strips already receive the gutter size), or compute the gutter in the generator, then remove the state and callback chain.
- **Performance:** one generation and draw fewer on first paint for every bar chart, more per dashboard tile.
- **Risk:** low to medium; heatmap and tick strips wrap the same formatter.
- **Status (Dec 24, 2026): fixed.** The axis strips cut the category ticks to their gutter themselves (`XAxes.tsx`, `YAxes.tsx`); the callback and state that fed the gutter size back into generation are removed. The labels are the same as before: a test shows that cutting the generated label to the gutter equals cutting the raw label to it, for every gutter size the layout can produce and for a gutter the user dragged. A gutter size set by the user still goes into generation, as before.
  - **Checked in the running app** with a bar chart with long category names, horizontal and vertical: same tick labels as with the old code. Dropping the measure on the shelf took 4 chart generations and 11 plot insertions with the old code, 3 and 8 with the fix. In that test the extra pass hit the intermediate picture, not the final one, so "drawn twice" was not seen as such; one generation and three redraws less were.
  - **Compared with the old code (Dec 24, 2026):** a saved configuration, reopened in the old code (commit `5faf6e74`) and in the new code, gives the same tick labels in every view: a dashboard with two tiles, a bar chart faceted into columns with categories on the Y axis, the same chart with swapped axes (facet rows, categories on the X axis), and a plain bar chart.
  - Not checked: heatmaps, a gutter dragged by the user (covered by the unit test only).
  - **Seen on the way, not part of this fix:** a single field drop still generates the chart three times. Investigated, see the finding under R8.

## Refactorings to do before the feature they block (P1)

### R1. One HTTP request core with a typed error (frontend and backend)

- **Problem:** there are four request paths: `fetchWithErrorHandling`, three raw `fetch` copies in `frontend/src/services/api/queryApi.ts:46,124,220`, and the upload XHR (**re-read**). Every failure becomes `new Error(string)`; the HTTP status is dropped (`apiClient.ts:85-95`). Callers detect cancellation by comparing the message text in 9 places, and `ConnectionContext.tsx:90-108` parses JSON out of the message (**read**). On the backend, `routers/relationships.py` turns every error into 503, and errors carry no stable code.
- **Blocks:** user management needs an auth header, 401 → login and 403 handling; today that is four places with no status to branch on. The chat bot needs machine-readable query errors.
- **Direction:** one `request()` that throws `ApiError {status, code, detail}`, used by `queryApi` and the upload too, with one 401 hook. Add a `code` to the backend `AppException` payload and let it pass through the relationships router. D3 is part of this.
- **Effort / risk:** S–M / low to medium; callers and tests match on message strings.
- **Performance:** none. The Arrow path's buffer handling stays untouched.
- **Status (Dec 24, 2026): done, committed (`ce8e4a01`).**
  - Frontend: `fetchWithErrorHandling` in `services/api/apiClient.ts` is the single fetch path and keeps its name (42 call sites). It throws `ApiError` with `status`, `code` and `detail`; the message is the text to show and is unchanged. The three query functions use it, and the upload (which needs `XMLHttpRequest` for its progress) fails with the same error. `setUnauthorizedHandler` is the one hook for 401 responses; nothing registers it yet.
  - Cancellation is asked with `isCancelled(error)`. The nine message comparisons are gone, and so are two checks for `AbortError` that never matched.
  - `ConnectionContext` no longer parses JSON out of the message. A request validation error used to show as "[object Object]"; it now reads "body -> port: Input should be a valid integer".
  - Backend: every `AppException` class has a stable `code` (`invalid_input`, `not_found`, `data_source_error`, `query_execution_error`, ...), sent next to `detail`; validation errors carry `validation_error`. The relationships router passes an application error through with its own status and code and wraps only unexpected errors as 503.
  - Codes the client assigns itself: `cancelled`, `network_error`, `http_error` (a failed response without a backend code).
  - Tests: `frontend/src/services/api/apiClient.test.ts`, `backend/tests/unit/routers/test_error_responses.py`. Checked in the running app: a cancel, a failing query (message in the query status) and a failing connect (empty CSV).
  - Not done: no frontend code branches on a backend code yet, and errors inside a 200 query result (`QueryResult.error`) are as before.

### R2. Workbook capture, restore and metadata loading (frontend)

This is the largest item and the one most planned features run into.

- **Problem, three parts:**
  1. **No single capture.** The saved workbook is assembled at save time from four state holders through `exportConfiguration` with 17 positional parameters (`frontend/src/services/configurationService.ts:152-170`), called from a closure in `frontend/src/App.tsx:246-273`. The dirty check mirrors the same reads in a hand-kept dependency list (`App.tsx:291-310`) (**re-read**). A forgotten entry means Save shows no unsaved change.
  2. **Restore is sequenced by timers.** `restoreConfigurationState` (`App.tsx:619-752`) has three connector-type branches that restore different subsets, defers the data source through `requestAnimationFrame` plus `setTimeout(0)`, empties arrays "to ensure useEffects trigger fetches", and takes the dirty baseline after a fixed 600 ms that depends on a 300 ms debounce elsewhere (**re-read**).
  3. **Metadata loading is an effect chain mounted per page.** Eight `useEffect`s in `frontend/src/hooks/useMetadataOperations.ts:394-620` with ref guards and comments about races with restore; mounted by the editor and a second time in `pages/DashboardPage.tsx:39-82` (**read**).
- **Blocks:**
  - User management: open a workbook by id, autosave, view-only links, redirect after login.
  - Export: a headless "load, then wait until settled" has no signal, only timers.
  - Chat bot and deep links: "switch table" is not an awaitable command.
  - Every new connector adds another restore branch.
- **Direction, in two steps:**
  1. `captureWorkbook(stores)` and `applyWorkbook(doc)` as a module taking objects, with a flush of pending sheet sync. The contexts stay as they are. Effort M, risk low to medium.
  2. One app-level owner of metadata loading next to `DataSourceProvider`, with awaitable commands (`selectTable` resolving to fields). Restore awaits it instead of using timers. Effort L, risk medium to high: it touches every connector's load path, `App.test.tsx` is 53 lines, and each connector needs a check in the running app.
- **Performance:** none on render paths.
- **Status (Dec 26, 2026): not started, needs an approved plan.** The flush of pending sheet sync exists since `f271a5fc` (`services/sheetSyncBus.ts`, `captureConfiguration` in `App.tsx`). Details and current line numbers are in section 5 of [next-steps.md](../reviews/2026-12-26-frontend-architecture/next-steps.md#5-metadata-loading-and-restore).
- **Note:** step 1 alone already removes the hand-synced lists and gives export and autosave an entry point. Step 2 can wait for the first feature that needs "settled".

### R3. Backend session scope and a principal seam

- **Problem:** per-session state is keyed three ways: connection state by `cookie:tab` (`backend/dependencies.py:56`), upload directories by cookie only, the count cache by nothing (D6). "Delete this session's files" exists three times with different path guards (`session_state.py:155-193`, `connection_service.py:465-488` and `:905-939`). There is no idle expiry: `last_accessed_at` is only read by the debug listing, and the docstring in `routers/connection.py:291-293` refers to a backend timeout that does not exist (**re-read**: no background task in the backend). Uploads of up to 1 GB live until disconnect or process exit. Two tabs of one browser on different Kaggle datasets that both contain `train.csv` share one downloaded file (`connectors/kaggle_connector.py:177-184`, **re-read** for the path logic).
- **Second half:** there is no authentication hook, and `snapshot.py`, `kaggle.py`, `huggingface.py`, `influxdb.py`, `app_config.py` do not go through the session dependency (**read**).
- **Good news:** almost all per-user state is already reached through one dependency, `get_state_manager` (`backend/dependencies.py:35-74`). That is the seam.
- **Blocks:** user management. Ownership has to follow files and caches, not only the connector.
- **Direction:** `ConnectionStateManager` owns a server-generated upload directory and its count cache; one registry handles create, close and expire. Add a `get_principal` dependency that `get_state_manager` depends on and attach it to every router. With authentication off (desktop, single user) it resolves to a fixed local principal, so desktop mode keeps working without accounts.
- **Effort / risk:** M / low to medium; the risk is expiry deleting a live session, limited by the existing `touch()`.
- **Performance:** none on the query path.

### R4. One data-scope key for all frontend caches

- **Problem:** cache identity is defined in about eight places and none includes the connection: DuckDB slices `(db, table, filterHash)`, tier state `(db, table)`, row counts, layer rows `JSON(queryDesc)`, map bin widths (unbounded, never cleared), color domains. On reconnect, `connection:reset` has two subscribers; `columnCacheManager.invalidateAll`, `filterTierManager.reset` and `clearRowCountCache` have no production caller (**re-read** by grep), and the layer cache is cleared only on Refresh.
- **Possible defect today (inferred, not run):** reconnecting in the same tab to another source with an equal table name can serve old layer rows.
- **Blocks:** several connections alive at once (key collisions) and user management (the previous user's rows stay cached after a login switch).
- **Direction:** one `dataScopeKey` (connection id plus a data epoch, later the user) issued by the connection layer and prefixed to every key; every cache subscribes to the reset. Add a hash of the virtual definitions to slice and row-count keys.
- **Effort / risk:** S–M / low.
- **Performance:** none on the hot path; frees memory on reconnect.

### R5. Frontend connector registry (with a small backend part)

- **Problem:** adding a source edits 12 to 18 frontend files. The SQLite commit touched 12 non-test files, InfluxDB 18 (**read**, from git). The knowledge sits in if-chains: `frontend/src/hooks/useConnectionForm.ts` (reducer with 7 update and 7 reset cases plus sync, validate, build), `pages/DataSourceSelectionPage.tsx`, `components/ConnectionRestoreDialog.tsx` (which has no HuggingFace branch), `App.tsx:485-572` (`handleConnectionRestore` with 8 positional per-type parameters), `services/configurationService.ts:74-130,510-573` (sanitize and reconstruct), and about 25 remaining `=== 'clickhouse'` checks that stand in for "has databases" in the metadata and query hooks. `ConnectionDetails` is one flat bag of about 40 optional fields.
- **Risk in the current shape:** the secret stripping in `sanitize` is one of the places a new source must remember.
- **Blocks:** "more data sources", on every single one.
- **Direction:** one frontend module per connector exporting label, form, default state, validate, build, sanitize, reconstruct, restore section and traits; page, dialog and hook iterate the registry. Finish the existing `utils/connectorTraits.ts` migration first (S), and let the backend `/connectors` capabilities feed the traits so they are not duplicated by hand.
- **Not recommended:** a generic form generated from a backend schema. Kaggle, HuggingFace and InfluxDB have their own search flows.
- **Effort / risk:** M / medium; saved-configuration compatibility and restore flows.
- **Performance:** none at runtime.

### R6. Shared DuckDB runner for DuckDB-backed connectors

- **Problem:** `fetch_data`, `fetch_data_arrow`, DESCRIBE-to-columns and the datetime type set are copied into six connectors (file, sqlite, hive, kaggle, huggingface, influxdb) with three different connection lifecycles. Fixes land in one copy: D5 is one result, the missing CSV-to-Parquet fix in Kaggle (already in `csv-query-performance.md`) another. `table_size_detector.py:89` checks the class name `FileConnector`, so for the other DuckDB connectors table names with spaces or dashes silently disable size detection (**read**).
- **Blocks:** each cheap DuckDB-backed source copies about 100 lines.
- **Direction:** one execution helper (cursor per call, Arrow, rows, columns); connectors keep only "how tables are registered".
- **Effort / risk:** M / low to medium.
- **Performance:** neutral by design. A persistent connection for file sources might be positive: the reviewer measured 5 to 15 ms of view setup per query for 1 to 20 Parquet tables. Measure before and after; do not regress.

## Refactorings for when the area is next touched (P2)

### R7. Result column types instead of value guessing (both sides)

- **Problem:** column types are dropped on the way, so three layers guess from values. The backend JSON path turns any numeric-looking string into a number regardless of column type (`backend/utils/type_conversion.py:29-70`, **re-read**; the reviewer ran `'01234' → 1234`). Local results are labelled `type: 'unknown'` (`frontend/src/services/queryExecutionOrchestrator.ts:313,410`, **re-read**). `ChartArea/utils/dataValidation.ts:110-226` scans all rows, regex-tests every string cell and copies every row on the main chart path (**re-read**). The leading-zero fix in `78c2c5de` and four earlier fixes belong to this class.
- **Quick win, do now (S):** `frontend/src/services/arrowResultAdapter.ts:297-320` calls `table.getChild(col)` per cell (**re-read**). In a node benchmark of 200k rows × 6 columns, hoisting the vectors out of the row loop cut 244 ms to 108 ms for one record batch and 865 ms to 131 ms for 20 batches (**reproduced**, loop shape only).
  - **Status (Dec 24, 2026): done, committed (`ce8e4a01`).** Measured with the real function under Jest, 200k rows × 6 columns: 695 ms to 253 ms for one record batch, 4300 ms to 558 ms for 20 batches. Same rows out.
- **Direction for the rest (M):** the one Arrow adapter emits a small logical type per column and downstream trusts it; the backend JSON coercion becomes type-aware.
- **Risk:** medium; it touches every chart's input and needs golden tests.
- **Performance:** positive, it removes per-cell regex tests and row copies.

### R8. Latest-wins for superseded chart queries

- **Problem:** while a chart query runs, newer requests are dropped, the stale result is dispatched and drawn, then the query runs again (`ChartArea/hooks/useQueryExecutor.ts:134-136,364`, **re-read**). Five other hooks each carry their own cancellation variant.
- **Blocks:** cross-filtering on dashboards: each filter step costs N stale renders and N stale backend queries.
- **Direction:** abort the superseded fetch and skip the dispatch when a newer version is pending; share one small plain helper with the other hooks as they are touched. The full gain needs the backend to cancel on client disconnect.
- **Before starting:** find the earlier problem behind the "Don't abort queries" comment in `useQueryExecution.ts:327`.
- **Effort / risk:** M / medium. **Performance:** positive.
- **Finding (Dec 24, 2026): a field drop generates the chart up to three times.** Logged in the running app, per generation the inputs that changed:
  1. Right after the drop the chart is generated from the new shelves and the **old** result. That happens on every change that needs a query, and it is what stays on screen while the query runs.
  2. When the drop changes the automatically chosen chart type, `Overrides/FieldOverridesPanel.tsx:197-212` sets the default mark size for the new type from an effect, one render later. That is a second state change and a second generation, again with the old result.
  3. The result arrives and the chart is generated a third time, the only one that is needed.
  - A drop that keeps the chart type (a field on Color) gives two generations, the first of them wasted.
  - **Option A, done, committed (`d07da0a6`, Dec 24, 2026):** the default mark size is set in the root reducer (`contexts/VisualizationContext/reducers/index.ts`), in the same step as the action that changes the automatically chosen chart type; the effect in the panel is removed. Measured in the running app: table to bar and bar to scatter now take two generations instead of three, and the first of them already has the new size. Undo no longer resets the size to the type's default: it restores the size of the restored sheet (before, the effect overwrote it). The size is now also set when the Field Overrides panel is not mounted.
  - **Seen while measuring, not changed:** the first time a field is used on Color, the chart is generated once more when the list of that field's values arrives (three generations instead of two). A field used before causes no extra generation.
  - **Option B:** skip generation while a query for the current shelves is pending. Removes generation 1 and the mismatched picture, also after Cancel. It needs a reliable "this result belongs to these shelves" signal, which does not exist; a wrong one leaves a chart that does not update. Effort M, risk medium; it belongs to R8.

### R9. Load DuckDB WASM only when local mode is used

- **Problem:** `forceRemote: true` is the default (`contexts/VisualizationContext/initialState.ts:70`) and dashboard tiles force it, but DuckDB WASM is initialized on every sheet mount (`useQueryExecution.ts:66-81`, **re-read**), with worker and wasm fetched from jsDelivr. That is a download and instantiation without use in the default mode, and a CDN dependency for the desktop build.
- **Direction:** initialize on the first query that is not `forceRemote`.
- **Effort / risk:** S / low. **Performance:** positive at session start.
- **Status (Dec 24, 2026): done, committed (`ce8e4a01`).** DuckDB WASM starts when a sheet is in local mode ("Force remote query" off), at mount or when the setting is switched, so the first local query does not wait longer than before. Checked in the running app: in the default mode nothing is loaded from jsDelivr; after switching the setting the worker loads and the next query runs locally. Side effect: the "Run locally" buttons of the SQL viewer (a dev tool) stay disabled until a sheet has used local mode.

### R10. Migrations at the load boundary, newer-version guard

- **Problem:** the version gate accepts any `1.x` (`configurationService.ts:302-306`), and the real sheet migrations run inside `VisualizationProvider.tsx:151-194` when a sheet mounts (**re-read**). Sheets never opened stay in the old shape and are re-saved stamped with the current version. A newer file opened in an older build silently loses unknown parts on the next save.
- **Blocks:** shared server workbooks (a stale tab overwrites newer content) and any reader that does not mount a provider (chat bot, export, backend).
- **Direction:** a pure `migrate(config)` at load that normalizes all sheets, fixture tests per version, and a warning or refusal to overwrite when the file's minor version is newer.
- **Effort / risk:** S–M / low; the functions exist already.

### R11. Chart settings passed as grouped objects

- **Problem:** a new chart setting is copied by hand through 7 to 11 layers. The 100% stacking commit `421ec6a7` changed 27 source files, 11 of them only to forward the value. `useChartGeneration.ts` names each option four times, including a 58-entry dependency list (`:429-488`) (**read**).
- **Blocks:** every new chart parameter; the chat bot has no single typed object to fill.
- **Direction:** repeat the ColorChannel pattern: carry `chartTypeParams.line`, `.stack`, `.distribution` and the channel objects by reference down to the mark builders.
- **Performance:** none, on one condition: dependencies must be the sub-objects. Depending on the whole `chartTypeParams` would regenerate a line chart on an unrelated change.
- **Effort / risk:** M, mechanical and phaseable / low to medium.
- **Housekeeping:** `color-channel-refactor.md` looks implemented in code but carries no status line.

### R12. Local and backend filter parity

- **Problem:** filter semantics exist three times, kept in sync by hand: `frontend/src/queryBuilder/queryBuilder.ts:90-237` (wire filters), `frontend/src/services/filterTierManager.ts:334-453` (local WHERE string), `backend/services/filter_conversion_service.py` (row-count probe). They disagree today (**re-read** for the first two):
  - Datetime range with a date part: the backend path compares the raw column (deliberately, with a TODO), the local path compares the truncated value.
  - Datetime range with one bound: the backend path applies it, the local path drops it.
  - The row-count probe ignores pattern filters (**read**).
- **Scope:** only the opt-in local mode is affected; the default is remote. `backend/tests/contract/` is empty (**re-read**).
- **Direction:** render the local WHERE from the wire filter list, one allow-list `canRunLocally(queryDesc)`, and shared cases in `tests/contract` that both sides run.
- **When:** together with the recorded local-mode decision in `dashboard.md`. Do not refactor the hybrid services before that decision.
- **Performance:** none at runtime; no round trips are added.

### R13. Typed contract from the backend schema

- **Problem:** TypeScript request types are written by hand against the Pydantic models. Drift exists today: `Measure.date_part/date_mode` and three `QueryDescription` fields are missing in TypeScript and sent through `any`; `binConfig` is sent but unknown to the backend (**read**). Pydantic drops unknown fields silently, so a typo yields a plausible wrong result instead of an error.
- **Blocks:** the chat bot needs a trustworthy schema to emit query descriptions.
- **Direction:** generate the TypeScript types from FastAPI's OpenAPI at development time, or add a diff test; then forbid unknown fields on the query models.
- **Effort / risk:** S–M / low.

### R14. Union builder without string splitting

- **Problem:** the structural cause of D4. The union, window-calc, result-budget, CDF and box-plot builders operate on compiled SQL strings.
- **Direction:** the single-table translator returns select items and the FROM remainder separately. The union tests are good, which lowers the risk.
- **Effort / risk:** M / medium.

### R15. Sheet command entry and pure shelf rules

- **Problem:** the sheet action union is well typed, but `dispatch` is reachable only inside a mounted provider. Rules for placing a field are sequences of dispatches in UI hooks (`frontend/src/hooks/useShelfActions.ts:51-65`, `useDragDrop.ts:163-197`), and undo recording is the caller's job in 16 files (**read**).
- **Blocks:** a chat bot would have to be a React component inside each sheet's tree, could not touch sheets that are not on screen, and would have to re-implement the shelf rules.
- **Direction:** pure `(state, intent) → state` functions shared by UI and bot, and a module-level registry in which live providers register by sheet id, with a fallback that applies the reducer to a stored sheet.
- **Effort / risk:** M / low to medium. **Performance:** none (a Map, no React state).

## Leave until the feature is scheduled (Later)

### L1. Static render mode for the chart grid (with export)

A chart is not one SVG: it is per-cell Plot SVGs, separate axis SVGs and HTML for headers, labels, table cells and legends, inside two scrolling layers. Sizes come from the DOM, colors are CSS variables, and there is no single "settled" signal (**read**). Export needs a static mode for `ChartGrid` (explicit size in; no scroll layers, handles or gestures) and one settle signal. PNG and PDF can rasterize that; true vector SVG needs a composer and is a separate decision. Map tiles are loaded without a CORS attribute and would probably taint a canvas (**inferred**). Effort M, risk medium, no effect on the interactive path. D8 and R2 remove two of the obstacles.

### L2. Snapshot store with owner, revision and index (with user management)

Snapshots are one flat directory of JSON files reached only through `SnapshotService`. Any client can list, read, overwrite or delete all of them; listing parses every file in full; writes have no revision check (**read**). The swap behind `SnapshotService` is contained and needs no preparation. The saved workbook has one global connection; sheets hold no data-source reference, which matters only if multi-source workbooks are wanted.

### L3. Engine branches outside the dialect layer (with a native third engine)

About 30 "if clickhouse, else DuckDB syntax" branches in 17 files outside `dialects/`, plus engine-specific type names on the wire (**read**). They hurt only a native PostgreSQL or warehouse connector, which would silently get DuckDB syntax. A source that goes through DuckDB (attach, scanner, files, object storage) needs one connector file and a registry entry today. Do nothing until a native engine is scheduled; then move the branches behind dialect methods and make unknown engines raise.

### L4. Create React App replacement (on a trigger)

Create React App is unmaintained, but it blocks nothing today: route-level lazy loading exists, so a heavy 3D library can be loaded on demand, and DuckDB uses no webpack loader. The trigger is the first dependency whose types need TypeScript 5 or that breaks Jest 27 (workarounds for react-router 7 and uuid already exist). The bulk of a move is the tests: 250 files, 174 `jest.mock` calls; keep Jest and do not port to another test runner in the same step. Effort M–L, risk medium.

### L5. Small optional items

- **No error boundary anywhere** (**read**, by grep). A failed chunk load or a render error blanks the whole app. Worth adding with dashboard tiles or a lazy 3D chunk; S. **Partly done (Dec 26, 2026):** `ChartErrorBoundary` now covers the chart in the editor and in each dashboard tile. A failed chunk load of a page and errors outside the chart are still not caught.
- **Debug UI is bundled into the sheet chunk** (about 1800 lines, gated only at runtime). Lazy-load on open; S, smaller chunk.
- **localStorage persistence is written but never restored.** On page load the workspace reset clears the stored sheets before the load effect reads them (`App.tsx:231-243`, `contexts/SheetContext.tsx:418-436,513-518`, **re-read**). Every change still serializes all sheets. Remove it, or make it a deliberate "recover unsaved work" feature; S.
- **Resolved chart type per cell.** `ChartGrid/utils/plotResizePolicy.ts:38-78` re-derives the chart type from state instead of reading the generator's decision. Stamp it into the cell metadata; S.

### 3D: no preparation

The planner output is renderer-neutral and the pie chart already proves a non-Plot renderer. A 3D type would be a registry entry, a generator that emits its own cell kind, and a renderer in the existing switch in `PlotArea.tsx`. Nothing is justified now.

## Sound, leave alone

Examined and judged fine. Listed so that nobody reopens them without a new reason.

- **Backend:** connector spec, registry and capabilities; the dialect core and aggregation tables (unknown aggregations are rejected, never guessed); the virtual-column sandbox (AST allow-list); credential handling (memory only, redacted in logs, never returned, stripped from snapshots by allow-list); upload limits and validation; sync query endpoints in the threadpool; per-source discovery routers; in-memory sessions on one worker; CORS allow-list; desktop mode.
- **Contract:** `QueryDescription` is a clean declarative description, usable by a chat bot or export job; one Arrow adapter for remote and local; window calculations, joins and unions exist only in the backend; the datetime semantics tables mirror each other exactly.
- **Frontend state:** the per-sheet state model and its typed actions; the persisted-keys list that drives undo, sync and snapshot from one place; undo/redo; dashboard layout operations; render isolation through `loadingStore` and `useChannels`; mixing context and zustand; the saved form holds no session ids, table handles or file handles.
- **Query pipeline:** query builders are plain functions; each sheet owns its executor and loading state, so N remote tiles run independently; cross-filtering fits in as a session filter without restructuring tiers.
- **Charts:** the generator is pure (no React); chart types are mostly table-driven; the roughly 36 chart-type checks outside the generator are real feature gates; tooltip, brush and gesture layers depend on Plot's output but have needed only four fixes in eight months.
- **Shell and tooling:** no import cycles in 892 files; provider nesting has a clear place for an auth provider; the route guard is one expression; a chat panel is a fourth panel in `VisualizationPage.tsx`; theming tokens are generated and lint-gated; devtools are excluded from production; no i18n provision and no sign it is wanted.

## Not examined

- Behaviour against a real ClickHouse server beyond the D1 check, and in the running app beyond the checks named in the status lines.
- Bundle sizes, build time, `npm audit`.
- Internals of `file_handlers/`, `influxql_client.py`, `table_merge_service.py`, `fk_detection.py`, the ClickHouse estimators.
- Internals of the line, map, gantt, heatmap, pie and table generators, `rules/chartRules.ts`, `domains/`, `overlays/`, legends, ag-grid tables.
- `SnapshotGalleryDialog.tsx`, most of `ConnectionRestoreDialog.tsx`, the bodies of the connection forms.
- Desktop updater, menu and single-instance code; CI workflows.
- The `datafeta-infra` and `datafeta-website` repositories, so how the hosted demo is restarted and cleaned is unknown.

## Suggested order

1. **D1 and D2** first if any instance is reachable by people other than you, the public demo included.
2. **D3 to D8**: each is small and independent. D8 and the Arrow quick win in R7 are plain speed gains.
3. Then by the next feature:

| Next feature | Do first |
|---|---|
| More data sources | R5, R6; L3 only for a native engine |
| User management | R1, R3, R4, R2 step 1; then L2 with the feature |
| More dashboard features | R8, R9; D3 and D8 already help |
| Export | R2 (both steps), then L1 |
| Chat bot | R13, R15, R1, R10 |
| 3D | nothing |
