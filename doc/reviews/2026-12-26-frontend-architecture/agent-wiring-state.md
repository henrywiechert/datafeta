<!-- Sub-agent report, saved verbatim on 2026-12-26. Part of the frontend architecture review; see report.md for the merged result. -->

> **Sub-agent report: Component wiring and state ownership.** Scope: Provider tree, state ownership, prop drilling, orchestrators, leaky hooks. Read-only review of `frontend/src` as of 2026-12-26 (working tree, including uncommitted changes). The text below the line is the agent's unedited output; the merged and spot-checked result is in [report.md](./report.md).

---

# Component wiring and state ownership review

Nothing was run; every location below was read on disk. The re-render and refetch consequences are inferred from the code, not observed at runtime.

## Provider tree (actual)

```
StrictMode                                   index.tsx:32
└ ThemeRoot (CssVarsProvider)                index.tsx:33, theme/ThemeRoot.tsx:30
  └ AppConfigProvider                        index.tsx:34
    └ DataSourceProvider                     index.tsx:35
      └ ConnectionProvider                   index.tsx:36
        └ Router > SheetProvider             App.tsx:1088-1089
          └ AppContent, route /visualize     App.tsx:822-829
            ├ VisualizationPage
            │ └ UndoRedoProvider sheetId     pages/VisualizationPage.tsx:934
            │   └ VisualizationProvider key={activeSheet?.id}   :935-936
            │     (+ LoadingStoreContext, VisualizationProvider.tsx:366)
            │     └ FieldAssignProvider > FilterControlsProvider   :638-639
            │       └ ChartGrid: CrosshairSyncContext > CategorySelectionProvider   ChartGrid.tsx:247-248
            └ DashboardPage
              ├ per tile: UndoRedoProvider > VisualizationProvider key={sheetId}   SheetView.tsx:78-79
              └ FilterControlsProvider       DashboardFilterPanel.tsx:70
```

- **Mounted more than once:** the UndoRedo/Visualization pair (editor, and once per dashboard tile) and FilterControlsProvider (editor, dashboard filter panel). The route shows one or the other, never both.
- **Remount keys:** `VisualizationPage.tsx:936` and `SheetView.tsx:79`.
- **Not in the code:** `SelectionContext`, `RenderingContext` and `LayoutContext` do not exist.

## State ownership map

Consumer counts are approximate non-test file counts.

| Owner | Owns | Scope | Consumers | Duplicated with |
|---|---|---|---|---|
| ConnectionContext | status, `connectionDetails` | app | 8 | none |
| DataSourceContext | 24 keys: metadata, joins/unions, virtual columns, aliases, session filters, hive | session | ~30, one value | filter metadata also in the sheet reducer |
| SheetContext | `sheets[]` (snapshot + `panelLayout`), dashboards, active ids | app, localStorage | 10 | mirror of the live reducer's persisted keys |
| VisualizationContext | 62 keys: config plus `queryResult`, `queryError`, `filterMetadata`, `queryVersion` | sheet | ~40, one value | SheetContext snapshot; `queryResult` in the render cache |
| loadingStore | loading and modal state | sheet | 4 | none |
| UndoRedoContext | stacks keyed by `sheetId` | editor lifetime, or tile | 4, plus 17 via `useRecordUndoPoint` | snapshots (intended) |
| FilterControlsContext | nothing (a view) | sheet or dashboard | 1 (ShownFilters) | same data as FilterPanel's props |
| FieldAssignContext | nothing | page | 1 (FieldChip) | none |
| selectionStore | selected chips with `Field` copies, anchor | app | ~8 | copies of reducer and DataSource fields |
| sheetRenderCacheStore | `queryResult` and grid per sheet, `dataSourceVersion` | app | 4 | `queryResult` |
| colorValueDomainStore / tooltipPreferencesStore | colour domains / `hoverDisabled` | session / app | 1 / ~3 | none |

**Source of truth:** while a sheet is live, its reducer wins and SheetContext is a write-behind copy; for sheets that are not live, SheetContext is the truth.

**Filter merging:** every merge goes through `utils/effectiveFilters.ts`, directly or via `scopedFilters.ts:78-80`. The one hand-rolled concat is an existence check at `ChartArea.tsx:173`.

## Findings

