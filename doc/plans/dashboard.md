# Dashboard feature — working log and plan

**Status:** stage 1 ("Show filter") done and committed (`c0fa94b0`); stage 2 implemented and verified, not committed, awaiting review; stages 3–7 not planned in detail
**Last updated:** 2026-12-02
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

**Where things stand (2026-12-02):** stage 1, "Show filter", is done and
committed (`c0fa94b0`). The spinner fix is committed too (`8e754441` locally).
Stage 2, explicit sheet identity, is implemented and verified in the working
tree, not committed (see [stage 2](#stage-2-plan-explicit-sheet-identity)).
Stages 3–7 have an agreed order and no detailed plan. The "(All)" row is
deferred.

Local `dashboard` and `origin/dashboard` have diverged by one commit each: both
hold "Fix spinner" with identical content (`8e754441` locally, `b4738187` on
the remote, committed about ten hours apart). Henry settles this before the
next push.

**Next steps, in order**

1. Henry reviews and commits stage 2. The files are listed under
   [Files of stage 2](#files-of-stage-2).
2. Decide whether the three pre-existing issues found by the stage 2 browser
   check (under [Found during stage 2](#found-during-stage-2-not-fixed)) are
   fixed now, later, or folded into a stage.
3. Write the detailed plan for stage 3 (sheet-safe query caches) into this
   file, get Henry's agreement, then implement it.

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
| 2 | Explicit sheet identity: pass a sheet id through the chart path and write state back by id instead of "the active sheet" | Removes block 1; small | implemented and verified 2026-12-02, not committed; see plan below |
| 3 | Sheet-safe query caches, with a test that runs two sheets on one table with different filters and columns | Removes block 2; has to be correct, not fast | agreed |
| 4 | Split `ChartArea` into pipeline (query and chart generation) and chrome (toolbar, legend split, debug, fullscreen) | Removes block 3 | agreed |
| 5 | Context-free pipeline: a headless sheet view that takes a sheet snapshot plus the shared data source | The core of option B; removes blocks 5 and 8 | agreed |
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

**Status:** agreed by Henry on 2026-12-02; implemented and verified the same
day, not committed, awaiting review. Implemented as designed below; no
deviations.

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

All three show identically on `8e754441`, so they predate this stage.

- **Properties panel shrinks when a sheet with a collapsed Fields panel is
  revisited.** Width 286 px, then 257, then 225 over two returns; the stored
  `middlePanelSize` drops from 18 to 14. Each step is about the Fields rail
  width, so the rail probably takes its space from Properties on mount, and
  the smaller size is then persisted. Not investigated further.
- **A revisit sends a chart query.** Each return to a sheet sends
  `POST /api/v1/data/query-arrow` (sheet 1 also sends a filter value `query`
  and two `distinct-count`, sheet 2 a `row-count`). The stage 2 plan expected
  a render-cache restore without a query; this matters for block 5 (cold
  sheets). Not checked which code path sends it.
- **Console noise on the visualization page.** An MUI warning that a
  `Tooltip` child (`AreaChartIcon`) cannot hold a ref, and three 404s for
  resources.

---

## Session log

| Date | Summary |
|---|---|
| 2026-11-29 | Explored the sheet architecture, listed blocks and options. Chose option B in stages. Recorded decisions on interactivity, "Show filter", layout and scope. Created this file. Next: settle the open questions, then write the detailed plan for stage 1. |
| 2026-11-30 | Settled five open questions (filter panels, live tiles, immediate apply, no frontend-only filtering, stage order). "Show filter" moved to stage 1. Settled its three design questions (placement, scope, control style), wrote the stage 1 plan and implemented it. Verified by type-check, lint, existing tests and a browser run. Nothing committed. Later the same day Henry changed the discrete card to a plain multi-select value list; implemented and re-verified. Added the "Resume here" section. Next: see [Resume here](#resume-here). |
| 2026-11-30 | Read the plan and started the agent's memory notes for this effort. Found that stage 1 had been committed (`c0fa94b0`) and pushed, and updated the status lines to match. Henry deferred the "(All)" row and asked for the spinner fix; fixed in `useFilterMetadata.ts` (the cause was StrictMode's effect re-run, not the abort branch), verified with a temporary hook test, type-check, lint, the existing tests and a browser run against the dev server. Not committed. Then wrote the stage 2 plan and recorded block 9 (two copies of a live sheet's state). Next: see [Resume here](#resume-here). |
| 2026-12-02 | Found the spinner fix committed (`8e754441`) and local and remote `dashboard` diverged by one identical commit. Henry agreed to the stage 2 plan; implemented it as designed. Verified by type-check, lint, the full frontend suite, a temporary two-provider test with a control run, and a Playwright browser check on the stage 2 tree and a baseline checkout. Recorded three pre-existing issues the check found. Not committed. Next: see [Resume here](#resume-here). |
