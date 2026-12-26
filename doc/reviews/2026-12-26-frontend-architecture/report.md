# Frontend Architecture Review — Senior Staff Engineer

> **This report is a snapshot and is not updated.** What has been fixed since, and what comes next, is in [next-steps.md](./next-steps.md). Four findings are fixed: the gantt resize, the sheet sync debounce, the date Y-axis gutter and the hidden plot errors.

> Reviewed on 2026-12-26 with the `frontend-architecture-review` skill, against the working tree of `frontend/src` (including uncommitted changes). This is the merged report. The four sub-agent reports it was built from are saved unedited beside it and hold detail this file leaves out:
>
> - [agent-dependency-graph.md](./agent-dependency-graph.md): cycle tables, fan-in and fan-out top 20, folder import matrix, dead modules
> - [agent-wiring-state.md](./agent-wiring-state.md): provider tree, state ownership map, prop counts, hook return bags
> - [agent-plot-integration.md](./agent-plot-integration.md): impure-import list, DOM post-processing table, wrapper and coordination detail
> - [agent-grid-sizing.md](./agent-grid-sizing.md): sizing-constant table, axis-alignment table, probe verdicts

## Executive summary

The frontend has no runtime import cycles, a generator free of React and MUI, and a single ordered DOM post-processing pipeline. The weak points are the seams between layers:

- **Folder layering:** it is not enforced; 13 top-level folders form one dependency loop.
- **Generator boundary:** the "package-like" generator is entered through its internals.
- **Grid sizing:** it is decided in several places that can disagree.

The most serious single finding is a gantt resize mismatch that would draw lanes against the wrong labels. It comes from code reading and has not been reproduced in a browser.

**How this was done:** four parallel agents read the code; nothing was run except the cycle check (`npm run check:cycles`, plus a second madge pass with type imports included). I re-read the code behind every High and Critical finding except the three-store filter write. Re-render, re-plot and pixel effects are inferred from code, not observed.

## Architecture map

```
index.tsx: ThemeRoot > AppConfig > DataSource > Connection
  App.tsx: Router > SheetProvider
    VisualizationPage: UndoRedoProvider > VisualizationProvider key={sheetId}
      ChartArea → useChartPipeline → observable-plot-generator (GridResultModel)
                → ChartGrid → MultiPlotGrid → PlotArea → ObservablePlot
                                            → XAxes / YAxes (separate Plot instances)
    DashboardPage: the same provider pair per tile
```

The only public shape between generator and grid is `GridResultModel`; cell kinds in code are `plot | pie | table-cell | empty`.

## Dependency graph & cycles

### Cycles found

`npm run check:cycles` passes with 0 cycles. [.madgerc](../../../frontend/.madgerc) skips type imports; with them included there are 12 cycles in 7 groups, all type-only and erased at build.