| Sev | Location | Observation | Impact | Recommendation |
|---|---|---|---|---|
| High | `hooks/useSheetStateSync.ts:44-49` | The effect cleanup flushes the pending snapshot on every dependency change, not only on unmount. `UPDATE_SHEET_STATE` never bails out (`SheetContext.tsx:150-166`). | The 300 ms debounce coalesces nothing. Every persisted reducer tick re-renders all 10 SheetContext consumers and re-serialises the workbook (`App.tsx:286-309`, whose comment at :283-285 assumes one change per 300 ms). It amplifies but cannot oscillate: the snapshot is never read back after mount. | Flush from a separate unmount-only effect. |
| High | `VisualizationProvider.tsx:355-365` | One context value carries config, `queryResult` and filter drafts. `MultiPlotGrid.tsx:219` and the facet labels (`TopFacetLabelsComponent.tsx:44,155`, `LeftFacetLabelsComponent.tsx:47`) subscribe inside the memoised ChartGrid. | Every tick, including draft filter edits, re-renders ~40 files and bypasses the memo that `ChartGrid.tsx:46-48` says props protect. | Move runtime slices to a per-sheet selector store, as `loadingStore.ts:5-10` did; pass styles down from ChartGrid. |
| High | `hooks/useMetadataOperations.ts:530-555` | Session-scoped metadata effects live in a hook mounted inside the keyed subtree (`useVisualizationState.ts:89`) and again at `DashboardPage.tsx:57`. | Each sheet switch re-runs the joins, unions and merged-columns fetches. `fetchColumns` (:152-202) is unguarded and replaces `availableFields`, which defeats FieldsPanel's memo. `App.tsx:660-662` needs rAF plus `setTimeout` to wait for these hooks. I did not check whether `apiService` dedups the call. | Mount one sync component under ConnectionProvider. |
| High | `hooks/useGlobalFilters.ts:84-130,133-177` | Promoting or demoting a filter writes three stores in sequence: DataSource, all stored sheets, the live reducer. | The stores can disagree; the code carries repairs at `sheetSnapshot.ts:22-26`, `useFilterController.ts:122-128` and `useFilterStoreDispatch.ts:5-10`, and undo needs a side channel (`sessionFilterUndo.ts:83-104`). | Make promote/demote one transaction. |
| Medium | `App.tsx:246-756`, `:145-162`, `:800-811` | AppContent implements workspace export and restore, holds nine dialog states, and rebuilds `fileMenu` on every render. | Any shell state change re-renders the unmemoised editor page; save handlers reach the page only by drilling a React element (:373-375). | Extract `useWorkspacePersistence` plus a small save/load context. |
| Medium | `pages/VisualizationPage.tsx:725-754,841-859,887-905` | The page calls hooks only to forward 28, 17 and 17 props, while sibling panels at :860-862 take none. It also owns domain logic: schema check (:478), database switch (:449), union table loading (:560), zone removers (:538), and duplicated left/middle persistence (:187, :202). `fieldsSearch` (:152) is read only by FieldsPanel. | The page re-renders on every keystroke and every context tick. | Let each column own its hook so the page is layout only. |
| Medium | `VisualizationPage.tsx:268,322` → `ChartPanel.tsx:52` → `ChartArea.tsx:74-113` | A mutable ref carries "last axis drop" from `useDragDrop` to a sibling, which reverts it by hand. Undo/redo handlers are also built twice (`VisualizationPage.tsx:351-372`, `useChartActions.ts:60-80`). | Hidden coupling and duplication. | Own the revert in `useDragDrop` or the reducer; share one undo hook. |
| Medium | `ChartGrid.tsx:207-232` → `useChartPipeline.ts:128,338` → ChartControls | Heatmap toolbar state is computed in the grid and lifted by an effect to reach the toolbar; its closures call `cellSizeOverrides` owned by `ChartArea.tsx:117-125`. | One extra ChartArea render per layout change. It converges, because the memo deps are numeric. | Use a small per-chart toolbar store. |
| Medium | `useChartPipeline.ts:161,239-244,359,438-457,501-545,578-589` | The pipeline holds derivations that belong in utils: effective chart type (computed twice), legend flags, page reset, cache config. Line 161 re-cleans the result and discards it (already cleaned at `queryExecutorPlan.ts:133`). It also leaks `clearSelectionRef` (:398,650) and a DOM ref to `useSeriesHighlight` (:411). | Wasted pass per result; a 669-line hook. | Extract pure helpers and delete line 161. |
| Low | `useSheetCacheCoordinator.ts:82-194`; `ChartRenderer.tsx:27`; `ChartPanel.tsx:63-74` and `FieldsPanel.tsx:96-107` | Three restore hooks have no callers (restore lives in `useQueryExecution.ts:168-182`). `queryResult` is a declared but unused prop that still takes part in the memo. Escape is handled twice. | Dead or duplicated wiring. | Delete or merge. |

