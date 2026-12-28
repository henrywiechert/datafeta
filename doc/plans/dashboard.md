# Dashboard feature — working log and plan

**Status:** stage 1 ("Show filter") done and committed (`c0fa94b0`); stage 2 (explicit sheet identity) done and committed (`bc540d44`); stage 3 decided (option C, no code); stage 4 done and committed (`a09fb5a0`); stage 5 done and committed (`4ca102b4`); stage 6 split into 6a (done and committed, `6caf3d65`) and 6b (done and committed, `1d5f4e50`); stage 6c (moving tiles by drag) implemented 2026-12-05, not committed; stage 7 not planned in detail
**Last updated:** 2026-12-05
**Branch:** `dashboard`, in step with `origin/dashboard` at `1d5f4e50` (stage 6b, 2026-12-05). Henry does the commits and pushes.

This file is the single place to track the dashboard effort across sessions:
findings, options, decisions, open questions and, later, the plan. A new session
should read it top to bottom before doing anything, and update it before ending.

**How to maintain it**

- Add decisions to [Decisions](#decisions) with a date. Do not rewrite old
  entries; add a new one that supersedes them.
- Move a question from [Open questions](#open-questions) to Decisions once it is
  answered.
- Keep [Stages](#stages) current: mark what is agreed, in progress and done.
- Add one line per session to the [Session log](#session-log).
- Keep [Resume here](#resume-here) pointing at the next concrete step.

---

## Resume here

**Where things stand (2026-12-05):** stages 1 to 6b are done, committed and
pushed (6b: `1d5f4e50`). Henry tried stage 6a after committing it: "it seems
to work". Stage 6c ([plan](#stage-6c-plan-rearranging-tiles-by-drag)), moving
tiles by drag, is implemented and verified in the working tree, not
committed. A first 6b attempt by another model is
parked on the branch `dashboard-6b-astra-272k`; Henry restarted from
`2ba61f9c`, and this effort does not build on that branch.

| Stage | Commit | What it gave |
|---|---|---|
| 1 "Show filter" | `c0fa94b0` (+ spinner fix `8e754441`) | Filters shown as controls next to the chart |
| 2 Explicit sheet identity | `bc540d44` | A live provider writes its own sheet by id (`useBoundSheet`) |
| 3 Query caches | no code | Option C: tiles always query the backend |
| 4 Pipeline and chrome | `a09fb5a0` | `useChartPipeline`, `ChartLegends`; `ChartArea` is the editor chrome |
| 5 Headless sheet view | `4ca102b4` | `SheetView`: one sheet's live chart outside the editor, own provider, remote-only |
| 6a Dashboards with sheet tiles | `6caf3d65` | Dashboard tabs, split layout of live tiles, tile header controls, saved with the sheets |
| 6b Global filter panel | `1d5f4e50` | One panel per dashboard with a card for every global filter; tiles re-query when an applied global filter they use changes |
| 6c Moving tiles | not committed | Drag a tile by its header onto another tile (beside it or swap) or an outer edge (full width or height) |

Stage 5 was first committed as `0c771eec` and then amended to `4ca102b4`; the
amendment adds only this file's handoff edits. Stage 6 is split into 6a
(dashboards with sheet tiles, done) and 6b (shown-filter panels, outlined).
Stage 7 has no detailed plan. The
"(All)" row is deferred. Four issues found on the way are handled outside the
dashboard effort and tracked in [todo.md](../../todo.md): the Properties panel
shrink, the render cache that never hits, console noise, and sampled DuckDB
slices.

**Next steps, in order**

1. Henry reviews stage 6c and commits it when ready. Then plan stage 7 (the
   user manual, including the filter panel and moving tiles).
2. The CI build failure found during 6b (CSS order, since 6a) is left alone:
   Henry thinks it is fixed upstream (2026-12-05). See
   [Found during stage 6b](#found-during-stage-6b-not-fixed).
3. The rule question from 6a is settled: Henry removed "Execute tests in the
   backend only" from `.cursor/rules/default.mdc` (in the working tree on
   2026-12-05, not committed yet).
4. Stage 6a's [known limits](#known-limits-stage-6a) stay: tiles remount (and
   re-query) when the dashboard tab is shown again. 6b does not change that.

**How to verify frontend work**

- `./dev.sh` runs the backend on `127.0.0.1:8010` and the frontend on
  `localhost:3000`; the dev server hot-reloads.
- Type-check: `cd frontend && npx tsc --noEmit -p tsconfig.json`
- Tests without watch mode:
  `cd frontend && CI=true npx react-scripts test --watchAll=false <paths>`
- Browser checks with an agent: the connect page has two file inputs; the data
  file one is `input[type="file"][multiple]`. Fields are moved by HTML5 drag and
  drop, which mouse emulation does not trigger, so dispatch `dragstart`,
  `dragover`, `drop` and `dragend` events with a shared `DataTransfer`. Sheets
  are stored in `localStorage` under `data-slicer-sheets`, written about a
  second after a change.
- Browser checks on this host (2026-12-02): Playwright is in
  `frontend/node_modules`, but its expected Chromium build is not installed;
  pass `executablePath` for
  `~/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell`.
  The agent sandbox gives each command its own network, so the dev server and
  the browser script both have to run with network access to reach each
  other. Field chips are `.field-chip`; the X/Y zones are the `.df-drop-target`
  next to `svg[aria-label="X axis"]` / `"Y axis"`; other zones are the
  `.df-drop-target` whose text is the zone name ("Filters", "Color"). Split
  handles are `role="separator"` with an aria-label ("Resize legend") and
  move with the arrow keys. Chart queries are `POST /api/v1/data/query-arrow`.
- Browser-check workflow that worked in stages 4 and 5:
  - Start the frontend alone against the running backend, on a spare port:
    `cd frontend && DEV_BACKEND_URL=http://127.0.0.1:8010 HOST=127.0.0.1 PORT=3002 BROWSER=none npm start`
    (with network access). A backend on 8010 has been running since
    2026-12-02 outside the agent sessions; check with `ss -ltnp` before
    starting `./dev.sh`, which would clash with it.
  - For a baseline, check out the previous commit as a worktree
    (`git worktree add --detach /tmp/<name> <commit>`), symlink
    `frontend/node_modules` into it, and run it on another port. Remove the
    symlink first, then `git worktree remove` without `--force`.
  - Compare the two trees step by step (bars, legend, filter zone, request
    counts, stored sheets). Delete old result files before a run, so a failed
    run cannot compare stale output.
  - Dev servers started by the agent can stop while a run waits for approval;
    restart them if the browser gets "connection refused".
  - The scripts used so far live in `/tmp/stage2-check/` (not in the repo,
    may be gone): `stage4check.js` + `stage4diff.js` (editor, 14 steps) and
    `stage5check.js` (two `SheetView`s; needs a temporary page that mounts
    them). Since stage 6a the "+" button opens a menu ("New sheet", "New
    dashboard"); `stage4check6.js` + `stage4diff6.js` handle both, and
    `stage6check.js` is the dashboard check (`STOP_AFTER_LOAD=1` ends it after
    the file load, for the control run).
  - Dashboard selectors: tabs by name (`Dashboard 1`); the "+" button is
    `Add sheet or dashboard`; tiles are `[class*="Dashboard_tile__"]` with the
    title in `[class*="Dashboard_title__"]`; tile buttons are named `Undo`,
    `Redo`, `Reset zoom`, `Open in editor` and `Tile menu for <title>`; an
    empty tile's picker is the list `Sheets to show`; tile handles are
    separators named `Resize tile`. Saving to a file needs
    `window.showSaveFilePicker` removed, so the download fallback runs.
  - Useful selectors: legend items `[class*="LegendPanel_legendItem__"]`
    (right-click opens "Keep only" / "Exclude" in
    `[class*="ContextMenu_menu__"]`); toolbar buttons wrapped in a `<span>`
    carry the name on the span (`span[aria-label="Undo (Ctrl+Z)"] > button`,
    same for "Reset zoom", "Zoom out (2x)"); "Show Data Table" / "Show Chart"
    need `exact: true`; brush zoom is Ctrl+drag (Ctrl+Shift+drag zooms all
    sheets through a global filter); a pinned tooltip (click a
    mark) has `button[title="Exclude"]`; the debug toggle is
    `[data-testid="query-status-indicator"]`; bars are
    `svg g[aria-label="bar"] > rect`.

**Working rules that apply here** (from the project guidelines): no commits or
pushes by the agent; ask before a refactor that spreads over many files. The
guideline "new tests for the backend only" is outdated (Henry, 2026-12-04):
frontend tests are written and kept too.

---

## Goal

Combine several sheets on one page as a dashboard.

- The user selects which sheets a dashboard shows.
- Tiles are interactive: tooltips, zoom, and filtering across tiles.
- The data set is unchanged: all sheets already share one data source.
- Several dashboards can exist next to the sheets.

The original note is in [todo.md](../../todo.md) under "Dashboard mode".

## History

An earlier attempt was stopped. Nothing of it survives: no code, plan, stash or
commit, and the reason it stopped is not remembered. Treat this as a fresh
start. Because the cause is unknown, each stage below should be useful and
mergeable on its own, so stopping midway loses nothing.

---

## Findings (explored 2026-11-29)

### The core obstacle

Only one sheet is alive at a time.
[VisualizationPage.tsx](../../frontend/src/pages/VisualizationPage.tsx) mounts a
single `VisualizationProvider` keyed by the active sheet id. Every other sheet
exists only as a stored `VisualizationStateSnapshot`
([sheet.ts](../../frontend/src/types/sheet.ts)). Query execution and chart
generation are hooks inside
[ChartArea.tsx](../../frontend/src/components/Visualization/ChartArea/ChartArea.tsx),
so "render sheet X" cannot be called without mounting the whole editor stack.
See [CONTEXTS.md](../../frontend/src/contexts/CONTEXTS.md) for the provider
hierarchy.

### What already helps

| Area | Fact |
|---|---|
| Data source | Shared by all sheets (`DataSourceContext`): one table, join or union. |
| Global filters | Session filters live in `DataSourceContext` and already apply to every sheet ([useGlobalFilters.ts](../../frontend/src/hooks/useGlobalFilters.ts)). |
| Sheet state | Each sheet is a complete snapshot; `UPDATE_SHEET_STATE` already addresses a sheet by id ([SheetContext.tsx](../../frontend/src/contexts/SheetContext.tsx)). |
| Render layer | Below `ChartArea`, only `MultiPlotGrid` and the top/left facet-label components touch the visualization context. `ChartRenderer`, `ObservablePlot`, tooltip and table are props-driven. |
| Legends | The legend components read no context at all. |
| Filter UI | `FilterPanel` is a pure view driven by props from `useFilterController`. Only `FilterFieldChip` dispatches to the visualization context directly. |
| Crosshair | Sync is scoped per grid through a context, not global. |
| Query abort | Chart queries pass their own abort signal, so parallel tiles do not cancel each other. |
| Saving | The backend stores a snapshot's configuration as an opaque dict ([snapshot.py](../../backend/routers/snapshot.py)), so adding dashboards needs no backend change. |
| Layout | `react-resizable-panels` is already a dependency and is used for the shell and the chart column. |

### What blocks

1. **Active-sheet coupling.** The chart path reads `activeSheet`
   (`ChartArea`, `useQueryExecution`, `useChartControlsProps`), and state sync
   writes through `updateActiveSheetState`
   ([useVisualizationState.ts](../../frontend/src/hooks/useVisualizationState.ts)).
   Several live sheets would all write to the active one.
2. **Query caches are keyed per table, not per sheet.**
   [filterTierManager.ts](../../frontend/src/services/filterTierManager.ts)
   keeps base-filter state per (database, table).
   [columnCacheManager.ts](../../frontend/src/services/columnCacheManager.ts)
   keeps one DuckDB table per (database, table, base-filter hash) and replaces
   the whole table on each write. With one live sheet this is fine. With live
   tiles that differ in filters or columns, they are expected to overwrite each
   other. This is inferred from the code and has not been reproduced.
3. **Chrome is baked into `ChartArea`.** Toolbar, legend split, debug drawer,
   fullscreen and per-sheet panel sizes (`SheetPanelLayout`) all live there.
4. **Global listeners.** Each chart instance registers window/document keyboard
   handlers (viewport keyboard, series highlight, Gantt measurement), the
   undo/redo shortcuts sit in `VisualizationPage`, and each provider owns a
   loading modal.
5. **Cold sheets.** The render cache
   ([sheetRenderCacheStore.ts](../../frontend/src/stores/sheetRenderCacheStore.ts))
   is filled only when a sheet unmounts, so sheets not visited in this session
   must run their queries.
6. **Filter metadata is per live sheet.** Value lists for filter controls are
   fetched by `useFilterMetadata` into the visualization context and are not
   persisted. A filter control shown outside its sheet's editor needs another
   home for that metadata.
7. **Sequential ClickHouse queries.** The connector guards its client with one
   lock per connection
   ([clickhouse_connector.py](../../backend/connectors/clickhouse_connector.py)),
   so tiles load one after another. This affects speed only.
8. **No view-only mode.** Nothing in the frontend distinguishes editing a sheet
   from viewing it.
9. **Two copies of a live sheet's state** (found 2026-11-30). A live sheet
   keeps its state in its own reducer and syncs it into the stored snapshot,
   overwriting the snapshot's copy. Code that writes stored snapshots from
   outside therefore reaches a live sheet only by also dispatching into its
   reducer. Moving a filter between global and sheet scope
   ([useGlobalFilters.ts](../../frontend/src/hooks/useGlobalFilters.ts)) writes
   every sheet's snapshot and then dispatches the same change into the one live
   reducer. With several live sheets, the others would overwrite the change on
   their next sync. Stage 5 has to settle which copy is authoritative for a
   tile.

---

## Options considered

| Option | Idea | Rough cost | Outcome |
|---|---|---|---|
| A. Mount N editors | One provider plus `ChartArea` per tile, chrome hidden | ~2 weeks | Rejected: every tile carries undo, drag-drop and filter-metadata fetching. |
| B. Headless sheet view | Extract "sheet snapshot in, query, grid, render out" with no context dependency; editor and dashboard both use it | ~3–4 weeks | **Chosen, in stages.** |
| C. Static tiles | Show each sheet's last cached render | ~1 week | Rejected: no live filtering, stale tiles. |

Costs are rough guesses made before any detailed planning.

---

## Decisions

| Date | Decision |
|---|---|
| 2026-11-29 | Track the effort in this file. |
| 2026-11-29 | Approach: option B (headless sheet view), delivered in stages. |
| 2026-11-29 | Interactivity in dashboard tiles: tooltips, zoom, and filtering across tiles. |
| 2026-11-29 | Add a Tableau-style **"Show filter"** option: a filter can be shown as a visible control next to the chart. It is a feature of sheets in its own right, and the dashboard builds on it. |
| 2026-11-29 | Layout: split, resizable panels that hold sheet content (`react-resizable-panels`, no new dependency). |
| 2026-11-29 | Several dashboards are supported, not just one. |
| 2026-11-29 | No dashboard-own filters. The existing sheet (local) and session (global) filters are sufficient. |
| 2026-11-30 | On a dashboard, shown filters are their own panel type, because a global filter belongs to no single tile. Legends stay inside their sheet's tile at first and can become movable later. |
| 2026-11-30 | A tile is a live view of its sheet. Changing a filter or zooming on a dashboard changes the sheet itself, so a sheet used in two dashboards shows the same state in both. |
| 2026-11-30 | A shown filter control applies immediately. It has no Apply button. The Properties panel keeps its draft-and-Apply behaviour. |
| 2026-11-30 | Frontend-only filtering is not a requirement. Filtering may do backend round trips; Henry often disables the browser cache. |
| 2026-11-30 | "Show filter" is built first, ahead of the refactoring stages, because it is useful without the dashboard. |
| 2026-11-30 | Shown filter controls sit to the right of the chart, stacked with the legends. |
| 2026-11-30 | Both sheet filters and global filters can be shown. "Shown" is stored per sheet, so each sheet decides whether to display a global filter. |
| 2026-11-30 | Shown filters reuse the existing discrete, continuous, datetime and measure controls. Compact variants may follow later. *(Superseded for discrete filters by the next entry.)* |
| 2026-11-30 | A shown **discrete** filter is a plain multi-select list of its values and nothing else. The panel's options (search, pattern mode, Respect other filters, select-all, invert) are not repeated in the card; they stay in the Filters panel. Continuous, datetime and measure cards keep the panel's control. |
| 2026-11-30 | No "(All)" row in the discrete card for now. It can be reconsidered later. |
| 2026-11-30 | Fix the stuck "Updating values…" spinner on global filters before stage 2. Done the same day, see [Found on the way](#found-on-the-way-not-fixed). |
| 2026-12-03 | The three issues found during stage 2 (Properties panel shrink, render cache never hits, console noise) are handled later and outside the dashboard effort. They are tracked in [todo.md](../../todo.md). |
| 2026-12-04 | Stage 5 plan agreed. A sheet view mounts its own `VisualizationProvider` (option A), so the pipeline stays context-bound; "context-free" in the stage title is dropped. A temporary dev-only page is used for the browser check and removed afterwards. A view shows the editor's facet-limit dialog until stage 6 decides otherwise. |
| 2026-12-03 | Stage 4 plan agreed. Global listeners that stay on while a chart is mounted (block 4) are scoped in stage 5, where several instances first exist. |
| 2026-12-03 | Stage 3 takes option C: dashboard tiles always query the backend (`forceRemote` forced on for tiles, through the existing executor). The shared caches stay as they are. A sheet-safe local cache for tiles can follow later as an optional stage. See [stage 3](#decision-option-c). |
| 2026-12-04 | Dashboard editing: each tile has a header with the sheet name and a menu (change sheet, split right, split below, remove). An empty tile offers the sheets not yet on this dashboard, and from stage 6b also a filter panel. Dragging sheet tabs onto a dashboard can follow later. |
| 2026-12-04 | Pan and zoom of the viewport belong to the tile and are not saved. Brush zoom keeps writing filters to the sheet. |
| 2026-12-04 | No view-only mode in stage 6. A shared link opens the workspace on the tab that was active when it was saved, which can be a dashboard. View-only becomes a later stage. |
| 2026-12-04 | Dashboard filter panels hold global filters only. The user picks which, and a new panel starts with all of them. A sheet's own filters always apply on its tile, shown or not: a change made in the sheet's editor is in effect on return to the dashboard. Whether a tile shows its sheet's own shown filters is still open (see the [stage 6b outline](#stage-6b-outline-shown-filter-panels)). |
| 2026-12-04 | A tile's header has Undo and Redo (of the tile's own changes), Reset zoom and Open in editor. Zoom out (2x) is not in stage 6. |
| 2026-12-04 | Stage 6 is split: 6a dashboards with sheet tiles, 6b shown-filter panels. View-only follows later. |
| 2026-12-04 | Stage 6a plan agreed: our own split tree (`Group`, `Panel`, `SplitHandle`), dashboards stored in `SheetContext`, implemented in one step. The layout test is kept. |
| 2026-12-04 | The rule "new tests for the backend only" is outdated: frontend tests are wanted too (Henry). Tests written from stage 6a on stay in the suite. |
| 2026-12-05 | A dashboard shows no cards for a sheet's own (local) filters: their controls stay in the sheet editor, and they still apply on the tile. Filter panels hold global filters only. Settles the open point of the [stage 6b outline](#stage-6b-outline-shown-filter-panels). |
| 2026-12-05 | The half-cut top tick label (6a) and the exclusion gap in `filtersToHashKey` (found planning 6b) go to `todo.md`, outside the dashboard effort. |
| 2026-12-05 | A dashboard filter panel always shows all global filters; there is no choice of cards. Supersedes "the user picks which, and a new panel starts with all of them" (2026-12-04). |
| 2026-12-05 | Tiles can be rearranged by dragging a tile onto another tile (docking with drop zones), not free floating. No menu or keyboard moves for now. Becomes stage 6c. |
| 2026-12-05 | Stage 6c plan agreed: dropping on a tile's center swaps the two tiles; bands along the dashboard's outer edges make a tile span the full width or height. |

### Consequences of these decisions

- **Brush zoom on a tile changes the sheet.** Brush zoom works by writing
  filters to the sheet, so it follows the "live view" decision. Pan/zoom of the
  viewport is view state that is not persisted today; whether a tile keeps its
  own viewport is still to be settled in the dashboard stage. *(Settled
  2026-12-04: the tile's own, not saved.)*
- **Immediate apply needs rate limiting.** A checkbox list should not fire one
  query per click, and a slider should commit on release. The plumbing for
  writing draft and applied together already exists for global filters
  (`setAndApplySessionFilterConfiguration`). The sheet reducer has
  `SET_AND_APPLY_FILTER_CONFIGURATION_SILENT`, which does not re-query, and
  `APPLY_FILTERS`, which re-queries but commits every pending draft, including
  edits still waiting in the Properties panel. Stage 1 chose the per-filter
  route: `applyFilterConfig` uses the silent action for one filter and then
  bumps the query version, so other pending drafts stay pending.
- **The cache stage has to be correct, not fast.** Since round trips are
  acceptable, the query-cache stage can take the simplest safe route. One
  candidate: dashboard tiles bypass the browser cache at first, using the
  existing per-sheet `forceRemote` optimization setting as the model.

---

## Open questions

The three stage 6 questions (dashboard editing, viewport per tile, view-only)
were answered on 2026-12-04; see [Decisions](#decisions).

- None. The stage 6c questions were answered on 2026-12-05.

---

## Stages

The order is agreed (2026-11-30). The content of each stage is not planned in
detail yet. Each stage should be mergeable on its own and leave the app working.

| # | Stage | Why | Status |
|---|---|---|---|
| 1 | "Show filter" in sheets: a filter can be shown as a visible control next to the chart and applies immediately | User-visible on its own; settles blocks 4 and 6 for filter controls | done, committed 2026-11-30 as `c0fa94b0`; see plan below |
| 2 | Explicit sheet identity: pass a sheet id through the chart path and write state back by id instead of "the active sheet" | Removes block 1; small | done, committed 2026-12-02 as `bc540d44`; see plan below |
| 3 | Sheet-safe query caches, with a test that runs two sheets on one table with different filters and columns | Removes block 2; has to be correct, not fast | decided 2026-12-03: option C (remote-only tiles), no code here; the rule moves into stage 5. A local cache for tiles (option A or B) is an optional later stage. See plan below |
| 4 | Split `ChartArea` into pipeline (query and chart generation) and chrome (toolbar, legend split, debug, fullscreen) | Removes block 3 | done, committed 2026-12-03 as `a09fb5a0`; see plan below |
| 5 | Headless sheet view: one stored sheet's chart outside the editor, with its own provider (decided 2026-12-04; originally "context-free pipeline"). Tiles query with `forceRemote` on (stage 3 decision) | The core of option B; removes blocks 5 and 8 | done, committed 2026-12-04 as `4ca102b4` (amended from `0c771eec`); see plan below |
| 6a | Dashboards with sheet tiles: data model and saving, tab entry, split-panel layout, tiles with header controls (split from stage 6 on 2026-12-04) | The feature itself, without filter panels | done, committed 2026-12-04 as `6caf3d65`; see plan below |
| 6b | Shown-filter panels on dashboards; tiles re-query when global filters change | Filtering across tiles | done, committed 2026-12-05 as `1d5f4e50`; see plan below |
| 6c | Rearranging tiles by dragging a tile onto another (docking), added 2026-12-05 | More layout freedom without free floating | implemented and verified 2026-12-05, not committed; see plan below |
| – | View-only mode for shared dashboard links | Left out of stage 6 on 2026-12-04 | later, not planned |
| 7 | User manual pages under `docs/` and updates to the frontend architecture docs | Keep docs current | agreed |

---

## Stage 1 plan: "Show filter" in sheets

**Status:** done; committed by Henry on 2026-11-30 as `c0fa94b0`

### Behaviour

- Each filter chip's options menu gets **Show filter** / **Hide filter**.
- A shown filter appears as a card in the column to the right of the chart,
  above the legends. The card has the field name and a hide button. A discrete
  filter is a plain list of values to tick; continuous, datetime and measure
  filters use the same control the chip shows when expanded. A discrete filter
  in pattern mode shows its pattern as text, with a pointer to the Filters
  panel.
- The column appears when there is a legend or a shown filter. Shown filters
  stay visible in table-rows mode and when the result is empty, so a filter that
  excludes everything can still be undone. They also stay visible in fullscreen.
- A change in a shown control applies to the chart without the Apply button. It
  commits only that filter; other edits pending in the Properties panel stay
  pending. Edits in the Properties panel keep their draft-and-Apply behaviour.
- "Shown" is stored per sheet, survives reload, snapshots and sheet duplication,
  and survives moving a filter between sheet and global scope. It is not part of
  undo/redo, like "Disable on this sheet".

### Design

| Piece | Change |
|---|---|
| State | `shownFilterIds: string[]` in `VisualizationState`, persisted through `SHEET_ONLY_STATE_KEYS`, mirroring `disabledFilterIds`. New action `TOGGLE_FILTER_SHOWN`. Pruned when a filter is really removed (`REMOVE_FILTER_CONFIGURATION`), kept on the silent removal used by scope promotion. |
| Shared control | The control body (type detection, the four controls and their config builders) moves out of `FilterFieldChip` into a new `FilterControl` component. The chip and the shown card both render it, so there is one implementation. |
| Discrete list | `FilterControl` has a `variant`. The chip uses `'full'` (`DiscreteFilterControl`); the card uses `'list'` (new `DiscreteValueList`: checkboxes in a fixed sorted order). Both build the config through the same handler. Sorting, display text and the toggle rule moved into `utils/filterValueKey.ts` so the two controls share them. |
| Per-filter apply | `useFilterController` gains `applyFilterConfig(fieldId, config)`: write draft and applied for one filter and re-query. It routes by scope through the existing `useFilterStoreDispatch` and skips when the config equals what is applied. The config is passed in, not read from the draft, so the call does not depend on a render having happened. |
| Rate limiting | The shown card writes the draft at once and schedules `applyFilterConfig` after 400 ms of quiet. Continuous filters apply without delay, because the slider and text fields already commit on release, blur or Enter. |
| Mount guard | `DateTimeRangeFilter` reports its value from an effect on mount. A shown card ignores changes until the user has touched it (pointer, key or input event) and ignores a change equal to the draft, so showing a filter or switching sheets never re-queries by itself. |
| Fullscreen | The datetime preset menu is portalled into the fullscreen element (`useFullscreenPortalTarget`), because a shown filter sits inside it. |
| Wiring | New `FilterControlsContext`, provided by `VisualizationPage` from the filter controller. The `ShownFilters` component reads it, so draft edits re-render the cards and not `ChartArea`. It carries the effective filter state plus edit, apply and hide; no value refetch, since the list never asks for one. The dashboard's filter panels can later provide the same context. |
| Placement | `ChartArea` renders `ShownFilters` at the top of the existing `LegendStack` and shows the side panel when there is a legend or a shown filter. |

### Known limits

- An edit made less than 400 ms before switching sheets is kept as a draft and
  shows as pending Apply on return.
- Removing a global filter prunes "shown" only on the current sheet. If the same
  field is later added as a filter again, other sheets that had it shown show it
  again.
- A discrete card lists the values the filter's metadata holds. When the column
  has too many values to list, that is a sample, and the card says so and points
  to the Filters panel. Selected values outside the listed ones are not shown,
  as in the panel.
- A discrete card has no select-all. Clearing or restoring a whole selection is
  done in the Filters panel.
- Changes to a global filter are not undoable. Undo snapshots cover sheet state
  only; this was already the case before this stage.

### Steps

| # | Step | Status |
|---|---|---|
| 1 | State, action, persistence, reducer pruning | done |
| 2 | Extract `FilterControl` from `FilterFieldChip` | done |
| 3 | `applyFilterConfig` and `toggleFilterShown` in the controller; `isSameFilterConfig` helper | done |
| 4 | Menu entry through `FilterPanel`, `FilterDropZone`, `FilterFieldChip` | done |
| 5 | `FilterControlsContext`, `ShownFilters`, `ChartArea` placement | done |
| 6 | Type-check, lint, existing frontend tests, browser check | done, see below |
| 7 | Docs: user manual, `Filters.md`, `CONTEXTS.md` | done |

### Verification (2026-11-30)

- `npx tsc --noEmit` and ESLint on the touched files: clean.
- Existing frontend tests for filters, contexts, the filter controller and the
  datetime control: 21 suites, 220 tests pass. Re-run after the change to a
  plain discrete list, with the value-key helpers included: 19 suites, 207
  tests pass (a different path selection, not fewer tests).
- Checked in the browser against the dev server with a small CSV:
  - Show and hide from the chip menu and from the card; stored with the sheet.
  - Showing a filter and returning to a sheet fire no extra query.
  - Discrete: two clicks 150 ms apart give one query; only that filter is
    committed, another pending draft stays pending; one undo reverts the batch.
  - Datetime: date edits and a preset apply with one query each.
  - Global filter: stays shown after promotion, shows the globe icon, applies
    from the card, is not shown on a new sheet.
  - Removing a shown filter prunes it. Cards stay in table-rows mode and on an
    empty result.
  - A short column scrolls; cards are not cut off.
  - After the change to a plain discrete list: the card holds only the value
    checkboxes and the hide button; unticking a value gives one query and keeps
    the list order; the applied config still carries `excludedValues` and
    `totalAvailableCount`; the Filters panel chip keeps its full control; a
    pattern filter shows its pattern as text in the card.
- **Not exercised in the browser:** real fullscreen, a disabled filter's card,
  continuous and measure controls in a card, a sampled (too many values) list.

### Files of stage 1

All under `frontend/src/` unless a full path is given.

| Area | Files |
|---|---|
| New components | `components/Visualization/Filters/ShownFilters.tsx` (+ `.module.css`), `FilterControl.tsx` (+ `.module.css`), `DiscreteValueList.tsx` |
| New context | `contexts/FilterControlsContext.tsx` |
| State and persistence | `contexts/VisualizationContext/types.ts`, `initialState.ts`, `persistedKeys.ts`, `reducers/filterReducer.ts`, `types/sheet.ts` |
| Controller and helpers | `hooks/useFilterController.ts`, `utils/scopedFilters.ts`, `utils/filterApplyPending.ts`, `utils/filterValueKey.ts` |
| Filters panel | `components/Visualization/Filters/FilterPanel.tsx`, `FilterDropZone.tsx`, `FilterFieldChip.tsx` (+ `.module.css`), `DiscreteFilterControl.tsx` |
| Placement and wiring | `components/Visualization/ChartArea/ChartArea.tsx`, `pages/VisualizationPage.tsx` |
| Fullscreen menu | `components/DateTime/DateTimeRangeFilter.tsx` |
| Developer docs | `components/Visualization/Filters/Filters.md`, `components/Visualization/Legend/Legend.md`, `contexts/CONTEXTS.md` |
| User manual | `docs/filtering/shown-filters.md`, `mkdocs.yml` |
| Tracking | `doc/plans/dashboard.md`, `todo.md` |

### Found on the way, not fixed

- **Stuck "Updating values…" on a global discrete filter after a sheet switch.**
  *Fixed 2026-11-30, after stage 1.* The cause was not quite the one first
  guessed. In [useFilterMetadata.ts](../../frontend/src/hooks/useFilterMetadata.ts)
  the auto-fetch effect records a signature per fetched field and skips fields
  it has already recorded. The development build runs React StrictMode, which
  runs every effect's cleanup once right after mount. On the new sheet's mount
  the hook starts a fetch for each filter, setting `loading: true`. The
  StrictMode cleanup aborts these fetches but kept the recorded signatures, so
  the re-run skipped every field whose metadata was already there. Sheet filter
  metadata starts empty and was fetched again. A global filter's metadata lives
  in `DataSourceContext`, so it was skipped and kept the flag of the aborted
  fetch. A production build mounts once and fetches every field, so by this
  analysis it was not affected (not checked in a production build).
  Two changes:
  - The unmount cleanup clears the recorded signatures along with aborting
    the fetches, so a re-mount fetches again.
  - A settled fetch removes only its own abort controller. Before, a fetch
    superseded by a newer one removed the newer one's controller by field id,
    so the newer fetch could no longer be cancelled, by the next fetch or on
    unmount. In development this happened on every sheet mount once the first
    change was in.

  Both were reproduced with a temporary hook test under StrictMode, which fails
  without the change and passes with it. The test was removed again, as new
  frontend tests are not added. In the dev server (headless browser, a global
  discrete filter, two sheets, seven switches) the spinner no longer sticks,
  and a filter change applied on one sheet carries to the other. A control run
  with the signature reset taken out of the served bundle stuck on every
  switch. Each switch now sends two `distinct-count` requests and one value
  query, and nothing while idle. Without the fix it sent one and none.
- **Empty date inputs for a new filter on a DATE column.** The default range was
  stored as `2026-01-01` (no time part) and the datetime control showed empty
  date fields until the range was edited. Seen in a shown card; the Filters
  panel uses the same control, but that was not checked there.

No backend change. Per the project guideline, new tests are written for the
backend only, so this stage adds none; existing frontend tests must keep
passing.

---

## Stage 2 plan: explicit sheet identity

**Status:** done; agreed and implemented on 2026-12-02 as designed below, no
deviations; committed by Henry the same day as `bc540d44`.

### Goal

A live sheet reads and writes its own sheet, addressed by id, never "the active
sheet". Afterwards, a second live sheet would keep its state, panel layout and
render cache apart from the first. Nothing changes for the user.

### Inventory (checked 2026-11-30)

Places inside a live sheet that read or write the active sheet:

| Where | What it does with the active sheet |
|---|---|
| [useVisualizationState.ts](../../frontend/src/hooks/useVisualizationState.ts) | The debounced sync writes the reducer state through `updateActiveSheetState`, and flushes through it on unmount. |
| [ChartArea.tsx](../../frontend/src/components/Visualization/ChartArea/ChartArea.tsx) | Uses `activeSheet.id` for the render cache save (`useSheetCacheSave`). Reads `activeSheet.panelLayout` (cell sizes, debug height, legend width) and writes it through `updateActiveSheetPanelLayout`. |
| [useQueryExecution.ts](../../frontend/src/components/Visualization/ChartArea/hooks/useQueryExecution.ts) | Uses `activeSheet.id` for the render cache lookup on mount. |
| [VisualizationPage.tsx](../../frontend/src/pages/VisualizationPage.tsx) (`VisualizationPageContent`) | Reads `activeSheet.panelLayout` for the shell's left and middle panels and writes it through `updateActiveSheetPanelLayout`. |

Block 1 also named `useChartControlsProps`. It only uses `resetWorkspace` and
needs no change.

These keep using the active sheet, because there "active" means the selected
tab: `App.tsx` (tab bar, sheet menu, export), `configurationService` (saves
`activeSheetId`), `VisualizationPage` choosing which sheet to mount, and
`UndoRedoProvider` (the editor's undo stacks; undo on a dashboard is left to
stage 6).

### Design

| Piece | Change |
|---|---|
| Provider | `VisualizationProvider` gets a `sheetId` prop and puts it in the context value. `VisualizationPage` passes the active sheet's id next to the existing `key`. The prop is optional: a provider without it is detached and writes to no sheet. Only tests render it that way, so they need no change. |
| Sheet actions | `SheetContext` gains `updateSheetState(id, state)` and `updateSheetPanelLayout(id, layout)`. They are stable callbacks over the existing `UPDATE_SHEET_STATE` and `UPDATE_SHEET_PANEL_LAYOUT` actions. `updateActiveSheetState` and `updateActiveSheetPanelLayout` are removed, since nothing uses them afterwards. |
| Binding hook | New `useBoundSheet()` in `hooks/useBoundSheet.ts`. It returns the provider's `sheetId`, that `Sheet`, and `updateState` and `updatePanelLayout` bound to the id. The four places in the inventory use it instead of `activeSheet`. |
| Docs | `CONTEXTS.md`: the provider's `sheetId` and the binding hook. |
| Tests | `ChartArea.test.tsx` mocks the sheet context and is the only test that does; its mock follows the new shape. No new tests. |

A side effect makes the sync more robust. Today the unmount flush writes to the
right sheet only because the old subtree unmounts in the same render that
changes the active id, so its effect still holds the old callback. With the id
bound, this no longer depends on render order.

### Expected blast radius

Six production files (`SheetContext.tsx`, `VisualizationProvider.tsx`,
`VisualizationPage.tsx`, `useVisualizationState.ts`, `ChartArea.tsx`,
`useQueryExecution.ts`), one new hook, `CONTEXTS.md` and one test mock. No
backend change.

### Verification

- Type-check through the TypeScript API, lint, and the existing frontend tests.
- A temporary test that mounts two providers for two sheets under one
  `SheetProvider`, changes each, and checks that each change lands in its own
  sheet. It is removed afterwards, like the one for the spinner fix.
- Browser check against the dev server: switching sheets keeps each sheet's
  chart, filters and panel sizes (left, middle, legend width, debug height),
  and returning to a sheet restores it from the render cache without a query.

### Not in this stage

- The query caches keyed per table (block 2): stage 3.
- Global listeners and the loading modal (block 4): stage 4 or 5.
- Writes into the snapshots of live sheets (block 9): stage 5.

### Verification (2026-12-02)

- `npx tsc --noEmit -p tsconfig.json`: exit 0, no errors. ESLint on the eight
  touched files: clean.
- Full frontend suite: 181 suites, 1814 tests pass. Jest printed "A worker
  process has failed to exit gracefully"; not checked whether that predates
  this stage.
- Temporary test (removed afterwards) under one `SheetProvider`, through the
  real `useVisualizationState` sync. Three cases pass:
  - Two live providers each write their own sheet's state and panel layout;
    a detached provider writes nothing.
  - With the debounce active, a pending edit is flushed into the sheet being
    left on a sheet switch.
  - A pending edit of a removed sheet lands nowhere.

  Control run: with the hook's writes pointed back at the active sheet, the
  first case fails (sheet B's change lands in sheet A). The flush case passes
  in the control too, as expected: today it works through render order.
- Browser check with Playwright against the dev server, run on the stage 2
  tree and on a baseline checkout of `8e754441`. Sheet 1: region × sales,
  color region, filter product, legend and debug view resized, Properties
  resized, Fields collapsed. Sheet 2: channel × units, default panels. Then
  three switches. Both trees give the same result, 19 of 26 checks, with
  identical request lists and panel sizes:
  - Pass: each sheet keeps its axes, filter, legend width (333 px) and Fields
    collapse state across switches; building sheet 2 leaves sheet 1's stored
    state untouched; sheet 2 never receives sheet 1's sizes.
  - Fail on both trees: the three issues under
    [Found during stage 2](#found-during-stage-2-not-fixed). None comes from
    this stage.

### Files of stage 2

All under `frontend/src/`.

| Area | Files |
|---|---|
| New hook | `hooks/useBoundSheet.ts` |
| Contexts | `contexts/SheetContext.tsx`, `contexts/VisualizationContext/VisualizationProvider.tsx` |
| Call sites | `hooks/useVisualizationState.ts`, `components/Visualization/ChartArea/ChartArea.tsx`, `components/Visualization/ChartArea/hooks/useQueryExecution.ts`, `pages/VisualizationPage.tsx` |
| Test mock | `components/Visualization/ChartArea/ChartArea.test.tsx` |
| Developer docs | `contexts/CONTEXTS.md` |
| Tracking | `doc/plans/dashboard.md` (repository root) |

### Found during stage 2, not fixed

All three show identically on `8e754441`, so they predate this stage. On
2026-12-03 Henry moved them out of the dashboard effort; they are tracked in
[todo.md](../../todo.md).

- **Properties panel shrinks when a sheet with a collapsed Fields panel is
  revisited.** Width 286 px, then 257, then 225 over two returns; the stored
  `middlePanelSize` drops from 18 to 14. Each step is about the Fields rail
  width, so the rail probably takes its space from Properties on mount, and
  the smaller size is then persisted. Not investigated further.
- **A revisit sends a chart query.** Each return to a sheet sends
  `POST /api/v1/data/query-arrow` (sheet 1 also sends a filter value `query`
  and two `distinct-count`, sheet 2 a `row-count`). The stage 2 plan expected
  a render-cache restore without a query; this matters for block 5 (cold
  sheets).
  *Cause confirmed 2026-12-02* from the dev logs of one browser run: the
  sheet render cache
  ([sheetRenderCacheStore.ts](../../frontend/src/stores/sheetRenderCacheStore.ts))
  misses on every revisit with "configHash mismatch" (`cached 25b55e68`,
  `expected 826402fe`). The two sides hash different configs:
  - `ChartArea` saves the entry on unmount under
    `computeFullConfigHash(createChartAffectingConfig(...))`, which includes
    color scheme, sizes, chart type, line variant and the other chart-only
    settings.
  - `useQueryExecution` looks it up on mount under
    `computeFullConfigHash(createQueryAffectingConfig(...))`. The chart-only
    settings are missing there, so the hash falls back to defaults and never
    matches.

  This cache is separate from the DuckDB browser cache. "Force remote query
  (skip DuckDB cache)" (`optimizationSettings.forceRemote`, on by default)
  turns off only the DuckDB cache. The render cache keeps the last result and
  chart grid per sheet in memory and does not read that setting. The run above
  was in remote-only mode (each query logged "Forced remote query (DuckDB
  cache disabled)"). Not proven: whether a matching hash alone would make the
  revisit query-free. No fix made.
- **Console noise on the visualization page.** An MUI warning that a
  `Tooltip` child (`AreaChartIcon`) cannot hold a ref, and three 404s for
  resources.

---

## Stage 3 plan: sheet-safe query caches

**Obsolete since Dec 28, 2026:** the DuckDB browser cache, the filter tiers and
the `forceRemote` setting were removed (see [local-cache.md](local-cache.md)).
Every query goes to the backend. The rest of this section is history.

**Status:** decided 2026-12-03: **option C**, remote-only tiles. No code in
this stage; its rule moves into stage 5 (see
[Decision](#decision-option-c)). The analysis below is kept as the starting
point for an optional later stage that gives tiles a local cache.

### Goal

Several live sheets on the same table can query at the same time, with
different filters and columns, and each gets the result it would get alone.
No sheet drops, replaces or reads another sheet's cached data. The single
editor behaves as before, apart from the cache lifetime in question 2.

### When the shared caches matter at all

Only for sheets that use the browser data cache, which means "Force remote
query (skip DuckDB cache)" is off. `forceRemote` is a per-sheet setting and
is **on by default** (`initialState.ts`), so a default sheet never touches
the caches below: `useQueryExecutor` sends it straight to the backend.
Specialized query modes and the unpivot path go to the backend as well.

### Inventory (checked 2026-12-03)

State that queries share across sheets. All of it is a module singleton.

| State | Where | Keyed by | What goes wrong with two live sheets |
|---|---|---|---|
| Last base filters per table | `filterTierManager.baseFilterStateByContext` | (database, table) | `queryDecisionEngine.decide` compares the request's filters with this one stored state. On a mismatch it drops **every** cached slice of the table and takes the state over. Two sheets with different filters drop each other's slice on every query, also while the other sheet is reading it. |
| Cached slices | `columnCacheManager` index plus DuckDB tables | (database, table, base-filter hash) | `cacheColumns` replaces the whole DuckDB table for a key. Two sheets with the same filters but different columns replace each other's slice. A replace or drop can land between the other sheet's decision and its local query. |
| Size threshold | `queryDecisionEngine.sizeThreshold` | none | `useQueryExecutor` sets it from the sheet's `optimizationSettings` in an effect. The preview `decide` call passes the sheet's own value, but the orchestrator's `decide` call uses the global one, so a tile can decide with another sheet's threshold. |
| Row counts | `queryDecisionEngine.rowCountCache` | (database, table, base-filter hash), 5 min | Nothing: the value depends on the filters only. No change. |
| DuckDB connection | `duckdbService` | one connection, no locking | Nothing once sheets stop sharing tables; each await lets another sheet's statement run in between. No change. |
| Render cache | `sheetRenderCacheStore` | sheet id (stage 2) | Nothing. Its hit problem is tracked outside the dashboard. |

Two facts that shape the design:

- **Every filter is a base filter today.** No caller passes a cache context
  to `filterTierManager` (`useQueryExecutor` and `decide` call
  `getBaseFiltersOnly` / `getRefinementFilters` without one), so the
  cache-aware "refinement" tier never runs and the local WHERE clause is
  always empty. A slice is therefore keyed by the full filter set.
- **`decide` runs twice per query and changes state both times**: once as a
  preview in `useQueryExecutor`, once in the orchestrator. Within one sheet
  this is harmless, because `queryInProgressRef` serializes its queries.

A local query that fails because its slice vanished does not show an error:
`useQueryExecutor` catches it and re-sends the query to the backend. So the
expected symptom is thrashing and extra backend round trips rather than wrong
charts. This is inferred from the code and has not been reproduced in a
browser; the stage's test reproduces it.

### Options

| Option | Idea | For | Against |
|---|---|---|---|
| **A. Sheet-scoped caches** (recommended) | Add the sheet id to the base-filter state and to the slice key. Each live sheet has its own slice and its own "last base filters", exactly as the single editor has today. | Same semantics as today, per sheet. No cross-sheet races, since a sheet's own queries are already serialized. Small, mechanical change; the test is direct. | Tiles on one table hold one slice each, up to the size threshold (5 M rows by default) per tile. |
| B. Content-addressed shared slices | Key slices by (database, table, filter hash) only, never drop other slices on a filter change, evict least recently used, serialize DuckDB access, mark sampled slices. | Tiles with equal filters share one slice. | New behaviour (eviction, locking) for the single editor as well; more to get right; bigger test surface. |
| C. Remote-only tiles | Dashboard tiles always query the backend, whatever the sheet's `forceRemote` says. Caches unchanged. | Smallest; correct by construction, since only the editor ever uses the caches. | Nothing to build until tiles exist (stage 5), so stage 3 would shrink to a rule for stage 5. Tiles of local-cache sheets lose local speed; ClickHouse runs their queries one after another (block 7). |

### Decision: option C

Henry chose option C on 2026-12-03.

- **The rule for stage 5:** a dashboard tile queries with `forceRemote` on,
  whatever its sheet's setting. It is one override in the optimization
  settings the tile hands to the existing executor (`useQueryExecutor`
  already sends `forceRemote` queries straight to the backend and touches no
  cache). Tiles must not get a separate fetch path; that would block a later
  move to A or B.
- **Why it is safe:** only one tab is mounted at a time, so the editor and a
  dashboard are never live together, and the editor is the only user of the
  shared caches. If tiles are ever edited in place, with the editor and tiles
  live together, A or B becomes necessary.
- **Moving to A or B later:** make the caches sheet-safe (the design below for
  A), remove the override, and replace stage 5's remote-only check with the
  two-sheet cache test below. C adds no work to that path.
- **Cost:** every tile query is a backend round trip, and ClickHouse runs them
  one after another (block 7). Accepted: "correct, not fast".

The design, verification and questions below belong to option A. They are
not planned work; they are kept for the optional later stage.

### Design (option A, not chosen)

| Piece | Change |
|---|---|
| Base-filter state | `filterTierManager`: the context key becomes (sheet, database, table). `hasBaseFilterChanged`, `updateBaseFilters` and `getBaseFilterHash` take the sheet id. `resetBaseFilterState(table, database)` without a sheet resets every sheet's state for that table (used by Refresh). New `resetSheet(sheetId)` drops one sheet's state. |
| Slice key | `columnCacheManager`: the cache key, and so the DuckDB table name, starts with the sheet id. `getCachedColumns`, `cacheColumns`, `getCacheTableName` and `invalidate` take it. `invalidateForTable(table, database, sheetId?)` drops one sheet's slices of the table when given a sheet, every sheet's otherwise. New `invalidateSheet(sheetId)`. |
| Decision | `queryDecisionEngine.decide`: the input gains `sheetId` and passes it on. On a base-filter change it drops only that sheet's slices of the table. |
| Orchestrator | `queryExecutionOrchestrator.execute`: the input gains `sheetId` and `sizeThreshold`; both `decide` and the cache calls use them. |
| Executor | `useQueryExecutor` gets a `sheetId` prop and passes it, with the sheet's size threshold, to the preview `decide` and the orchestrator. The global `setSizeThreshold` effect goes if nothing else needs it. |
| Sheet id | `useQueryExecution` passes the id it already has from `useBoundSheet` (stage 2). |
| Lifetime | When a sheet's provider unmounts, `useQueryExecution` drops that sheet's slices and base-filter state (question 2). |
| Refresh | `useChartActions.handleForceRefresh` keeps its meaning (the data changed on the server): every sheet's slices of the table go, and every sheet's base-filter state for it is reset. |
| Debug view | Unchanged; it lists all slices, now with the sheet id in the key. |
| Docs | Cache key and scope in `frontend/DUCKDB_WASM.md`, `frontend/README.md`, `doc/QUERY_OPTIMIZATION_INVENTORY.md` and the tier section of `Filters.md`. |

### Expected blast radius

Seven production files: `filterTierManager.ts`, `columnCacheManager.ts`,
`queryDecisionEngine.ts`, `queryExecutionOrchestrator.ts`,
`useQueryExecutor.ts`, `useQueryExecution.ts` and `useChartActions.ts`. The
existing tests of the first four follow the new signatures. One new test file
(question 3) and four docs. No backend change. The change is mechanical (one
id threaded through), so no refactoring step is needed first.

### Verification

- **The stage's test**: a services-level test with the real
  `filterTierManager`, `columnCacheManager`, `queryDecisionEngine` and
  orchestrator, and fakes for `apiService` and `duckdbService`. The DuckDB
  fake records registered and dropped tables and the table each local query
  reads; it does not run SQL, because DuckDB WASM does not run under jsdom.
  Two sheets on one table:
  1. Different filters and columns, one after the other: both slices
     survive, and a re-run of each is a cache hit on its own slice with no
     backend request.
  2. The same, with both queries started before either finishes: no sheet
     drops or replaces a slice the other is reading, and each result comes
     from its own slice.
  3. Equal filters, different columns: neither replaces the other's slice.
  4. Different size thresholds: each decision uses its own sheet's value.
  5. Unmount: dropping one sheet leaves the other's slices in place.
  6. Refresh: every sheet's slices of the table go.

  Control run: cases 1–4 should fail on the current code. That is recorded
  with the result.
- Type-check, lint, and the full frontend suite.
- Browser check in one editor with "Force remote query" off: chart, filter
  change, switching sheets and Refresh behave as before, and the Debug view
  shows the sheet id in the slice keys.

### Known limits

- Chart queries are not aborted when a sheet unmounts. A query still in
  flight can write a slice after its sheet has gone; it stays until that
  sheet's next unmount or a Refresh.

### Questions for Henry

Question 1 was answered with C on 2026-12-03. Questions 2 and 3 apply only to
A and stay open for the optional later stage. Question 4 was moved out of the
dashboard effort to [todo.md](../../todo.md), since with C no tile uses the
cache.

1. **Approach**: option A (recommended), B or C.
2. **Slice lifetime**: drop a sheet's slices when its provider unmounts
   (recommended: memory stays bounded by the live sheets), or keep them until
   the sheet is removed, Refresh or a workspace reset. Dropping means that
   returning to a local-cache sheet in the editor refetches its slice. Today
   that happens anyway whenever the other sheet has different filters.
3. **The test**: it is a frontend test, and the project rule puts new tests
   in the backend. Keep it permanently (recommended: it guards the
   isolation that stages 5 and 6 rely on), or remove it after the stage like
   the temporary tests of stages 1 and 2.
4. **Sampled slices** (found while planning, independent of sheets): a point
   chart above its point budget caches a *sampled* raw slice, and the cache
   has no note that it is sampled. A later aggregating view whose columns are
   a subset of it gets a cache hit and aggregates over the sample. Inferred
   from the code (`useQueryExecutor` copies `result_budget` to the raw slice;
   the cache-hit path does not check it), not reproduced. With option A this
   stays a single-sheet issue. Handle it outside the dashboard like the
   three above (recommended), or in this stage.

### Not in this stage

- The render cache's hit problem: tracked outside the dashboard.
- Making the refinement tier work, or removing it.
- Fetching only missing columns into an existing slice ("true incremental
  caching", a follow-up named in `columnCacheManager.ts`).
- Serializing ClickHouse queries per connection (block 7): speed only.
- Global listeners and the loading modal (block 4): stage 4 or 5.

---

## Stage 4 plan: split `ChartArea` into pipeline and chrome

**Status:** done; agreed and implemented on 2026-12-03 as designed, no
deviations; committed by Henry the same day as `a09fb5a0`. The question was
answered: global listeners are left to stage 5.

### Goal

Everything a dashboard tile needs from a sheet's chart, and nothing else, sits
behind one hook: query, chart generation, and the chart's own interactions
(tooltips, legend and tooltip filter actions, brush zoom, series highlight,
the table pager). `ChartArea` keeps only the editor's chrome around it. A pure
refactor: nothing changes for the user, and no context dependency is removed
yet (that is stage 5). Removes block 3.

### Inventory (checked 2026-12-03)

`ChartArea.tsx` (780 lines) today does three jobs.

| Job | Parts |
|---|---|
| **Pipeline**: what a tile needs | Effective filters (sheet plus session, minus disabled, with a stable identity), `useAdditionalFields`, `useDataProcessing`, `useTableRowsQuery`, `useQueryExecution`, the effective chart type and table mode, measured category tick sizes, `useViewportController`, line rebase state, `useChartGeneration`, `useFilterActions` (legend and tooltip filter actions), `useTableRowsFilterActions`, `useBrushZoom` with the combined zoom out and reset, `useRenderingTracking`, table pager wiring, series highlight state, legend visibility flags, the heatmap size-bar state, the memoized prop bags for `ChartRenderer`, the debug data, and the render-cache save. |
| **Per-sheet layout**: editor chrome | Legend width and debug height (read from and written to `panelLayout`), the user-dragged cell sizes (`cellSizes`, through `useCellSizeOverrides`). |
| **Editor chrome** | The fullscreen wrapper and `useFullscreen`; the debug drawer (`useDebugView`, `DebugPanel`, its split handle); the legend split handle; the toolbar (`useChartControlsProps`, `ChartControls`); `HeatmapSizeBar`; `FacetLimitDialog`, including undoing an axis drop when the user cancels (`axisDropFieldIdsRef`, `discardLastAction`); where `ShownFilters` sits. |

Context reads inside the pipeline, which stage 5 has to replace with inputs:
`VisualizationContext` (state, dispatch, start, complete and show operation),
`useChannels`, `DataSourceContext` (table, database, virtual table and
columns, session filters), `ConnectionContext` and `useBoundSheet` (both
inside `useQueryExecution`), `useRenderingCoordinator`, the loading store,
`useTablePageSize` (a global user setting), and undo points through
`useRecordUndoPoint` in the filter actions and brush zoom.

### Design

| Piece | Change |
|---|---|
| Pipeline hook | New `useChartPipeline()` in `ChartArea/useChartPipeline.ts`. It takes the container element ref (series highlight dims marks inside it) and returns grouped outputs: the props for `ChartRenderer` except cell sizes; the legend data (flags, fields, filter actions, highlight setter); the toolbar inputs (zoom out and reset, whether zoom is active, rebase state, table-rows data); the facet-limit warning with proceed and cancel; the heatmap size-bar state; and the debug data. All context reads sit at its top, in one place. It imports its parts through the same modules `ChartArea` uses today, so `ChartArea.test.tsx` keeps its mocks. |
| Legends | New `ChartLegends` in `Legend/ChartLegends.tsx`: the color, background, shape and line-style legend panels, fed by the pipeline's legend data. `ShownFilters` stays outside it, because on a dashboard shown filters are their own panel type (decision of 2026-11-30). |
| `ChartArea` | Calls the pipeline and keeps the chrome listed above: `<LegendStack><ShownFilters /><ChartLegends /></LegendStack>` in the resizable legend panel, the cell-size store and overrides, the toolbar, the debug drawer, fullscreen, the heatmap size bar and the facet-limit dialog with its axis-drop undo. Its file and export stay, so `ChartPanel` is unchanged. |
| Docs | `ChartArea.md`: module structure, the pipeline hook and the context reads stage 5 replaces. `Legend.md`: `ChartLegends`. |

Decided here, no question needed:

- **Render-cache save** goes into the pipeline: a tile renders the same sheet
  and should leave the same cache entry (block 5).
- **Viewport (pan and zoom) and line rebase** are pipeline state, one per
  instance. A tile therefore gets its own viewport by default; open question 2
  for stage 6 can still move it to the sheet.
- **Cell sizes** stay with the editor chrome. Whether a tile honours a
  user-dragged cell size is for stage 6.
- **Facet-limit warning**: the pipeline exposes it; the editor shows the
  dialog. How a tile reacts is for stage 6.
- **Undo points** from filter actions and brush zoom stay as they are. Undo on
  a dashboard is left to stage 6 (as in the stage 2 plan).

### Expected blast radius

Two new files (`useChartPipeline.ts`, `ChartLegends.tsx`), one changed
production file (`ChartArea.tsx`, which shrinks to the chrome) and two docs.
`ChartArea.test.tsx` changes only if one of its mocks has to follow a moved
import. No backend change.

### Verification

- Type-check, lint, and the full frontend suite; `ChartArea.test.tsx` must
  pass unchanged or with mock paths only.
- Browser check, run on the stage 4 tree and on `bc540d44` and compared, as in
  stage 2. A sheet with color, shape and a shown filter: legends and the shown
  filter in the side column, a legend click filters, a tooltip filter action,
  a brush zoom with zoom out and reset, series highlight on legend click, the
  table-rows view, the heatmap size bar, the debug drawer, and
  legend width and debug height surviving a sheet switch. The same requests
  and DOM on both trees count as a pass.

### Question for Henry

1. **Global listeners (block 4).** Several chart parts register listeners on
   `window` or `document` for as long as the chart is mounted: viewport
   keyboard (`useViewportKeyboard`), series highlight and Gantt measurement
   (`keydown`), and the tooltip listeners. With several tiles, one key press
   reaches every tile. Leave this to stage 5, where several instances first
   exist and the fix can be tested against them (recommended), or scope the
   listeners in stage 4. The loading modal (also block 4) stays with the
   editor either way, since the pipeline only calls start and complete
   operation.

### Not in this stage

- Removing the pipeline's context dependencies: stage 5.
- Tiles, dashboard layout and the tile-side decisions above: stage 6.
- The render cache's hit problem: tracked outside the dashboard.

### Verification (2026-12-03)

- `npx tsc --noEmit -p tsconfig.json`: exit 0, no errors. ESLint on the three
  changed and new files: clean.
- Full frontend suite: 181 suites, 1814 tests pass. `ChartArea.test.tsx`
  passes unchanged; its mocks still apply, because the pipeline imports its
  parts through the same modules.
- Browser check with Playwright on the stage 4 tree and on a baseline checkout
  of `bc540d44`, compared step by step: 14 steps, all identical in bar count,
  dimmed bars, series-highlight state, legend labels and width, shown-filter
  card, filter zone, data table, debug drawer and API request counts; stored
  sheets identical; 8 console errors on both (the known noise). The steps, with
  what each produced:
  - setup: region × sales, color region, product filter shown (4 bars);
  - legend "Keep only" North (1 bar), then undo (4);
  - series highlight on East (3 of 4 bars dimmed), Escape clears it;
  - brush zoom with Ctrl+drag over half the plot (2 bars, a region zoom
    filter), then Reset zoom (4);
  - tooltip pinned on a bar, "Exclude" (3 bars), then undo (4);
  - Show Data Table (table, no legend column), Show Chart;
  - debug drawer opened, debug and legend resized by keyboard, a second sheet
    built, back on sheet 1: legend width 252 px and debug height 332 px kept.
- **Not exercised in the browser:** the heatmap size bar and the facet-limit
  dialog (both covered by `ChartArea.test.tsx`), fullscreen, the shape,
  line-style and background legends, the rebase toggle, dragging cell sizes,
  and the table pager.

### Files of stage 4

All under `frontend/src/components/Visualization/`.

| Area | Files |
|---|---|
| New pipeline hook | `ChartArea/useChartPipeline.ts` |
| New legends component | `Legend/ChartLegends.tsx` |
| Chrome | `ChartArea/ChartArea.tsx` |
| Developer docs | `ChartArea/ChartArea.md`, `Legend/Legend.md` |
| Tracking | `doc/plans/dashboard.md`, `todo.md` (repository root) |

---

## Stage 5 plan: headless sheet view

**Status:** done; agreed and implemented on 2026-12-04 as designed, no
deviations; committed by Henry the same day as `0c771eec`, then amended to
`4ca102b4` (the amendment adds only this file's handoff edits). Answers:
option A (one provider per view); a temporary dev-only page for the browser
check, removed afterwards; the editor's facet-limit dialog in a view for now.

### Goal

A `SheetView` that renders one stored sheet's chart outside the editor: live,
with tooltips, legend and tooltip filter actions, brush zoom and series
highlight, but no shelves, panels, toolbar or debug drawer. Several can be
mounted at once. Each queries the backend (the stage 3 rule), writes its
changes back into its own sheet, and does not disturb the others. Nothing
uses it yet; the dashboard does in stage 6. Removes blocks 5 and 8; settles
the rest of block 4 and the rule for block 9.

### Findings (checked 2026-12-03)

- **A freshly mounted chart does not query by itself.** `useQueryExecution`
  runs only when `queryVersion` moves past the value it had on mount. In the
  editor, `useMetadataOperations` dispatches `FORCE_QUERY_REFRESH` once per
  mount, when the table, its fields and the connection are there. A view
  needs that trigger, but not the rest of the hook, which fetches metadata.
- **The state sync lives in `useVisualizationState`**, next to metadata
  fetching, filter metadata and value lists that only the editor needs. A view
  needs only the sync, so that a legend filter or brush zoom on a view lands in
  its sheet (the "live view" decision).
- **Contexts below the renderer**: `MultiPlotGrid`, the top and left facet
  labels and `BarSortControl` read and dispatch the visualization context
  (label styles, bar sort). Everything else below `ChartRenderer` takes props
  or a media query (`useTabletUi`).
- **Undo needs a provider**: `useUndoRedo` throws without an
  `UndoRedoProvider`, and the pipeline records undo points (filter actions,
  brush zoom). The provider keeps its stacks in its own state, so a view with
  its own provider gets a local stack (at most 50 entries) that nothing undoes
  yet. Undo on a dashboard is left to stage 6.
- **Filter metadata** is read by the pipeline only for "Zoom out (2x)", which
  sits in the toolbar. A view has no toolbar, so it needs no filter metadata.
- **Loading**: the loading modal is rendered by the editor page, not by the
  provider. In a view nobody renders it, so a long query shows nothing unless
  the view shows its own indicator.
- **Always-on listeners (block 4):**

  | Listener | With several views |
  |---|---|
  | Viewport keyboard (`useViewportKeyboard`, W/A/S/D/R on `window`) | Already acts only while the pointer is over its own grid (`mouseenter`/`mouseleave`). Harmless. |
  | Wheel zoom (`useViewportGestures`) | One module-wide hovered cell; listeners attach only while a cell is hovered. Harmless. |
  | Escape in series highlight and Gantt measurement (`document` keydown) | Registered only while active; each clears only its own highlight or measurement. Harmless. |
  | Tooltip (`addTooltipListeners`: `document` click, scroll, keydown, mousemove; `window` blur; per plot) | Each hides or unpins only its own tooltip. Harmless. |
  | **Series-highlight stylesheet** (`useSeriesHighlight`) | **Bug.** Its rules use `[data-series-hl]`, which matches every highlighted chart on the page. Two views highlighting different categories apply each other's rules, so marks that should be dimmed stay visible. |

### Options

| Option | Idea | For | Against |
|---|---|---|---|
| **A. One provider per view** (recommended) | `SheetView` mounts its own `VisualizationProvider` (with the `sheetId` of stage 2) and `UndoRedoProvider`, and uses `useChartPipeline` as is. | The pipeline and everything below it work unchanged. The provider is simply the view's state container. The original reason to reject "mount N editors" (each tile carrying undo, drag and drop, and filter-metadata fetching) no longer applies: after stages 2 and 4 a view needs only the provider, the pipeline, the sync and the first-query trigger. | The pipeline stays context-bound; the stage table's word "context-free" would be dropped. |
| B. Context-free pipeline | Turn the pipeline's context reads into inputs and give `MultiPlotGrid`, the facet labels and `BarSortControl` props instead of the context. | Literal reading of the stage. | A view still needs a reducer for its query state and its edits, which is what `VisualizationProvider` already is. Much more change for the same result. |

The rest of this plan describes option A.

### Design (option A)

| Piece | Change |
|---|---|
| Sheet view | New `SheetView` in `components/Visualization/SheetView/SheetView.tsx`, with a `sheetId` prop. It reads that sheet from `SheetContext` and mounts `UndoRedoProvider` and `VisualizationProvider` for it (keyed by the id), then a body that renders `ChartRenderer` and `ChartLegends` side by side with a fixed legend width: no panel persistence, toolbar, debug drawer, fullscreen or shown-filter cards. |
| Remote only | `useChartPipeline` gains an option `{ forceRemote?: boolean }`. When set, it hands `{ ...optimizationSettings, forceRemote: true }` to the query hooks. The view sets it; the sheet's stored setting is never changed. The editor passes nothing. |
| State sync | The debounced sync moves out of `useVisualizationState` into `useSheetStateSync` (`hooks/useSheetStateSync.ts`), unchanged. The editor and the view both call it. |
| First query | The once-per-mount `FORCE_QUERY_REFRESH` moves out of `useMetadataOperations` into `useInitialQuery` (`hooks/useInitialQuery.ts`), unchanged. The editor and the view both call it. |
| Loading | The view shows a small spinner over its chart while its own query or rendering runs (its loading store). |
| Facet limit | Question 3. |
| Series highlight | Each instance stamps its container with its own id (`data-series-hl="<id>"`) and scopes its rules to it. |
| Block 9 rule | While a view is mounted, its reducer is the authoritative copy of the sheet. Anything outside it that changes the sheet has to dispatch into it. Stage 5 has no such writer while views are mounted: scope changes ("mark as global") live in the editor's Filters panel, and only one tab is mounted at a time. Stage 6 needs a way for shown-filter panels to reach a view's dispatch, and its data model must not show the same sheet twice at once. |
| Docs | `CONTEXTS.md` (the view's provider tree, the block 9 rule), `ChartArea.md` (the `forceRemote` option), `hooks/HOOKS.md` (the two moved hooks). |

### Expected blast radius

Three new files (`SheetView.tsx`, `useSheetStateSync.ts`, `useInitialQuery.ts`),
four changed production files (`useChartPipeline.ts`,
`useVisualizationState.ts`, `useMetadataOperations.ts`,
`useSeriesHighlight.ts`), three docs, and the harness of question 2. No
backend change.

### Verification

- Type-check, lint, and the full frontend suite.
- Browser check through the harness (question 2), with two sheets on one table,
  one of them with "Force remote query" switched off:
  - Both views render and send their own `query-arrow` on mount; the sheet with
    the local cache switched off still queries remotely, and its stored
    setting stays off.
  - A legend "Keep only" on view 1 filters only view 1 and lands in sheet 1's
    stored state; view 2 is untouched.
  - Series highlight on both views with different categories: each dims only
    its own marks.
  - A viewport key (W) pans or zooms only the hovered view.
  - Back in the editor, sheet 1 shows the filter set on its view.
- The editor itself behaves as before: the stage 4 comparison script, run
  against the previous commit, stays identical.

### Questions for Henry (stage 5)

1. **Approach**: one provider per view (A, recommended), or a context-free
   pipeline (B).
2. **How to check the view before the dashboard exists**: a temporary
   dev-only page that shows every sheet as a `SheetView` side by side, used for
   the browser check and removed afterwards (recommended); the same page kept
   until stage 6 replaces it; or no page, with the view first checked in
   stage 6.
3. **Facet limit in a view**: when a view's chart exceeds the render-cost
   limit, show the same proceed/cancel dialog as the editor (recommended for
   now; stage 6 can change it), draw it anyway, or show a short message in the
   view instead of the chart.

### Not in this stage

- The dashboard itself: data model, tab, layout, tiles, shown-filter panels
  (stage 6).
- Undo on a dashboard, a view's own toolbar (zoom out, reset), cell sizes and
  pan/zoom ownership on tiles (stage 6).
- The render cache's hit problem: tracked outside the dashboard.

### Verification (2026-12-04)

- `npx tsc --noEmit -p tsconfig.json`: exit 0, no errors. ESLint on the seven
  changed and new files: clean. Full frontend suite: 181 suites, 1814 tests
  pass. All three re-run on the final tree, after the temporary page was
  removed.
- Browser check through the temporary `/sheet-views` page (removed
  afterwards; `App.tsx` is unchanged). Sheet 1: region × sales, color region.
  Sheet 2: channel × units, color region, with "Force remote query" switched
  off.
  - **Control:** in the editor, sheet 2 then sent `row-count` and a raw slice
    (`force_raw_rows`), so the browser-cache path was active.
  - **Remote only:** on the page, each view sent its own aggregated
    `query-arrow` on mount (region × sales, channel+region × units), with no
    raw slice and no `row-count`. Sheet 2's stored setting stayed off.
  - **Series highlight:** East on view 1 and West on view 2 dimmed 3 of 4 bars
    in view 1 and 6 of 8 in view 2; Escape cleared both. Control run with the
    old `useSeriesHighlight.ts` restored temporarily: 2 of 4 and 4 of 8, so
    each view's rules leaked into the other. The fixed file was put back.
  - **Writes stay in their sheet:** "Keep only" North on view 1 left 1 bar
    there; view 2 kept its 8. Stored: sheet 1 has the region filter, sheet 2
    none. Back in the editor, sheet 1 shows "region (1 selected)" and 1 bar.
  - **Inconclusive:** W and R over view 1 changed neither view's axis, so the
    check says nothing about viewport keys; the evidence there is the code's
    hover gate.
  - Console: only the known kinds (the Tooltip ref warning and 404s).
- Editor regression: the stage 4 comparison script on this tree and on
  `a09fb5a0`: all 14 steps and the stored sheets identical; 8 console errors
  on both.
- **Seen, for stage 6:** in a 420 px box, a view's chart used only about two
  thirds of the height. Tile sizing is stage 6 work.

### Files of stage 5

All under `frontend/src/`.

| Area | Files |
|---|---|
| New view | `components/Visualization/SheetView/SheetView.tsx` (+ `.module.css`) |
| Moved hooks | `hooks/useSheetStateSync.ts` (from `useVisualizationState.ts`), `hooks/useInitialQuery.ts` (from `useMetadataOperations.ts`) |
| Changed | `hooks/useVisualizationState.ts`, `hooks/useMetadataOperations.ts`, `components/Visualization/ChartArea/useChartPipeline.ts` (`forceRemote` option), `components/Visualization/ChartArea/hooks/useSeriesHighlight.ts` (scoped stylesheet) |
| Developer docs | `contexts/CONTEXTS.md`, `components/Visualization/ChartArea/ChartArea.md`, `hooks/HOOKS.md` |
| Tracking | `doc/plans/dashboard.md` (repository root) |

---

## Stage 6a plan: dashboards with sheet tiles

**Status:** done; agreed and implemented on 2026-12-04. Answers: our own split
tree; stored in `SheetContext`; the layout test is kept; one step. Committed
and pushed by Henry the same day as `6caf3d65`. Deviations from the design
below:

- `UPDATE_DASHBOARD_LAYOUT` carries an operation (`DashboardLayoutOp`: split,
  remove, set sheet, set sizes), not a new root. The reducer applies it to the
  latest tree, so several changes made before a re-render (several groups
  saving their sizes after one window resize) do not overwrite each other.
- Sizes are saved from the group's `onLayoutChanged` by comparing with the
  stored sizes, not by the library's "user interaction" flag: `SplitHandle`
  resizes through the imperative API, which the library does not count as user
  interaction.
- The chart area of a `SheetView` got the editor's 8 px padding, because the
  top tick label was cut off right under the tile header.
- The two-thirds height seen in stage 5 does not occur in tiles, so there was
  nothing to fix (see the verification below).

### Goal

Several dashboards can exist next to the sheets. A dashboard is a tab in the
bottom bar. Its page is split into resizable tiles, and each tile shows one
sheet live through a `SheetView`. Tiles are filled and split from a menu in
the tile header, which also has Undo, Redo, Reset zoom and Open in editor.
Dashboards are saved with the sheets: in the browser, in exported files and in
server snapshots. Shown-filter panels are stage 6b.

### Findings (checked 2026-12-04)

- **Table metadata is loaded by the editor only.** `useMetadataOperations`,
  called from `useVisualizationState`, fetches the table's columns (and, for a
  union, the virtual table) into `DataSourceContext`. A tile's first query
  waits for these columns (`useInitialQuery`). So a dashboard opened before any
  editor has mounted, from a loaded file or a shared link, would never query.
  The hook reads no context itself. Into the sheet reducer it dispatches only
  `VALIDATE_ALL_FIELDS`, `FORCE_QUERY_REFRESH` and
  `TABLE_JOINS_UNIONS_MODIFIED`, which a dashboard can drop: tiles run their
  own first query, and the editor already skips field validation when it
  mounts with metadata loaded (the sheet-switch path).
- **Applying a global filter re-queries only the live sheet.** A chart
  re-queries only when its `queryVersion` moves (`useQueryExecution`).
  Applying or removing a global filter bumps it only in the one live reducer
  (`useFilterController.applyFilterConfig`,
  `useGlobalFilters.removeGlobalFilter`). In 6a nothing on a dashboard changes
  a global filter: legend and tooltip filter actions and brush zoom write sheet
  filters only (`useFilterActions`). It matters from 6b, when filter panels
  exist.
- **Undo.** Each `SheetView` already mounts its own `UndoRedoProvider`, and its
  filter actions and brush zoom record into it. The editor applies undo through
  `useChartActions` (`handleUndo`, `handleRedo`, with `getUndoableSnapshot` from
  the visualization context); a tile can call it the same way. Leaving a tab
  unmounts its page, so a tile's history does not survive a tab switch. The
  editor's history already does not survive a visit to Data Sources.
- **Reset zoom** is already a pipeline output (`toolbar.onZoomReset`,
  `toolbar.hasActiveZoomFilters`).
- **Saving.** `SavedConfiguration` holds `sheets`, `activeSheetId` and
  `nextSheetNumber`. Validation accepts any `1.x` version and ignores unknown
  fields, so a file with dashboards still loads in an older build, which
  drops them. The backend stores a snapshot's configuration as an opaque dict.
  The browser keeps `{ sheets }` under `data-slicer-sheets`; the active sheet
  is not stored there, so a reload opens the first sheet.
- **Layout pieces.** The app's one resize handle is `SplitHandle`
  (`components/Layout/`). It owns the drag gesture and leaves sizing to
  `react-resizable-panels` groups (`Group`, `Panel`, `onLayoutChanged`). The
  installed version (4.24.3) also has a `Workspace` component: a docking
  layout of tabsets, with drag to rearrange, maximize, and drops from outside.
  See question 1.
- **Cell sizes.** `SheetView` keeps cell-size overrides in local state, so a
  tile already ignores cell sizes dragged in the editor.
- **Tile sizing.** In the stage 5 check, a view's chart used about two thirds
  of a 420 px box. The cause is not known yet.

### Design

| Piece | Change |
|---|---|
| Data model | New `types/dashboard.ts`: `Dashboard { id, name, root, createdAt, lastModified }`. `root` is a split tree. A split is `{ type: 'split', id, orientation, children, sizes }`, with sizes in percent, one per child; `horizontal` puts the children side by side. A tile is `{ type: 'tile', id, sheetId }`, where a null `sheetId` is an empty tile. Stage 6b adds a filter-panel node. |
| Layout helpers | New `utils/dashboardLayout.ts`, pure functions: split a tile (a new empty tile to the right or below; it joins the parent split when that has the same orientation, so the tree stays flat), remove a tile (a split left with one child is replaced by it; removing the last tile leaves one empty tile), set a tile's sheet, set a split's sizes, empty the tiles of a removed sheet, list the sheets of a layout, and sanitize a loaded layout (tiles of unknown or repeated sheets become empty). |
| Store | `SheetManagerState` gains `dashboards`, `activeDashboardId` (null while a sheet or Data Sources is shown) and `nextDashboardNumber`. New actions: `ADD_DASHBOARD` ("Dashboard N" with one empty tile; becomes active), `REMOVE_DASHBOARD`, `RENAME_DASHBOARD`, `SET_ACTIVE_DASHBOARD`, `UPDATE_DASHBOARD_LAYOUT` (id and new root) and `LOAD_DASHBOARDS`. `SET_ACTIVE_SHEET`, `ADD_SHEET` and `DUPLICATE_SHEET` clear `activeDashboardId`; `REMOVE_SHEET` empties that sheet's tiles; `RESET_WORKSPACE` drops all dashboards. `SheetContext` exposes matching callbacks. See question 2. |
| Browser storage | `data-slicer-sheets` holds `{ sheets, dashboards }`; an entry without dashboards loads as before. The active dashboard is not stored, like the active sheet. |
| Saved configuration | `SavedConfiguration` gains optional `dashboards` and `activeDashboardId`. `exportConfiguration` writes them, `validateConfiguration` checks their shape, and `App.tsx` dispatches `LOAD_DASHBOARDS` after `LOAD_SHEETS` when a configuration is loaded. `CURRENT_VERSION` goes to `1.1.0`. The configuration compared for "unsaved changes" then includes the dashboards, so a layout change marks an open snapshot as modified. |
| Tabs | `App.tsx` and `useSheetManagement.ts`: dashboard tabs follow the sheet tabs, with a dashboard icon. Their tab value is the dashboard id; the selected tab is the active dashboard, else the active sheet. The tab menu offers Rename and Delete for a dashboard. The "+" button opens a menu with "New sheet" and "New dashboard". |
| Page | `/visualize` renders the new `DashboardPage` while a dashboard is active and `VisualizationPage` otherwise; both get the file menu. `DashboardPage` (`pages/DashboardPage.tsx`) has a thin top bar with `AppBrandHeader` and the file menu, and the layout below. It runs `useMetadataOperations` with no axis fields and a dispatch that drops sheet actions, so a dashboard opened first still loads the table's columns. |
| Layout | New `components/Dashboard/DashboardLayout.tsx` renders the tree: a split as a `Group` of `Panel`s with a `SplitHandle` between neighbours, saving its sizes from `onLayoutChanged` after a user resize; a tile as a `DashboardTile`. |
| Tile | New `components/Dashboard/DashboardTile.tsx`. An empty tile lists the sheets not yet on this dashboard. A sheet tile is a `SheetView` with a one-line header: the sheet name; Undo, Redo, Reset zoom (enabled while zoom filters are active) and Open in editor; and a menu with Change sheet (again only sheets not yet on this dashboard), Split right, Split below and Remove. Open in editor makes the sheet active, which shows its editor. |
| Sheet view | `SheetView` gains an optional `header` render prop. It is rendered inside the view's providers and receives the view's controls: whether undo and redo are possible, undo and redo (`useChartActions` on the view's own stack), whether zoom filters are active, and reset zoom (the pipeline's toolbar output). The chart fills the space below the header; the cause of the two-thirds height is found and fixed here. |
| Docs | New `components/Dashboard/Dashboard.md`: data model, layout, tiles and the rules below. `CONTEXTS.md`: dashboards in `SheetContext` and a dashboard's provider tree. The user manual follows in stage 7. |

Decided here, for review with the plan:

- **One live view per sheet.** The pickers offer only sheets not yet on the
  dashboard, and loading sanitizes repeated sheets. Several dashboards may
  show the same sheet, because only one tab is mounted at a time.
- **No keyboard undo on a dashboard.** Ctrl+Z stays with the editor; tiles have
  buttons. Which tile a shortcut should act on can be settled later.
- **No layout undo.** Splitting, removing a tile and changing its sheet are not
  undoable. Removing a tile loses nothing of the sheet.
- **Facet limit:** a tile keeps the editor's dialog, as in stage 5.
- **Remote only:** tiles keep querying the backend (stage 3).
- **Viewport:** each tile has its own, not saved (decision of 2026-12-04; so
  since stage 4).

### Expected blast radius

Seven new files: `types/dashboard.ts`, `utils/dashboardLayout.ts`,
`pages/DashboardPage.tsx`, `components/Dashboard/DashboardLayout.tsx`,
`DashboardTile.tsx`, a CSS module and `Dashboard.md`. Ten changed files:
`types/index.ts`, `types/sheet.ts`, `types/savedConfig.ts`,
`contexts/SheetContext.tsx`, `services/configurationService.ts`, `App.tsx`,
`hooks/useSheetManagement.ts`, `SheetView.tsx` and its CSS module, and
`CONTEXTS.md`. Existing tests that build a sheet state or a configuration
(`configurationService.test.ts`, `App.test.tsx`, context mocks) may need the
new fields. No backend change. This is a new feature rather than a refactor,
so no refactoring step comes first; question 4 offers cutting it in two.

### Verification

- Type-check, lint, and the full frontend suite.
- A test of the layout helpers and the new reducer actions, kept in the suite
  (question 3).
- Browser check with Playwright against the dev server, two sheets on one
  table:
  1. "+", then "New dashboard": a tab appears with one empty tile listing both
     sheets.
  2. Sheet 1 in the tile, Split right, sheet 2 in the new tile, Split below on
     sheet 2: the pickers no longer offer sheets 1 and 2, and each tile sends
     its own `query-arrow`.
  3. Resize a split by keyboard, switch to a sheet and back: layout and sizes
     are kept. Reload: the dashboard tab and its layout are back.
  4. Legend "Keep only" on tile 1 leaves one bar; Undo in its header restores
     it, Redo repeats it. Tile 2 is untouched.
  5. Brush zoom on tile 2 enables Reset zoom, which removes the zoom.
  6. Open in editor on tile 1: the editor shows sheet 1 with the filter set on
     the tile.
  7. Export to a file with the dashboard active, reset the workspace, load the
     file: it opens on the dashboard and the tiles query, with the columns
     loaded by the dashboard.
  8. Delete sheet 2 from its tab menu: its tile becomes an empty picker. Rename
     and delete the dashboard.
  9. Tile sizing: a tile's chart fills its box below the header.
- The editor behaves as before: the stage 4 comparison script against
  `4ca102b4`.

### Questions for Henry (stage 6a)

1. **Layout engine.** Our own split tree built from `Group`, `Panel` and the
   app's `SplitHandle` (recommended: the same resize look and behaviour as the
   rest of the app, a small model we own, and the tile header can sit inside
   the view's providers). Or the library's `Workspace`: moving tiles by drag,
   maximize and drops from the tab bar come with it, but it brings its own tab
   headers, separators and drag gestures; its model is uncontrolled and has to
   be kept in step with the sheet store; and the header it renders sits outside
   the view's providers, so undo and reset zoom need extra wiring.
2. **Where dashboards are stored.** In `SheetContext` next to the sheets
   (recommended: tab selection and sheet removal stay in one reducer and one
   storage entry), or in a new `DashboardContext` with its own storage key.
3. **The layout test.** Remove it after the stage, like the temporary tests
   before (the project rule puts new tests in the backend), or keep it,
   because it guards the tree operations that saved files depend on.
4. **One step or two.** Implement 6a in one go (recommended), or first the data
   model, saving and tabs (a dashboard shows only empty tiles), then the layout
   and tiles.

### Not in this stage

- Shown-filter panels, and tiles re-querying when global filters change:
  stage 6b.
- View-only mode for shared links: a later stage.
- Dragging sheet tabs onto a dashboard, Zoom out (2x) on tiles, keyboard undo
  on a dashboard, duplicating a dashboard.

### Verification of stage 6a (2026-12-04)

- `npx tsc --noEmit -p tsconfig.json`: exit 0. ESLint on the 16 changed and
  new TypeScript files: clean.
- Full frontend suite: 183 suites, 1853 tests pass (before: 181 and 1814).
  New and kept: `utils/dashboardLayout.test.ts` (tree operations, sanitizing,
  shape checks), `contexts/SheetContext.dashboards.test.tsx` (reducer actions,
  two changes from one render both landing, browser storage with and without
  dashboards), and five cases in `services/configurationService.test.ts`
  (export, 1.0.0 files, a malformed dashboard).
- Browser check with Playwright (`/tmp/stage2-check/stage6check.js`) against a
  dev server of this tree, two sheets on the CSV from earlier stages (sheet 1
  region × sales, sheet 2 channel × units, both colored by region). Run twice
  with the same result, the second time on the final tree:
  1. New dashboard: a "Dashboard 1" tab with an icon opens, with one empty tile
     listing both sheets.
  2. Sheet 1 in the tile, Split right, sheet 2 in the new tile, Split below on
     sheet 2: the new tile's picker offered only sheet 2, then "Every sheet is
     already on this dashboard". Each tile sent its own `query-arrow` (region ×
     sales; channel+region × units).
  3. Ten arrow-key steps on the first handle moved it 80 px (tile 1 from 794 to
     874 px); stored sizes went from 50/50 to 55/45. After switching to sheet 1
     and back, all three tiles had the same sizes.
  4. Legend "Keep only" North on tile 1: 1 bar, a query with the region filter;
     tile 2 kept its 8 bars. Undo gave 4 bars, Redo 1 bar; the buttons were
     enabled and disabled accordingly. Sheet 1's stored state then held the
     region filter.
  5. Brush zoom on tile 2: 4 bars and Reset zoom enabled; Reset zoom gave 8
     bars and disabled the button. Tile 1 was untouched.
  6. Open in editor on tile 1: the editor showed sheet 1 with 1 bar and
     "region (1 selected)".
  7. Export to a file with the dashboard open: version 1.1.0, one dashboard,
     `activeDashboardId` set. Loading it (reconnecting the CSV) opened on
     Dashboard 1; the page fetched the columns and both tiles queried and drew
     1 and 8 bars. **Control run** with the dashboard's metadata loading
     switched off (restored afterwards): after the load the tiles stayed
     empty, with no columns or chart request.
  8. Deleting sheet 2 from its tab menu emptied its tile, also in the stored
     layout. A dashboard's tab menu offers Rename and Delete only; the dialog
     says "Rename Dashboard". After Delete the sheet 1 editor was shown.
  9. Tile sizing: in every tile the drawn chart starts at the top of its box
     and ends 25 px above the bottom. The editor's chart, measured the same
     way, has the same 0 and 25 px. The two-thirds height from stage 5 did not
     occur.
  - Reload: with a CSV source the whole workspace resets, sheets included,
    because the connection does not survive a reload (the existing "reset on
    load when not connected"). Restoring dashboards from browser storage is
    covered by the context test instead.
  - Console: only the known kinds (the Tooltip ref warning and 404s), more of
    them than in the editor-only runs because the editor mounts more often.
- Editor regression: the stage 4 comparison script (a copy that also handles
  the new "+" menu, `stage4check6.js`) on this tree and on a `4ca102b4`
  worktree: all 14 steps and the stored sheets identical, 8 console errors on
  both. The worktree was removed afterwards.

### Known limits (stage 6a)

- A tile remounts when it moves to another level of the tree: splitting it the
  other way, or removing a neighbour that collapses its split. It then queries
  again and loses its undo history and viewport. Every tile also remounts and
  queries when the dashboard tab is shown again (the render cache does not hit,
  see [todo.md](../../todo.md)).
- Every change a tile syncs into its sheet re-renders all tiles, because each
  reads the sheet store. The cost was not measured.
- A global filter changed in the editor reaches the tiles when the dashboard is
  shown again, not live (stage 6b).

### Found during stage 6a, not fixed

- **The top tick label can be cut in half.** When the y domain ends on a tick
  (sheet 1 with only North: 210), the upper half of that label is outside the
  axis. The editor shows the same, so this predates the stage.

### Files of stage 6a

All under `frontend/src/` unless a full path is given.

| Area | Files |
|---|---|
| New types and helpers | `types/dashboard.ts`, `utils/dashboardLayout.ts` |
| New page and components | `pages/DashboardPage.tsx`, `components/Dashboard/DashboardLayout.tsx`, `DashboardTile.tsx`, `Dashboard.module.css` |
| Store and saving | `types/sheet.ts`, `types/index.ts`, `types/savedConfig.ts`, `contexts/SheetContext.tsx`, `services/configurationService.ts` |
| Tabs and routing | `App.tsx`, `hooks/useSheetManagement.ts` |
| Sheet view | `components/Visualization/SheetView/SheetView.tsx` (+ `.module.css`) |
| Tests (kept) | `utils/dashboardLayout.test.ts`, `contexts/SheetContext.dashboards.test.tsx`, `services/configurationService.test.ts` |
| Developer docs | `components/Dashboard/Dashboard.md`, `contexts/CONTEXTS.md`, `hooks/HOOKS.md` |
| Tracking | `doc/plans/dashboard.md` (repository root) |

---

## Stage 6b outline: shown-filter panels

**Status:** outline; worked out in the
[stage 6b plan](#stage-6b-plan-global-filter-panels) on 2026-12-05.

- A filter-panel node in the layout, chosen in an empty tile. It holds global
  filters only; the user picks which, and a new panel starts with all of them
  (decision of 2026-12-04). Its controls are the shown-filter cards of stage 1
  and apply immediately.
- Each tile re-queries when the applied global filters change, unless the
  changed filter is disabled on its sheet (see the 6a findings).
- Value lists for the cards: `useFilterMetadata` fetches them for the live
  sheet in the editor today. A panel needs them for global filters, whose
  metadata lives in `DataSourceContext`.
- A sheet's own filters always apply on its tile, shown or not; a change made
  in the editor is in effect on return to the dashboard (Henry, 2026-12-04).
- **Open:** whether a tile shows its sheet's own shown filters as cards next to
  its legends, as the editor does, or the dashboard shows no controls for
  local filters at all. Henry chose the option whose text kept them in the
  tile and added that local filters apply although not shown on the
  dashboard. To confirm when 6b is planned.

---

## Stage 6b plan: global filter panels

**Status:** done; committed by Henry on 2026-12-05 as `1d5f4e50`. Agreed by
Henry the same day, including at most one panel per dashboard. Written from
the outline above and the code at `2ba61f9c`. A first attempt by another model
is parked on the branch `dashboard-6b-astra-272k` (Henry, 2026-12-05); this
plan does not build on it. Deviations from the design below:

- `DashboardFilterPanel` is only the panel's body. Its header is the tile
  header `DashboardTile` already renders for sheets and empty tiles.
- `DashboardTile` imports `SheetView` before `DashboardFilterPanel`. The
  production build puts CSS that the editor and dashboard bundles share into
  one chunk, and the build with `CI=true` fails when the two import orders
  differ; the editor loads chart CSS before the filter cards' CSS.

### Goal

A dashboard tile can be its **Global filters** panel: one card for every
global filter, with no choice of cards (Henry, 2026-12-05). The cards are the
shown-filter cards of stage 1 and apply immediately. When a global filter's
applied value changes, every tile whose sheet uses that filter queries again,
once.

### Findings (checked 2026-12-05)

- **Tiles do not notice an applied global filter.** A tile's query
  description already contains the applied global filters (`useChartPipeline`
  merges `sessionAppliedFilterConfigurations`, minus the filters disabled on
  the sheet), but a query runs only when the tile's `queryVersion` moves. In
  the editor, `applyFilterConfig` moves it for the one live sheet; nothing
  moves it in a tile.
- **The cards need no sheet.** `ShownFilters` takes everything from
  `FilterControlsContext` (the effective state, edit, apply, hide). The card's
  controls read only `DataSourceContext` (field aliases) and the fullscreen
  portal target. A panel can provide its own context and reuse `ShownFilters`;
  stage 1 designed the context for this. The one thing that does not fit is
  the card's hide button, which always calls `toggleFilterShown`.
- **Global filter values live in `DataSourceContext`**, so draft, applied
  value and metadata are shared by all panels and survive tab switches.
  `setAndApplySessionFilterConfiguration` writes draft and applied for one
  field, so applying a card leaves other pending drafts pending, as in stage 1.
- **Value lists for the cards.** `useFilterMetadata` reads no context; it gets
  fields, configurations and a dispatch. The editor passes a dispatch
  (`useFilterStoreDispatch`) that sends the per-field writes of a global
  filter to the session store. A dashboard can run the hook for the global
  filters with a dispatch that does only that. Relevant-mode lists are
  refreshed by `useRelevantValueLists`, which also takes plain inputs. Without
  them, a dashboard opened first (a loaded file or a shared link) has empty
  cards.
- **Saved files.** `validateConfiguration` rejects the whole file when a
  dashboard node fails `isDashboardNode`. A new node type would make a 6b file
  unloadable in a 6a build. An optional field on the tile node is ignored by a
  6a build, which then shows the panel as an empty tile.

### Design

| Piece | Change |
|---|---|
| Data model | `DashboardTileNode` gains an optional `globalFilters: true`. A tile with it (and `sheetId` null) is the filter panel; it stores nothing else, because it shows every global filter. New layout op `{ kind: 'showGlobalFilters', tileId }`, refused when the dashboard already has a panel. `setSheet` drops the flag. `sanitizeLayout` drops it on a sheet tile and when it is not `true`, and empties later panels, like repeated sheets. `CURRENT_VERSION` goes to `1.2.0`. |
| Empty tile | The picker lists the sheets as now and offers **Global filters** below them while the dashboard has no panel. The empty tile's menu offers it too. |
| Panel | New `components/Dashboard/DashboardFilterPanel.tsx`: the tile header ("Global filters" and the menu) and a scrolling body. The body provides `FilterControlsContext` from the session store and renders `ShownFilters`: `effective` holds the global filters, all of them shown and none disabled; edit writes the session draft; apply calls `setAndApplySessionFilterConfiguration` unless the config equals the applied one; there is no hide. Cards are in the order of the global filters, keep the legend width and wrap, so a wide panel fills rows and a narrow one is a column. With no global filters yet, the panel says how to make one (the globe in a sheet's Filters panel). |
| Card | `toggleFilterShown` becomes optional in `FilterControlsApi`, and `ShownFilters` shows the hide button only when it is given. The editor gives it, so its cards are unchanged. |
| Panel menu | Split right, Split below, Remove tile. A panel does not offer sheets: remove it to put a sheet there. |
| Live tiles | New `hooks/useSessionFilterRefresh.ts`, called by `SheetView`. It keys the applied global filters that are not disabled on the sheet, with `filtersToHashKey` (the key the pipeline already uses), and dispatches `FORCE_QUERY_REFRESH` when the key changes, not on mount. Draft edits, metadata and filters disabled on the sheet leave the key alone. The editor keeps its own refresh in `applyFilterConfig` and does not use the hook, so it is unchanged. |
| Metadata | `DashboardPage` runs `useFilterMetadata` and `useRelevantValueLists` for all global filters while the dashboard has a panel (for none otherwise). Its dispatch sends `SET_FILTER_METADATA`, `SET_FILTER_CONFIGURATION` and `SET_AND_APPLY_FILTER_CONFIGURATION_SILENT` to the session store and drops everything else. That routing moves out of `useFilterStoreDispatch` into a helper both use. |
| Docs | `Dashboard.md` (panels, live tiles, data model), `Filters.md` and `CONTEXTS.md` (a second provider of `FilterControlsContext`), `HOOKS.md` (the new hook, the dashboard's metadata loading). The user manual follows in stage 7. |

Decided here, for review with the plan:

- **No undo for panel edits.** Global filter changes are not undoable in the
  editor either (stage 1 known limit). A tile's Undo covers its own sheet.
- **No dashboard filter state.** A panel stores no filters of its own. The
  values are the global filters themselves, so a change made on a dashboard is
  in effect in every sheet and dashboard (no dashboard-own filters, decision
  of 2026-11-29).
- **At most one panel per dashboard.** Two panels would show the same cards.
  Several dashboards may each have one.
- The globe icon stays on the panel's cards.

### Expected blast radius

Two new source files (`DashboardFilterPanel.tsx`, `useSessionFilterRefresh.ts`)
and two new test files. Changed: `types/dashboard.ts`,
`utils/dashboardLayout.ts` (and its test), `DashboardTile.tsx`,
`DashboardLayout.tsx` (global filters in the tile actions),
`Dashboard.module.css`, `SheetView.tsx`, `DashboardPage.tsx`,
`useFilterStoreDispatch.ts`, `ShownFilters.tsx` and `FilterControlsContext.tsx`
(the optional hide), `configurationService.ts` (and its test), and the four
developer docs. `FilterControl`, the chart pipeline and the editor's behaviour
stay as they are. No backend change.

### Verification

- Type-check, lint, the full frontend suite.
- Kept tests: layout helpers (`showGlobalFilters`, a second panel refused,
  `setSheet` on a panel, sanitizing); saved configuration (a panel round
  trip, version 1.2.0); `useSessionFilterRefresh` (no refresh on mount; one
  per applied change of an enabled filter; none for a disabled filter, a draft
  edit or metadata); `DashboardFilterPanel` (a card for every global filter,
  no hide button; applying one filter leaves another pending draft alone; the
  empty state).
- Browser check with Playwright against the dev server and the CSV of earlier
  stages: sheets 1 and 2 as in 6a, `region` made global, and sheet 2 disables
  it.
  1. Empty tile, "Global filters": a panel with a `region` card.
  2. Untick one region: after the quiet time, sheet 1's tile sends one
     `query-arrow` with the filter and draws fewer bars; sheet 2's tile sends
     none.
  3. A draft of a second global filter, left pending in sheet 1's Properties
     panel beforehand, is still pending in the editor afterwards.
  4. Another empty tile no longer offers "Global filters". A filter made
     global in the editor afterwards has a card in the panel on return.
  5. Export with the dashboard active, reset, load the file: the panel and its
     card come back with values loaded by the dashboard (no editor visited),
     and the tiles are filtered.
  6. Open in editor: sheet 1 shows the applied region filter.
- Editor regression: the stage 4 comparison script against `2ba61f9c`.

### Questions for Henry (stage 6b)

1. **Local shown filters on a tile.** *Answered 2026-12-05: editor only (A).*
   A tile applies its sheet's own filters but shows no cards for them. (B,
   cards for local filters in the tile, was not chosen.)
2. **A global filter created later.** *Answered 2026-12-05: the simpler
   variant.* Asked first as whether a new global filter appears "in every
   panel"; Henry pointed out that all panels share the same global filters.
   They do: panels share the values and could only differ in the cards they
   show. Henry chose that a panel always shows all global filters, with no
   choice of cards. The design above follows it, with at most one panel per
   dashboard.
3. **Half-cut top tick label (from 6a).** *Answered 2026-12-05: to `todo.md`*,
   together with the exclusion gap below.

### Not in this stage

- Local filter cards on tiles (question 1), a choice of cards or several
  panels per dashboard (question 2), view-only mode, a card showing which
  tiles it affects, movable legends, keyboard undo on a dashboard, and tiles
  remounting when the tab is shown again (6a limit).

### Found while planning, not fixed

- **A second "Exclude" in table-rows mode may not re-query.**
  `filtersToHashKey` leaves out `excludedValues` and `totalAvailableCount`.
  On a pure exclusion (empty selection) a second "Exclude" only lengthens the
  exclusion list, so the key stays the same, the pipeline keeps the old filter
  configurations, and neither query changes. Inferred from the code, not
  reproduced; it affects the editor and predates 6b. A card edit always
  changes the selection, so 6b's refresh is not affected. Moved to
  `todo.md` (Henry, 2026-12-05).

### Verification of stage 6b (2026-12-05)

- `npx tsc --noEmit -p tsconfig.json`: exit 0. ESLint on every changed and
  new TypeScript file: clean.
- Full frontend suite: 185 suites, 1869 tests pass (before: 183 and 1853).
  New and kept: `hooks/useSessionFilterRefresh.test.ts` (no refresh on mount;
  one per applied change; none for a disabled filter, a draft or metadata;
  another enabled filter while one is disabled) and
  `components/Dashboard/DashboardFilterPanel.test.tsx` (a card per global
  filter without hide buttons; applying one card leaves another pending draft
  alone, with the real `DataSourceProvider`; the empty state). Extended:
  `utils/dashboardLayout.test.ts` (the panel op, a second panel refused, the
  panel through splits and removals, `setSheet` on a panel, sanitizing) and
  `services/configurationService.test.ts` (a panel round trip as 1.2.0).
- `CI=true npm run build`: fails with the same five CSS order conflicts as
  the `2ba61f9c` baseline (built in a temporary worktree), all about
  `ContextMenu.module.css`; see below. Before the import order in
  `DashboardTile` was fixed, 6b added eight more; now it adds none.
- Browser check with Playwright (`/tmp/stage2-check/s6b/check.js`) against a
  dev server of this tree on the CSV of earlier stages. Sheet 1 region ×
  sales, sheet 2 channel × units, both colored by region; `region` and
  `channel` made global, `region` disabled on sheet 2.
  1. Dashboard with sheet 1, sheet 2 and an empty tile: the empty tile listed
     "Global filters", its menu "Show global filters".
  2. Choosing it: a "Global filters" tile with a `region` card (4 values) and
     a `channel` card (2), no hide buttons; two `distinct-count` and two
     value queries, no chart query; stored as a panel tile.
  3. Unticking South in the region card: one `query-arrow`, sheet 1's, with
     `region not in ["South"]`; sheet 1 went from 4 to 3 bars; sheet 2 sent
     nothing.
  4. Unticking Store in the channel card: one `query-arrow` per tile, both
     with `channel in ["Online"]`; sheet 2 went from 8 to 4 bars.
  5. Open in editor: no pending Apply. Made `product` global and ticked South
     in the region chip without applying: Apply pending.
  6. Back on the dashboard: a `product` card had appeared; the region card
     showed the draft. Both tiles re-queried (remount, 6a limit).
  7. Unticking Banana in the product card: one `query-arrow` per tile with
     `product not in ["Banana"]` and still `region not in ["South"]`.
  8. Editor: Apply still pending.
  9. Split below on sheet 1: the new empty tile offered no panel, in the tile
     or its menu; the panel's menu held Split right, Split below, Remove
     tile. Removed the empty tile again.
  10. Export: version 1.2.0 with the panel tile. Loading it opened on the
      dashboard; the panel's three cards had their values (fetched on the
      dashboard, no editor visited) and both tiles queried with all three
      filters.
  - Console: only the known kinds (the Tooltip ref warning and 404s).
- Editor regression: `stage4check6.js` on this tree and on a `2ba61f9c`
  worktree: all 14 steps and the stored sheets identical, 8 console errors on
  both. The worktree was removed afterwards.

### Found during stage 6b, not fixed

- **The CI build fails on this branch since 6a.** `.github/workflows/test.yml`
  runs `CI=true npm run build`, which treats warnings as errors. At
  `2ba61f9c` it fails with five "Conflicting order" warnings in one CSS chunk
  shared by the editor and dashboard bundles, all about
  `ContextMenu.module.css`: the editor loads it early (through the field
  chips), the dashboard after the chart CSS. A build without `CI` compiles
  with warnings. Not fixed here: outside 6b. Henry thinks it is fixed
  upstream and leaves it (2026-12-05).

### Files of stage 6b

All under `frontend/src/` unless a full path is given.

| Area | Files |
|---|---|
| New | `components/Dashboard/DashboardFilterPanel.tsx`, `hooks/useSessionFilterRefresh.ts` |
| Data model and saving | `types/dashboard.ts`, `utils/dashboardLayout.ts`, `services/configurationService.ts`, `types/savedConfig.ts` (comment) |
| Dashboard | `components/Dashboard/DashboardTile.tsx`, `DashboardLayout.tsx`, `Dashboard.module.css`, `pages/DashboardPage.tsx` |
| Shared | `components/Visualization/SheetView/SheetView.tsx`, `components/Visualization/Filters/ShownFilters.tsx`, `contexts/FilterControlsContext.tsx`, `hooks/useFilterStoreDispatch.ts` |
| Tests (kept) | `hooks/useSessionFilterRefresh.test.ts`, `components/Dashboard/DashboardFilterPanel.test.tsx`, `utils/dashboardLayout.test.ts`, `services/configurationService.test.ts` |
| Developer docs | `components/Dashboard/Dashboard.md`, `components/Visualization/Filters/Filters.md`, `contexts/CONTEXTS.md`, `hooks/HOOKS.md` |
| Tracking | `doc/plans/dashboard.md`, `todo.md` (repository root) |

---

## Stage 6c plan: rearranging tiles by drag

**Status:** implemented and verified 2026-12-05 on top of `1d5f4e50`, not
committed. Agreed the same day with both recommended answers (center drop
swaps; outer edge bands). Henry asked for more freedom to reorder a
dashboard, not free floating. Of the ideas offered (drag and dock, menu moves,
swap through "Change sheet", layout templates) he chose drag and dock, without
a menu fallback. Deviations from the design below:

- The op's dashboard target is `targetId: null`, not the string
  `'dashboard'`, so it cannot collide with a tile id.
- `dropZoneAt` and `landingBox` live in `useTileDrag.ts` with the gesture,
  not in `utils/dashboardLayout.ts`.
- `DashboardLayout` keys each split's panel group by the split's id. A move
  can put the same tiles into a new split (two tiles side by side dropped one
  above the other); reusing the old group would keep its sizes and
  orientation out of step with the stored layout. So reordering two tiles
  remounts both, not only the moved one (browser step 2 below).
- `moveTile` returns the layout unchanged when the tile already sits on that
  side of the target, so such a drop does not rebuild the split.
- The drag reads tile boxes as plain values: a `DOMRect`'s fields are
  prototype getters that a spread drops. The first browser run drew the
  landing area at the page corner for edge drops; the hook test's stub now
  behaves like a `DOMRect` and failed against the old code.

### Goal

A tile is moved by dragging its header onto another tile, like docking in an
IDE. While dragging, the tile under the pointer shows where the dragged tile
would land: its left, right, top or bottom half (move there and split), or the
whole tile (swap the two). Thin bands along the dashboard's outer edges move
the tile to span the full width or height, for example a filter strip across
the top. The layout stays a split tree; nothing floats.

### Findings (checked 2026-12-05)

- **The tree operations are almost there.** `splitTile` already inserts a new
  empty tile beside a tile: it joins the parent split when that runs the same
  way and halves the tile's share, and nests a new split otherwise.
  `removeTile` (through `withoutTile`) already takes a tile out and collapses
  a split left with one child. A move is "take out here, insert beside
  there", with the moved node instead of a new empty tile.
- **The app's drag gestures use pointer events.** `useSplitDrag` (behind
  `SplitHandle`) listens on `window` for `pointermove`, `pointerup`,
  `pointercancel` and `keydown` (Escape cancels), and keeps the cursor on an
  overlay. Pointer events also work with touch, which HTML5 drag and drop
  (used for field chips) does not; `SplitHandle` widens its hit area in tablet
  mode for the same reason.
- **Moving remounts.** A tile that changes its parent split is a new React
  subtree, so it queries again and loses its undo history and viewport (the
  6a known limit). A swap changes the sheet each of the two tiles shows, so
  both remount too.
- **Layout changes are not undoable** (6a decision); moves would not be
  either.

### Design

| Piece | Change |
|---|---|
| Operation | New op `{ kind: 'move', tileId, target, side }`. `target` is a tile id or `'dashboard'`; `side` is `left`, `right`, `top`, `bottom` or `center`. Edge: take the tile out (as `removeTile`, without leaving an empty tile), then insert it beside the target: into the target's split when that runs the same way, else in a new split with the target; the moved tile takes half of the target's space. For `'dashboard'` the target is the whole layout, so the tile spans the full width or height. Center: the two tiles exchange what they show (sheet, filter panel or nothing); their places and sizes stay. Dropping a tile on itself, or moving the only tile, changes nothing. |
| Tree helpers | `splitTile` becomes a call to a new `insertBeside(root, targetId, node, orientation, before)`, so splitting and moving share one insertion rule. New `moveTile` and `swapTiles` in `utils/dashboardLayout.ts`, plus a pure `dropZoneAt(rect, x, y)` that picks the side from the pointer position: an edge when the pointer is in the outer 30 % of the tile on that axis, else the center. |
| Gesture | New `components/Dashboard/useTileDrag.ts`, modelled on `useSplitDrag`: a pointer-down on a tile header (not on its buttons) starts a drag after the pointer moves 5 px. During the drag, `window` listeners find the tile under the pointer (`data-tile-id` on each tile, `elementFromPoint`) or an outer band of the layout, and work out the side. Pointer-up applies the move; Escape, `pointercancel` or a drop elsewhere cancels. |
| Feedback | `DashboardLayout` renders one overlay: a translucent highlight of the area the tile would take (half of the target tile, the whole tile for a swap, or half of the dashboard for an outer band), the dragged tile dimmed, and a grabbing cursor on a full-page layer, as the split drag does. The tile header shows a grab cursor on hover. |
| Tiles | `DashboardTile` passes the header's pointer-down to the gesture and puts `data-tile-id` on the tile. Every kind of tile can be dragged: sheet tiles, the filter panel and empty tiles. |
| Docs | `Dashboard.md` (moving tiles), the plan. The user manual: stage 7. |

Decided here, for review with the plan:

- **No keyboard way to move a tile** (Henry chose drag only). Menu moves can
  follow later.
- **No undo for moves**, like the other layout changes.
- **Remount on move** stays a known limit, as in 6a.

### Expected blast radius

One new source file (`useTileDrag.ts`) and its test. Changed:
`types/dashboard.ts`, `utils/dashboardLayout.ts` (and its test),
`DashboardLayout.tsx`, `DashboardTile.tsx`, `Dashboard.module.css`,
`Dashboard.md`. No change outside `components/Dashboard`, the layout helpers
and the dashboard types. No backend change.

### Verification

- Type-check, lint, the full frontend suite.
- Kept tests: `moveTile` for each side into a split running the same way and
  across (nesting), a move that collapses its old split, the outer bands, a
  swap, the no-ops; `splitTile` unchanged through `insertBeside` (existing
  tests); `dropZoneAt` at the edges and in the center.
- Browser check with Playwright (real mouse, so real pointer events) on the
  6b setup (sheet 1, sheet 2, filter panel):
  1. Drag the filter panel onto the top band: it spans the full width above
     the two sheets; the stored layout matches.
  2. Drag sheet 2 onto the left half of sheet 1: sheet 2 is left of sheet 1;
     only sheet 2 queries.
  3. Drag sheet 1 onto the center of the filter panel: they swap places.
  4. Escape during a drag, and a drop on the dragged tile itself: nothing
     changes, no query.
  5. A click on a header button (Undo, menu) does not start a drag.
  6. Reload the stored layout (browser storage test) and export: the moved
     layout is kept.
- Editor regression: the stage 4 comparison script (the editor is not
  touched, so this only guards the shared CSS order).

### Questions for Henry (stage 6c)

1. **Dropping on the center of a tile.** *Answered 2026-12-05: swap the two
   tiles.*
2. **The dashboard's outer edges.** *Answered 2026-12-05: thin bands along the
   outer edges make the tile span the full width or height.*

### Not in this stage

- Menu or keyboard moves, dragging sheet tabs from the bottom bar onto a
  dashboard, keeping a moved tile mounted, undo for layout changes.

### Verification of stage 6c (2026-12-05)

- `npx tsc --noEmit -p tsconfig.json`: exit 0. ESLint on every changed and
  new TypeScript file: clean.
- Full frontend suite: 186 suites, 1902 tests pass (before: 185 and 1869).
  New and kept: `components/Dashboard/useTileDrag.test.ts` (drop zones, the
  landing area, a drop beside a tile, an outer band, the 5 px threshold, a
  press on a header button, a drop on the tile itself, Escape). Extended:
  `utils/dashboardLayout.test.ts` (moves into a split running the same way
  and across, a move that collapses its old split, every side of a lone
  neighbour, outer edges, a swap, seven no-ops, the op; the existing
  `splitTile` tests pass through `insertBeside`).
- `CI=true npm run build`: the same five pre-existing CSS order conflicts
  around `ContextMenu.module.css` as at `2ba61f9c`; 6c adds none.
- Browser check with Playwright and the real mouse
  (`/tmp/stage2-check/s6c/check.js`) against a dev server of this tree.
  Start: sheet 1 | (sheet 2 over the filter panel), `region` global.
  1. Filter panel onto the top band: the landing area was the top half of
     the dashboard and the dragged panel was dimmed under a grabbing cursor.
     The panel then spanned the full width (1592 px) above sheet 1 | sheet 2;
     stored `v[FILTERS, h[Sheet 1, Sheet 2]]`. Both sheet tiles queried once
     (remount).
  2. Sheet 2 onto the left 12 % of sheet 1: landing area sheet 1's left half;
     stored `v[FILTERS, h[Sheet 2, Sheet 1]]`; both tiles queried once (the
     new split remounts both, see above).
  3. Sheet 1 onto the center of the filter panel: landing area the whole
     panel; they swapped (`v[Sheet 1, h[Sheet 2, FILTERS]]`); sheet 1 queried
     once.
  4. Escape during a drag: the layer went away, no change, no request. A drop
     on the dragged tile itself: no landing area, no change, no request.
  5. A click on a header's menu button opened the menu (Split right, Split
     below, Remove tile) and started no drag.
  6. Export and load: the moved layout came back, both tiles queried.
  - Console: only the known kinds (the Tooltip ref warning and 404s).
- Editor regression: `stage4check6.js` on this tree against the run on the
  6b tree (`1d5f4e50`'s code): all 14 steps and the stored sheets identical,
  8 console errors on both.

### Files of stage 6c

All under `frontend/src/` unless a full path is given.

| Area | Files |
|---|---|
| New | `components/Dashboard/useTileDrag.ts` |
| Types and tree | `types/dashboard.ts`, `types/index.ts`, `utils/dashboardLayout.ts` |
| Dashboard | `components/Dashboard/DashboardLayout.tsx`, `DashboardTile.tsx`, `Dashboard.module.css` |
| Tests (kept) | `components/Dashboard/useTileDrag.test.ts`, `utils/dashboardLayout.test.ts` |
| Docs | `components/Dashboard/Dashboard.md`, `doc/plans/dashboard.md` (repository root) |

---

## Session log

| Date | Summary |
|---|---|
| 2026-11-29 | Explored the sheet architecture, listed blocks and options. Chose option B in stages. Recorded decisions on interactivity, "Show filter", layout and scope. Created this file. Next: settle the open questions, then write the detailed plan for stage 1. |
| 2026-11-30 | Settled five open questions (filter panels, live tiles, immediate apply, no frontend-only filtering, stage order). "Show filter" moved to stage 1. Settled its three design questions (placement, scope, control style), wrote the stage 1 plan and implemented it. Verified by type-check, lint, existing tests and a browser run. Nothing committed. Later the same day Henry changed the discrete card to a plain multi-select value list; implemented and re-verified. Added the "Resume here" section. Next: see [Resume here](#resume-here). |
| 2026-11-30 | Read the plan and started the agent's memory notes for this effort. Found that stage 1 had been committed (`c0fa94b0`) and pushed, and updated the status lines to match. Henry deferred the "(All)" row and asked for the spinner fix; fixed in `useFilterMetadata.ts` (the cause was StrictMode's effect re-run, not the abort branch), verified with a temporary hook test, type-check, lint, the existing tests and a browser run against the dev server. Not committed. Then wrote the stage 2 plan and recorded block 9 (two copies of a live sheet's state). Next: see [Resume here](#resume-here). |
| 2026-12-02 | Found the spinner fix committed (`8e754441`) and local and remote `dashboard` diverged by one identical commit. Henry agreed to the stage 2 plan; implemented it as designed. Verified by type-check, lint, the full frontend suite, a temporary two-provider test with a control run, and a Playwright browser check on the stage 2 tree and a baseline checkout. Recorded three pre-existing issues the check found. Not committed. Next: see [Resume here](#resume-here). |
| 2026-12-03 | Henry asked whether remote-only mode explains the query on revisit. It does not: remote-only skips the DuckDB cache, not the render cache. The cause (save and lookup keys of the render cache never match) was already recorded from dev logs under [Found during stage 2](#found-during-stage-2-not-fixed); a temporary test (removed) that builds both keys for an unchanged default sheet confirms it independently (`59651de5` saved, `2a412fd8` looked up). Found stage 2 committed (`bc540d44`) and pushed, with local and remote in step again; updated the status lines. Next: see [Resume here](#resume-here). |
| 2026-12-03 | Henry moved the three stage 2 issues out of the dashboard effort; added them to `todo.md`. Explored the query caches and wrote the stage 3 plan: inventory of shared cache state, three options (sheet-scoped recommended), design, test cases and four open questions. Nothing implemented. Next: see [Resume here](#resume-here). |
| 2026-12-03 | Henry asked whether C blocks A or B later; it does not, as long as tiles go through the existing executor. Henry chose option C for stage 3; recorded the decision and the rule for stage 5, kept option A's design for an optional later stage, and moved the sampled-slice issue to `todo.md`. Explored `ChartArea` and wrote the stage 4 plan (pipeline hook plus `ChartLegends`, one question on global listeners). Nothing implemented. Next: see [Resume here](#resume-here). |
| 2026-12-03 | Henry agreed to stage 4 and left global listeners to stage 5. Implemented it as designed: `useChartPipeline`, `ChartLegends`, `ChartArea` reduced to the chrome, docs. Verified by type-check, lint, the full frontend suite (`ChartArea.test.tsx` unchanged) and a 14-step Playwright comparison against `bc540d44`, identical at every step. Not committed. Next: see [Resume here](#resume-here). |
| 2026-12-03 | Found stage 4 committed (`a09fb5a0`, not pushed). Explored what a view outside the editor needs (first-query trigger, state sync, contexts below the renderer, undo, listeners) and wrote the stage 5 plan: one provider per view recommended over a context-free pipeline, a series-highlight scoping bug, the block 9 rule, three questions. Nothing implemented. Next: see [Resume here](#resume-here). |
| 2026-12-04 | Henry agreed to stage 5 (one provider per view, temporary check page, editor's facet dialog). Implemented as designed: `SheetView`, `useSheetStateSync` and `useInitialQuery` moved out of the editor hooks, the pipeline's `forceRemote` option, the scoped series-highlight stylesheet, docs. Verified by type-check, lint, the full suite, a browser check of two views with control runs (local-cache path in the editor; the old highlight leaking between views), and the stage 4 editor comparison against `a09fb5a0`, identical. The check page was removed. Not committed. Next: see [Resume here](#resume-here). |
| 2026-12-04 | Handoff before a chat switch. Found stage 5 committed (`0c771eec`; stages 4 and 5 not pushed). Rewrote "Resume here" as a summary table with the inputs settled for stage 6, and added the browser-check workflow and selectors to "How to verify". No code change. Next: see [Resume here](#resume-here). |
| 2026-12-04 | Found stage 5 amended to `4ca102b4` (adds only this file's handoff edits; still not pushed) and updated the status lines. Henry answered the three stage 6 questions and three more: tile header menu for editing, viewport owned by the tile, no view-only in stage 6, global-only filter panels with local filters always applying, Undo/Redo, Reset zoom and Open in editor on tiles, and stage 6 split into 6a and 6b. Recorded them as decisions. Explored what a dashboard needs (metadata loading outside the editor, global-filter re-query, undo, saving, the panel library's `Workspace`) and wrote the stage 6a plan with four questions, plus an outline of 6b. Nothing implemented. Next: see [Resume here](#resume-here). |
| 2026-12-04 | Henry agreed to stage 6a (own split tree, stored in `SheetContext`, one step) and said frontend tests are wanted and kept; the old backend-only rule is outdated. Implemented 6a; deviations: layout changes are operations applied to the latest tree, sizes saved by comparison, 8 px padding in the view. Verified by type-check, lint, the full suite with three kept test files (183 suites, 1853 tests), a 9-step Playwright check run twice plus a control run for the dashboard's metadata loading, and the stage 4 editor comparison against `4ca102b4`, identical. The two-thirds tile height of stage 5 did not occur. Found a half-cut top tick label that the editor shows too. Not committed. Next: see [Resume here](#resume-here). |
| 2026-12-04 | Handoff before a chat switch. Found stage 6a committed and pushed (`6caf3d65`, branch in step with `origin/dashboard`); Henry reports it seems to work. Updated the status lines and "Resume here" (next: plan 6b; two small questions still open). No code change. Next: see [Resume here](#resume-here). |
| 2026-12-05 | Henry parked a 6b attempt by another model on the branch `dashboard-6b-astra-272k` and restarted from `2ba61f9c` (6a plus a build fix, pushed); this session ignores that branch. Found the backend-only test rule removed in the working tree. Explored how tiles re-query, how the stage 1 cards are wired and where global filter value lists come from, and wrote the stage 6b plan with three questions. Found a likely pre-existing gap in `filtersToHashKey` (exclusions not in the key). Henry answered two: local filter cards stay in the editor; the tick label and the exclusion gap went to `todo.md`. He asked why a new global filter would appear "in every panel" when all panels share the same global filters; they do, and Henry chose the simpler variant: a panel shows all global filters, with no choice of cards. Reworked the design for it (a `globalFilters` flag on the tile, at most one panel per dashboard, the card's hide button made optional). Henry approved the plan ("+"). Implemented 6b as designed; deviations: the panel component is only the body, and `DashboardTile`'s import order keeps the CSS order the editor uses. Verified by type-check, lint, the full suite with two new and two extended test files (185 suites, 1869 tests), a 10-step Playwright check of the panel and live tiles, and the stage 4 editor comparison against `2ba61f9c`, identical. Found that `CI=true npm run build` fails at `2ba61f9c` already (CSS order, since 6a); 6b adds no conflict. Henry thinks it is fixed upstream and leaves it. Not committed. Later Henry asked for more freedom to reorder tiles, not free floating; of four ideas he chose drag and dock. Wrote the stage 6c plan with two questions (center drop swaps; outer edge bands). Nothing of 6c implemented. Next: see [Resume here](#resume-here). |
| 2026-12-05 | Found 6b committed and pushed (`1d5f4e50`, including the rule edit). Henry took the recommended 6c answers. Implemented 6c: the `move` op with `insertBeside` shared with splitting, `swapTiles`, `useTileDrag` with drop zones and outer bands, the drag feedback layer, the header as drag handle. Deviations: `targetId: null` for the dashboard, zone helpers in the hook, split groups keyed by split id, no-op detection. The first browser run drew edge landing areas at the page corner (a spread `DOMRect`); fixed, with a test stub that fails against the old code. Verified by type-check, lint, the full suite (186 suites, 1902 tests), the CI build (no new conflict), a 6-step Playwright drag check and the stage 4 editor comparison, identical. Not committed. Next: see [Resume here](#resume-here). |
