## ChartArea Module Architecture

The `ChartArea` module is the **main visualization container** that orchestrates data querying, chart generation, and rendering. It follows a **hook-based composition pattern** where the main component acts as a thin orchestrator delegating to specialized hooks.

It is split in two:

- **`useChartPipeline`** (`useChartPipeline.ts`) is everything a sheet's chart needs, without the editor around it: effective filters, query, chart generation, and the chart's own interactions (tooltips, legend and tooltip filter actions, brush zoom, series highlight, the table pager), plus the render-cache save. It returns grouped outputs: `renderer` (props for `ChartRenderer` except cell sizes), `legends` (for `Legend/ChartLegends`), `toolbar` (zoom, rebase, heatmap cell size and table-rows inputs for `useChartControlsProps`), `facetLimit` and `debugData`.
- **`ChartArea`** is the editor's chrome around it: the resizable, collapsible legend column (`LegendColumn`) with the shown filters, the per-sheet panel sizes (debug height, cell sizes; the legend column persists its own width and collapsed state), the toolbar, the debug drawer, fullscreen, and the facet-limit dialog with the undo of a cancelled axis drop.
- **Heatmap sizing.** A heatmap fills its space by default, in the editor and on a dashboard tile: the generator emits flexible (`'fr'`) tracks with a floor of `HEATMAP_MIN_CELL_SIZE_PX` per category (at least `MIN_CELL_WIDTH_PX` / `MIN_CELL_HEIGHT_PX`), and the grid scrolls once that floor is reached. There is no upper bound, so a 1 × 1 heatmap fills the whole plot. In the editor, the toolbar's "Heatmap cell size" button (`HeatmapSizePopover`) sets a manual width and height; "Fit to view" drops it and goes back to filling.

A dashboard tile is meant to use the pipeline without the chrome; `SheetView` (`../SheetView/SheetView.tsx`) does that. It calls `useChartPipeline(containerRef, { forceRemote: true })`: every query goes to the backend whatever the sheet's "Force remote query" setting says, and the setting itself is not changed, because the browser-side caches are not safe with several live sheets. The editor passes no option. The pipeline still reads contexts; they all sit at the top of the hook: `VisualizationContext` (state, dispatch, start/complete/show operation), `useChannels`, `DataSourceContext`, `useBoundSheet` (render cache; also inside `useQueryExecution`, with `ConnectionContext`), `useRenderingCoordinator`, the loading store, `useTablePageSize`, and undo points through `useRecordUndoPoint` in the filter actions and brush zoom.

---

### **Module Structure**

```
ChartArea/
├── ChartArea.tsx          # Editor chrome around the chart pipeline
├── useChartPipeline.ts    # Query, chart generation and chart interactions
├── index.ts               # Barrel exports
├── types.ts               # Shared type definitions
├── hooks/                 # State/logic hooks
│   ├── useQueryExecution  # Coordinates query building + execution
│   ├── useQueryBuilder    # Builds QueryDescription from fields
│   ├── useQueryExecutor   # Executes queries (backend/DuckDB)
│   ├── useQueryFingerprint# Deduplication of query requests
│   ├── useChartGeneration # Observable Plot spec generation
│   ├── useDataProcessing  # Table view detection + data cleaning
│   ├── useDebugView       # Debug panel toggle/resize
│   └── useFullscreen      # Fullscreen mode
├── components/            # Presentational components
│   ├── ChartRenderer      # Chart grid or table view, inside a ChartErrorBoundary
│   ├── ChartControls      # Toolbar (undo/redo, swap, fullscreen)
│   ├── DebugPanel         # Query/spec inspection panel
│   ├── BarSortControl     # Floating bar sort control
│   └── DatasetStatus      # Status indicator
└── utils/                 # Pure functions
    ├── dataValidation     # Data cleaning utilities
    └── chartAreaUtils     # Timing, resize handlers
```

---

### **Data Flow Diagram**

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                            EXTERNAL CONTEXTS                                 │
├────────────────────┬───────────────────┬────────────────────────────────────┤
│VisualizationContext│  DataSourceContext│  ConnectionContext                 │
│  • state (fields,  │  • selectedTable  │  • connectionDetails               │
│    filters, etc.)  │  • availableFields│                                    │
│  • dispatch        │  • virtualTable   │                                    │
│  • startOperation  │                   │                                    │
│  • completeOp      │                   │                                    │
└────────┬───────────┴─────────┬─────────┴───────────────┬────────────────────┘
         │                     │                         │
         ▼                     ▼                         ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                          ChartArea.tsx (Orchestrator)                        │