## Prop counts

| Component | Props | Forwarded unchanged | Verdict |
|---|---|---|---|
| ChartControls | 35 | 16 pass through `useChartControlsProps`; 19 built there | Presentational, but each control is rendered twice (34 show flags, :252-286) |
| CompactMetadataSelector | 28 | built by the page, mostly raw DataSource values | Should read context itself |
| ChartRenderer | 18 | 11 to ChartGrid, 1 unused | Pass-through memo boundary |
| MultiPlotGrid | 18 | ~10 to PlotArea | Also reads context |
| ChartPanel | 17 | 16 (only `showTableRows` is read) | Pure pass-through that also reads context (:57) |
| FilterPanel | 17 | 15 to FilterDropZone | Pass-through |
| PlotArea | 16 | not traced | — |
| ChartGrid | 11 | 6, plus 2 unpacked | Fine |
| FieldsPanel | 11 (doc says 20+) | not traced | Fine |
| ChartArea / FieldOverridesPanel | 3 / 0 | 2 / — | Good |

**Hop depth**
- `onFieldUpdate`: page → ChartPanel:42 → DropZone:339 → FieldChip:190 → FieldContextMenu:61 → FieldMenuItems.
- `onPlotRenderComplete`: `useChartPipeline.ts:620` → ChartArea → ChartRenderer → ChartGrid:262 → MultiPlotGrid:431 → PlotArea:210.
- `onToggleSidePanels`: four hops.

**Hook return bags**
- `useVisualizationState`: 27 keys, 13 of them plain context reads.
- `useChartPipeline`: 8 groups (renderer 15, legends 17, toolbar 8).
- `useConnectionForm`: 28.
- `useDragDrop`: 13.
- `useFieldOperations`: 8, of which 3 are re-exported.
- `useMetadataOperations`: 8.
- `useFilterMetadata`: 2.

**Context that only skips hops:** FieldAssignContext has one consumer. FilterControlsContext also has one, but it is justified by its second provider on the dashboard.

## Working well

- The per-provider `loadingStore`, with only `SheetLoadingModal` subscribing (`VisualizationPage.tsx:137-151`).
- `useBoundSheet` binds by `sheetId`, not by the active tab (`useBoundSheet.ts:22-39`).
- `useRecordUndoPoint` together with the ref-backed `getUndoableSnapshot` (`VisualizationProvider.tsx:344-352`).
- `resetBus` decouples connection reset from the sheet reducer (`ConnectionContext.tsx:85`, `VisualizationProvider.tsx:330-334`).
- `SHEET_SNAPSHOT_KEYS` drive snapshot and sync (`useSheetStateSync.ts:24-26`); `PERSISTED_STATE_KEYS` drive undo capture and restore (`VisualizationProvider.tsx:346-352`).
- The grouped pipeline output is reused by `SheetView.tsx:111`.
- The localStorage debounce is correct (`SheetContext.tsx:443-470`).

## Doc/code drift

- **Provider nesting:** `CONTEXTS.md` nests UndoRedoProvider inside VisualizationProvider; the code has it outside (`VisualizationPage.tsx:934-936`).
- **Undo history:** `ui-management.md` says history clears on sheet switch; stacks are kept per sheet (`UndoRedoContext.tsx:43`).
- **Missing contexts and ThemeRoot:** `ui-management.md` lists SelectionContext, RenderingContext and LayoutContext, and omits ThemeRoot.
- **FieldsPanel:** the doc says 20+ props and that it contains CompactMetadataSelector; it has 11, and the page renders the selector.
- **Filter staging:** the doc describes local staging in FilterPanel; it is a pure view (`FilterPanel.tsx:46-49`).
- **Connection reset:** the "Interaction Patterns" section of `CONTEXTS.md` says ConnectionContext dispatches `RESET_QUERY_STATE`; the code emits on `resetBus`.
- **Sheet sync:** `CONTEXTS.md` says the sync is debounced and flushed on unmount; see the first finding.
- **useDataProcessing:** `ChartArea.md` says it returns `useTableView` and `tableData`; it returns `processedQueryResult` and `cleanData`, and the result is unused.
- **useRenderingCoordinator:** `HOOKS.md` says ChartArea uses it; it is `useChartPipeline.ts:71`.

## Not covered

- Dashboard tile wiring beyond the provider mounts.
- DataSourceSelectionPage and the consumers of `useConnectionForm`.
- The PlotArea → ObservablePlot hop and GridResizeOverlay (32 props).
- Legend and Overrides internals.