| Cycle | Type | Back-edge | Recommended cut |
|---|---|---|---|
| `types/*` ↔ `contexts/VisualizationContext/types.ts` ↔ `persistedKeys.ts` (18-file group) | type-only | [sheet.ts](../../../frontend/src/types/sheet.ts#L132) | Move `CategoryTickStyles`, `ChartTypeParams` into `types/` |
| `types/*` → generator `layers/types.ts`, `overlays/types.ts` | type-only | [sheet.ts](../../../frontend/src/types/sheet.ts#L158) | Move `EventLayerParams`, `OverlayConfig` into `types/` |
| `types/field.ts` ↔ `utils/windowCalcUtils.ts`, `types/query.ts` | type-only | [field.ts](../../../frontend/src/types/field.ts#L8) | Declare the shared unions in `field.ts` |
| `configurationService.ts` ↔ `ConnectionRestoreDialog.tsx` | type-only | [configurationService.ts](../../../frontend/src/services/configurationService.ts#L16) | Move the override interfaces to `types/connection.ts` |
| Five two-file pairs (forms, viewPlanner, Layout, loadingStore, devtools) | type-only | the `import type` in each | Benign |

### Fan-in / fan-out hotspots

- **High. No folder has a layer rank.** Thirteen buckets (components, hooks, contexts, stores, services, utils, config, datetime, queryBuilder, viewPlanner, generator, devtools, `apiService.ts`) form one strongly connected group. Fifteen runtime file edges hold it together, mostly misfiled helpers (hooks → components ×4, utils → contexts/generator/queryBuilder ×4). The file-level gate cannot see this.
- **High. The generator is not package-like.** 85 of 132 inbound edges bypass the entry files; 34 of its 105 modules are imported from outside. The state layer does it too: [initialState.ts](../../../frontend/src/contexts/VisualizationContext/initialState.ts#L5) and the reducers import generator internals.
- **Medium.** [chartLayoutConfig.ts](../../../frontend/src/config/chartLayoutConfig.ts) (43 importers, 25 in the generator) mixes constants, a DOM scrollbar measurement at import time, and an import from `components/Layout`.
- **Medium.** [categoryTickFormatter.ts](../../../frontend/src/observable-plot-generator/utils/categoryTickFormatter.ts#L2) in the generator imports a constant from the grid's `layoutUtils.ts`, which imports the generator back.
- **Low.** The barrels `hooks/index.ts`, `services/index.ts` and `utils/index.ts` have zero importers. Root [types.ts](../../../frontend/src/types.ts) is the real type hub (`types/index.ts` has one importer). About ten modules have no importers, among them `GridCellLayer.tsx`, `Navigation/SheetTab.tsx` and three `Color/` components.

## Component wiring & state ownership

### Working well

- The per-sheet [loadingStore.ts](../../../frontend/src/contexts/VisualizationContext/loadingStore.ts) with a single subscriber.
- `resetBus` decoupling connection reset from the sheet reducer.
- `useBoundSheet` binding by sheet id.
- `SHEET_SNAPSHOT_KEYS` and `PERSISTED_STATE_KEYS` driving snapshot, sync and undo from one list each.
- All filter merging goes through `utils/effectiveFilters.ts`.

### Concerns

| Sev | Location | Observation | Recommendation |
|---|---|---|---|
| High | [useSheetStateSync.ts](../../../frontend/src/hooks/useSheetStateSync.ts#L44) | The effect cleanup flushes the pending snapshot on every dependency change, so the 300 ms debounce coalesces nothing. Every persisted reducer tick rebuilds `state.sheets`, re-renders all sheet-context consumers and re-runs the dirty check in `App.tsx`. | Flush from a separate unmount-only effect. |
| High | [VisualizationProvider.tsx](../../../frontend/src/contexts/VisualizationContext/VisualizationProvider.tsx#L355), [MultiPlotGrid.tsx](../../../frontend/src/components/Visualization/ChartGrid/MultiPlotGrid.tsx#L219) | One context value carries config, `queryResult` and filter drafts. `MultiPlotGrid` and the facet label components read it inside the memoised `ChartGrid`, bypassing the memo that `ChartGrid.tsx` says props protect. | Pass the styles down as props, or move runtime slices to a selector store as `loadingStore` did. |
| High | [useMetadataOperations.ts](../../../frontend/src/hooks/useMetadataOperations.ts#L530) | Session-scoped metadata effects live inside the per-sheet keyed subtree, so each sheet switch re-runs the joins, unions and merged-columns fetches. Whether the API layer dedups them was not checked. | Mount one sync component under `ConnectionProvider`. |
| High | [useGlobalFilters.ts](../../../frontend/src/hooks/useGlobalFilters.ts#L84) | Promoting or demoting a filter writes three stores in sequence; the code carries repair paths and an undo side channel for when they disagree (agent-reported; I did not re-read this one). | Make promote/demote one transaction. |
| Medium | [VisualizationPage.tsx](../../../frontend/src/pages/VisualizationPage.tsx), [App.tsx](../../../frontend/src/App.tsx) | Both shells implement domain logic (schema check, database switch, workspace export/restore). The page forwards 28, 17 and 17 props to three children; `ChartPanel` passes 16 of 17 through unchanged. | Let each column own its hook; extract workspace persistence. |
| Medium | [useChartPipeline.ts](../../../frontend/src/components/Visualization/ChartArea/useChartPipeline.ts) | Holds derivations that belong in utils, and re-cleans the query result at line 161 and discards it. Heatmap toolbar state is computed in the grid and lifted by an effect. | Extract pure helpers; delete the redundant pass. |

## Observable Plot integration

### Generator/renderer seam

- **Purity:** no React, MUI, hook, context or store imports. DOM use is confined to Plot render callbacks.
- **Contract is leaky (Medium):** about 14 untyped `__*` keys and React callbacks ride on `Plot.PlotOptions`. The kind dispatch in `PlotArea.tsx` has no `never` check.
- **Axis strips own tick policy (High):** [XAxes.tsx](../../../frontend/src/components/Visualization/ChartGrid/XAxes.tsx#L187) and [YAxes.tsx](../../../frontend/src/components/Visualization/ChartGrid/YAxes.tsx#L123) rebuild the scale from a hand-picked subset of cell options. They use their own tick spacing and fall back to a `[0, 1]` domain when a generator omits one. Gridlines and tick labels can therefore disagree, and new scale options are silently lost.
- **Shared domains:** computed once in [configBuilder.ts](../../../frontend/src/observable-plot-generator/utils/configBuilder.ts) and baked into each cell. The renderer does not recompute domains, apart from the fallback above and the zoom dialog, which autoscales on purpose.

### Wrapper boundary (ObservablePlot.tsx)

- **Re-plot on a UI toggle (High):** `onPlotReady` is passed inline at [PlotArea.tsx](../../../frontend/src/components/Visualization/ChartGrid/PlotArea.tsx#L461) and is an effect dependency at [ObservablePlot.tsx](../../../frontend/src/components/Visualization/ObservablePlot.tsx#L209). Flipping the auto-expand tooltip preference re-plots every cell. Axis strips re-plot on every `XAxes`/`YAxes` render because their options are inline.
- **Errors swallowed (Medium):** at [ObservablePlot.tsx](../../../frontend/src/components/Visualization/ObservablePlot.tsx#L186) a failed `Plot.plot` is logged and reported as complete. The old SVG stays with its listeners removed, and there is no error boundary anywhere in `src`.
- **Render coordination (Medium):** the completion `requestAnimationFrame` is not cancelled, cell ids are positional, and two early returns never report. The loading state can resolve early on a grid swap or wait for the 30 s timeout.
- **Plot DOM knowledge (Medium):** the seven post-processing passes rely on Plot internals (`aria-label` values, `__data__`). The "is this a grid/axis/frame" test exists in four variants, and the tests use hand-built DOM, so a Plot upgrade would not be caught.
- **Working well:** one shared `ResizeObserver` for all cells in [useElementSize.ts](../../../frontend/src/hooks/useElementSize.ts), and documented ordering of the passes.

## Chart-area layout & sizing

### Scroll architecture

- Two native scrollers, one per axis; the plot grid follows vertical scroll through a `translateY` written in a scroll listener. Horizontal desync is impossible by construction; vertical lag self-heals.
- **Medium:** [useScrollSync.ts](../../../frontend/src/components/Visualization/ChartGrid/hooks/useScrollSync.ts#L132) calls `preventDefault` in a React wheel handler, which React 18 registers as passive. Inferred result: native scroll plus `scrollBy`, so double speed horizontally over plots.
- **Medium:** scroll offsets are React state passed to every cell, so each scroll event re-renders the unmemoised `MultiPlotGrid`, `PlotArea` and every `PlotCell`.

### Sizing strategy & measurement

- **Two channels for row height:** [layoutUtils.ts](../../../frontend/src/components/Visualization/ChartGrid/utils/layoutUtils.ts#L655) prefers a cell's `options.height` over `layout.rowSizes`. Row height is also computed twice on the render side (debounced state, and a memo in [useChartGridLayout.ts](../../../frontend/src/components/Visualization/ChartGrid/hooks/useChartGridLayout.ts#L104)).
- **Intrinsic band size** `max(40, n·40)·scale` is copied in seven generator files, two of which count categories differently.
- **Category labels are cut twice**, in the generator and in the strips, with different budgets. Gutter px still feeds the generator, so a gutter drag regenerates the chart.
- **High, needs a browser:** the temporal Y gutter is sized from `String(value)` at [layoutUtils.ts](../../../frontend/src/components/Visualization/ChartGrid/utils/layoutUtils.ts#L393). If the domain holds `Date` objects, the gutter becomes several hundred px wide. I confirmed the code path but not what the domain holds.
- **Stabilisation:** there is no real oscillation, because both scrollbars are always reserved. The 300 ms freeze only delays a guaranteed second layout.

### Resize/override behavior

- **Critical if confirmed.** [ganttChart.ts](../../../frontend/src/observable-plot-generator/chartTypes/ganttChart.ts#L688) sets the category-axis size in the cell's own options. [plotResizePolicy.ts](../../../frontend/src/components/Visualization/ChartGrid/utils/plotResizePolicy.ts#L93) locks that axis for bar, tick and box but not gantt. After a user resize, the track and axis strip use the override while the cell keeps its intrinsic size.
- **Medium.** Size overrides live in three stores. [useCellSizeOverrides.ts](../../../frontend/src/components/Visualization/ChartGrid/hooks/useCellSizeOverrides.ts#L49) applies an override only while a structural signature matches. Every 1×1 flexible chart shares one signature, so an override carries over to an unrelated chart. Cell-size overrides are not undoable, while gutter sizes are.

### Axis alignment

- **High, modelled numerically, not rendered.** Cells measure their content box (track minus a 1 px border); axis strips use the full track. That 1 px can flip Plot's automatic band rounding, putting bars several px off their ticks at certain category counts.

### Known-challenge probes

- **Long labels:** truncated by character count, never auto-rotated; horizontal X labels on 40 px bands will overlap.
- **`fr` collapse:** the `minmax(120px, 1fr)` floor holds, but the map generator's 200 px minimum is ignored.
- **Grid swap:** the deferred old grid is laid out with the new grid's overrides and chart type.
- **Fullscreen:** only portals move; width re-plots at once and height 250 ms later.
- **Scrollbar width:** measured once at load, so it goes stale on browser zoom.
- **Split drag:** the chart re-lays out once on release.

## Doc/code drift

- [ui-management.md](../../../frontend/ui-management.md) describes three contexts that no longer exist and local filter staging that is gone.
- [CONTEXTS.md](../../../frontend/src/contexts/CONTEXTS.md) has the undo provider inside the visualization provider; the code has it outside.
- [observable-plot.md](../../../frontend/observable-plot.md) describes sticky layers and `sharedDomainsOverride`, which has no writer.
- [ARCHITECTURE.md](../../../frontend/src/ARCHITECTURE.md) names `types/index.ts` as the hub and calls dead barrels "legacy".
- [ChartGrid.md](../../../frontend/src/components/Visualization/ChartGrid/ChartGrid.md) says all grid components are memoised; three are not.

## Prioritized recommendations

| Priority | Action | Effort |
|---|---|---|
| P0 | Reproduce the gantt resize mismatch in a browser; if real, lock the gantt category axis like bars | S |
| P0 | Flush the sheet sync only on unmount | S |
| P1 | Read `onPlotReady`/`onRenderComplete` through refs and memoise axis-strip options | S |
| P1 | Give cell and axis strip the same range and an explicit `round`; verify the temporal Y gutter | M |
| P1 | Stop reading the visualization context inside the memoised grid | M |
| P1 | Surface Plot render errors; cancel the completion frame and key batches by generation | M |
| P2 | Fix the 15 upward edges, then add a folder-order check and a non-blocking typed cycle pass | M |
| P2 | Have the generator emit a per-track axis spec and final sizes, so the grid only consumes them | L |
| P2 | Define the generator's public surface; move persisted shapes and defaults into `types/` | L |
| P3 | Hoist session metadata effects; make filter promote/demote one transaction | M |
| P3 | Delete dead barrels and modules; update the five docs | S |

The P2 rows touch many files and need a refactoring plan before anyone starts.

## Summary

Fix the two small, verified problems first: the sheet sync that defeats its own debounce and the callback identity that re-plots the grid. Reproduce the gantt mismatch before anything else in the sizing area, because it is the only finding that would show wrong data. The structural work comes after that: make the generator the single owner of sizes and axis specs, then enforce folder order in CI.

**Not covered:** dashboard tile wiring, the data source page, legend and override internals, and bundle impact.