│  ┌─────────────────────────────────────────────────────────────────────────┐│
│  │ Reads from contexts:                                                    ││
│  │  • xAxisFields, yAxisFields, colorField, filters, virtualColumns, etc. ││
│  └─────────────────────────────────────────────────────────────────────────┘│
│                                                                             │
│  ┌──────────────────────┐    ┌──────────────────────┐                       │
│  │ useQueryExecution    │───▶│ useQueryBuilder      │ Builds QueryDescription│
│  │  • queryDescription  │    │  • field mapping     │                       │
│  │  • optimizationHints │    │  • optimization hints│                       │
│  │  • lastQueryDecision │    └──────────────────────┘                       │
│  │                      │───▶│ useQueryExecutor     │ Executes query        │
│  │                      │    │  • backend/DuckDB    │ (hybrid local/remote) │
│  │                      │    │  • decision engine   │                       │
│  └──────────┬───────────┘    └──────────────────────┘                       │
│             │ queryResult                                                   │
│             ▼                                                               │
│  ┌──────────────────────┐    ┌──────────────────────┐                       │
│  │ useDataProcessing    │    │ useChartGeneration   │                       │
│  │  • useTableView      │───▶│  • grid (Grid        │ Canonical grid model  │
│  │  • tableData         │    │     ResultModel)     │                       │
│  │  • cleanedResult     │    │  • facetLimitWarning │                       │
│  └──────────────────────┘    └──────────┬───────────┘                       │
│                                         │ grid                              │
│             ┌───────────────────────────┴──────────────┐                    │
│             ▼                                          ▼                    │
│  ┌──────────────────────┐              ┌────────────────────────┐           │
│  │ useDebugView         │              │ useFullscreen          │           │
│  │  • isDebugOpen       │              │  • isFullscreen        │           │
│  │  • debugHeight       │              │  • toggleFullscreen    │           │
│  └──────────────────────┘              └────────────────────────┘           │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼ Props
┌─────────────────────────────────────────────────────────────────────────────┐
│                           CHILD COMPONENTS                                   │
├──────────────────────┬──────────────────────┬───────────────────────────────┤
│  ChartRenderer       │  ChartControls       │  DebugPanel                   │
│  ┌────────────────┐  │  • Undo/Redo buttons │  • SQL query display          │
│  │ if tableView:  │  │  • Swap axes         │  • Query result               │
│  │  TableViewLazy │  │  • Fullscreen toggle │  • Grid result                │
│  │ else:          │  │  • Debug toggle      │  • Optimization hints         │
│  │  ChartGrid     │  │  • Independent axis  │                               │
│  │  BarSortControl│  │    toggles           │                               │
│  └────────────────┘  │                      │                               │
└──────────────────────┴──────────────────────┴───────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  FacetLimitDialog (conditional)                                             │
│  • Shown when facet count exceeds 500                                       │
│  • User can proceed or cancel                                               │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

### **Hook Composition & Dependencies**

| Hook | Inputs | Outputs | Used By |
|------|--------|---------|---------|
| `useQueryBuilder` | fields, filters, virtualTable, virtualColumns | `queryDescription`, `optimizationHints` | `useQueryExecution` |
| `useQueryExecutor` | queryDescription, filters, fields, hints | `executeQuery()`, `lastQueryDecision` | `useQueryExecution` |
| `useQueryExecution` | table, fields, filters, dispatch | `queryDescription`, `optimizationHints`, `lastQueryDecision` | `useChartPipeline` |
| `useDataProcessing` | fields, queryResult | `useTableView`, `tableData` | `useChartPipeline` |
| `useChartGeneration` | fields, colors, sizes, queryResult, overrides | `grid`, `chartInfo`, `facetLimitWarning` | `useChartPipeline` |
| `useDebugView` | (none) | `isDebugOpen`, `debugHeight`, `toggleDebugView` | `ChartArea` |
| `useFullscreen` | elementRef | `isFullscreen`, `toggleFullscreen` | `ChartArea` |
| `useChartActions` | dispatch, undo/redo fns, resetWorkspace, table selection | toolbar handlers (undo/redo, swap, domain toggles, refresh, optimization settings, band thickness, caption) | `useChartControlsProps` |
| `useTableRowsToggle` | (context) | `handleToggleTableRows` (seeds table columns once from encodings) | `useChartControlsProps` |
| `useChartControlsProps` | debug/fullscreen/zoom state, tableRowsData | memo-ready `ChartControlsProps` object | `ChartArea` |

---

### **External Connections**

**Contexts consumed:**
- `VisualizationContext` — main state (fields, filters, queryResult, virtualColumns, fieldOverrides)
- `DataSourceContext` — selectedTable, selectedDatabase, availableFields, virtualTable
- `ConnectionContext` — connectionDetails (type, host, etc.)
- `SheetContext` — resetWorkspace
- `useRenderingCoordinator` — batch rendering tracking

**External services:**
- `duckdbService` — local DuckDB WASM for hybrid query execution
- `apiService` — backend API calls (query, row-count, etc.)
- `generatePlot()` — Observable Plot spec generator

**Emitted actions (via dispatch):**
- `SET_QUERY_RESULT`, `SET_QUERY_ERROR`
- `SWAP_AXIS_FIELDS`
- `RESTORE_UNDOABLE_STATE`
- `SET_INDEPENDENT_DOMAIN`
- `SET_MEASURE_VALUES_SOURCE_FIELDS`

---

### **Key Patterns**

1. **Hook composition** — Small, focused hooks composed by `ChartArea.tsx`
2. **Memoization** — Heavy use of `useMemo`/`useCallback` to prevent re-renders
3. **Rendering coordination** — `useRenderingCoordinator` tracks when all facet cells finish rendering
4. **Facet validation** — Pre-render check prevents browser overwhelm (>500 facets)
5. **Hybrid query** — Decision engine picks backend vs. local DuckDB execution
