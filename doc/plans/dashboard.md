# Dashboard feature — working log and plan

**Status:** stage 1 ("Show filter") done and committed (`c0fa94b0`); stage 2 (explicit sheet identity) done and committed (`bc540d44`); stage 3 decided (option C, no code); stage 4 implemented and verified, not committed, awaiting review; stages 5–7 not planned in detail
**Last updated:** 2026-12-03
**Branch:** `dashboard`, pushed to `origin/dashboard`. Henry does the commits.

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

**Where things stand (2026-12-03):** stage 1, "Show filter", is done and
committed (`c0fa94b0`), and so is the spinner fix (`8e754441`). Stage 2,
explicit sheet identity, is done: Henry committed it as `bc540d44` and pushed
it; local and `origin/dashboard` match again (see
[stage 2](#stage-2-plan-explicit-sheet-identity)). Stages 3–7 have an agreed
order. Stage 3 is decided (option C, remote-only tiles; no code, the rule
moves into stage 5). Stage 4 (pipeline hook and `ChartLegends`) is
implemented and verified in the working tree, not committed. Stages 5–7 have
no detailed plan. The "(All)" row is deferred. The three issues found during
stage 2, and the sampled-slice issue found while planning stage 3, are
handled outside the dashboard effort (tracked in [todo.md](../../todo.md)).

**Next steps, in order**

1. Henry reviews and commits stage 4. The files are listed under
   [Files of stage 4](#files-of-stage-4).
2. Write the detailed plan for stage 5 (context-free pipeline, remote-only
   tiles, scoped global listeners) into this file, get Henry's agreement,
   then implement it.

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

**Working rules that apply here** (from the project guidelines): no commits or
pushes by the agent; new tests for the backend only; ask before a refactor that
spreads over many files.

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
| 2026-12-03 | Stage 4 plan agreed. Global listeners that stay on while a chart is mounted (block 4) are scoped in stage 5, where several instances first exist. |
| 2026-12-03 | Stage 3 takes option C: dashboard tiles always query the backend (`forceRemote` forced on for tiles, through the existing executor). The shared caches stay as they are. A sheet-safe local cache for tiles can follow later as an optional stage. See [stage 3](#decision-option-c). |

### Consequences of these decisions

- **Brush zoom on a tile changes the sheet.** Brush zoom works by writing
  filters to the sheet, so it follows the "live view" decision. Pan/zoom of the
  viewport is view state that is not persisted today; whether a tile keeps its
  own viewport is still to be settled in the dashboard stage.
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

For the dashboard (stage 6):

1. **Dashboard editing.** How sheets are added to a dashboard and how panels are
   split (drag a sheet tab in, a menu, split buttons).
2. **Viewport per tile.** Whether pan/zoom of the viewport belongs to the tile
   or to the sheet.
3. **Sharing and view-only.** Whether a shared dashboard link should open
   without the editing chrome.

---

## Stages

The order is agreed (2026-11-30). The content of each stage is not planned in
detail yet. Each stage should be mergeable on its own and leave the app working.

| # | Stage | Why | Status |
|---|---|---|---|
| 1 | "Show filter" in sheets: a filter can be shown as a visible control next to the chart and applies immediately | User-visible on its own; settles blocks 4 and 6 for filter controls | done, committed 2026-11-30 as `c0fa94b0`; see plan below |
| 2 | Explicit sheet identity: pass a sheet id through the chart path and write state back by id instead of "the active sheet" | Removes block 1; small | done, committed 2026-12-02 as `bc540d44`; see plan below |
| 3 | Sheet-safe query caches, with a test that runs two sheets on one table with different filters and columns | Removes block 2; has to be correct, not fast | decided 2026-12-03: option C (remote-only tiles), no code here; the rule moves into stage 5. A local cache for tiles (option A or B) is an optional later stage. See plan below |
| 4 | Split `ChartArea` into pipeline (query and chart generation) and chrome (toolbar, legend split, debug, fullscreen) | Removes block 3 | implemented and verified 2026-12-03, not committed; see plan below |
| 5 | Context-free pipeline: a headless sheet view that takes a sheet snapshot plus the shared data source. Tiles query with `forceRemote` on (stage 3 decision) | The core of option B; removes blocks 5 and 8 | agreed |
| 6 | Dashboard: data model and saving, tab entry, split-panel layout, sheet tiles, shown-filter panels | The feature itself | agreed |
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

**Status:** agreed by Henry on 2026-12-03 and implemented the same day as
designed, no deviations; verified, not committed, awaiting review. The
question was answered: global listeners are left to stage 5.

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
