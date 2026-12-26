## ChartGrid Module Architecture

The `ChartGrid` module is the **rendering engine** for Observable Plot faceted charts. It implements a sophisticated **three-layer scrolling system** to handle arbitrarily large grid layouts with independent horizontal and vertical scrolling while keeping axes aligned.

---

### **Module Structure**

```
ChartGrid/
├── ChartGrid.tsx            # Main orchestrator, hooks composition
├── MultiPlotGrid.tsx        # Three-layer scrolling architecture
├── PlotArea.tsx             # CSS Grid with actual ObservablePlot cells
├── XAxes.tsx                # Bottom X-axis strip (one per column)
├── YAxes.tsx                # Left Y-axis strip (one per row)
├── AxisRangeControl.tsx     # Pins, click and drag on a value scale (fixed axis range)
├── AxisRangePopover.tsx     # Settings of a value axis: Min/Max of a fixed range, and its start
├── AxisStartFields.tsx      # Where a value axis starts: auto / from zero / fit to data
├── CategoryAxisControl.tsx  # Select categories on a scale: filter, sort, drag
├── CategoryPopups.tsx       # Menu, tablet bar and drag tag, for scales and facet headers
├── CategoryMenu.tsx         # The menu in it
├── categorySelection.tsx    # Store of the selected categories, shared by all scales
├── FacetLabels.tsx          # Top/Left hierarchical facet headers
├── GridResizeOverlay.tsx    # Interactive column/row resize handles
├── GridResizeHandle.tsx     # Individual resize handle component
├── VirtualResizeLine.tsx    # Visual feedback line during resize
├── DragCursorLayer.tsx      # Cursor over the whole page while a handle or scale is dragged
├── FacetZoomDialog.tsx      # Zoom facet: one cell enlarged in a dialog;
│                            #   dots/strokes scale up from the cell size
│                            #   (../scaleMarkSizes.ts)
├── ChartGrid.module.css     # Grid layout styles
├── hooks/
│   ├── useChartGridLayout   # Computes all layout dimensions
│   ├── useScrollSync        # Syncs horizontal/vertical layers
│   ├── useCellSizeOverrides # User-adjusted cell widths/heights
│   ├── useRowHeightCalculation # Dynamic row height from container
│   ├── useContainerDimensions # ResizeObserver for container
│   ├── useDoubleTap         # Touch double tap → Zoom facet (tablet)
│   ├── useAxisRangeDrag     # Mouse drag of a scale's end
│   ├── useCategoryDrag      # Mouse drag of categories, on a scale or in facet headers
│   ├── useAxisRangePreview  # Dragged end, shown by all scales of the measure
│   └── useStabilization     # Prevents layout thrash on transitions
└── utils/
    ├── axisRangeDrag.ts     # Pure math of dragging a scale: stretch, snap
    ├── categoryBands.ts     # Which category is at a place on the scale
    ├── categoryTicks.ts     # Font size and cutting of category labels in the gutters
    ├── mouseDrag.ts         # Press, drag, release or Escape; shared by both scale drags
    └── layoutUtils.ts       # Pure layout calculation functions
```

---

### **Three-Layer Scrolling Architecture**

The key innovation is separating scrolling concerns into three stacked layers:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        CONTAINER (position: relative)                        │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ LAYER 1: HORIZONTAL SCROLL (z-index: 3)                               │  │
│  │ position: absolute, left: leftFixedWidthPx, right: gutterPx           │  │
│  │ overflowX: scroll, overflowY: hidden                                  │  │
│  │                                                                       │  │
│  │  ┌─────────────────────────────────────────────────────────────────┐  │  │
│  │  │ Top Facet Headers (TopFacetLabels)                              │  │  │
│  │  │ Field names + hierarchical value labels                         │  │  │
│  │  └─────────────────────────────────────────────────────────────────┘  │  │
│  │  ┌─────────────────────────────────────────────────────────────────┐  │  │
│  │  │ PLOT AREA (PlotArea) - LAYER 3                                  │  │  │
│  │  │ CSS Grid with ObservablePlot cells                              │  │  │
│  │  │ Transform: translateY(-verticalScrollOffset)                    │  │  │
│  │  └─────────────────────────────────────────────────────────────────┘  │  │
│  │  ┌─────────────────────────────────────────────────────────────────┐  │  │
│  │  │ X-Axes (XAxes) - one Observable Plot per column                 │  │  │
│  │  └─────────────────────────────────────────────────────────────────┘  │  │
│  │  ┌─────────────────────────────────────────────────────────────────┐  │  │
│  │  │ X-Labels (field names)                                          │  │  │
│  │  └─────────────────────────────────────────────────────────────────┘  │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ LAYER 2: VERTICAL SCROLL (z-index: 2)                                 │  │
│  │ position: absolute, top: topHeaderHeight, bottom: xAxisHeight         │  │
│  │ overflowY: scroll, overflowX: hidden                                  │  │
│  │                                                                       │  │
│  │  ┌────────────────────────┬───────────────────────────────────────┐  │  │
│  │  │ LEFT FIXED AREA        │ Transparent sizing div               │  │  │
│  │  │ ┌────────────────────┐ │ (drives vertical scrollbar height)   │  │  │
│  │  │ │ Left Facet Labels  │ │                                       │  │  │
│  │  │ │ (LeftFacetLabels)  │ │                                       │  │  │
│  │  │ ├────────────────────┤ │                                       │  │  │
│  │  │ │ Y-Label Column     │ │                                       │  │  │
│  │  │ │ (rotated text)     │ │                                       │  │  │
│  │  │ ├────────────────────┤ │                                       │  │  │
│  │  │ │ Y-Axes (YAxes)     │ │                                       │  │  │
│  │  │ │ Observable Plot    │ │                                       │  │  │
│  │  │ └────────────────────┘ │                                       │  │  │
│  │  └────────────────────────┴───────────────────────────────────────┘  │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ RESIZE OVERLAY (z-index: 100, pointerEvents: none)                    │  │
│  │ GridResizeOverlay - handles positioned at gridlines                   │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  [Reset Grid Size] button (if user has resized)                            │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

### **Data Flow Diagram**

```
┌──────────────────────────────────────────────────────────────────┐
│                    FROM ChartArea                                 │
│  Props: grid (GridResultModel), data, onPlotRenderComplete       │
└─────────────────────────────┬────────────────────────────────────┘
                              │
                              ▼
┌──────────────────────────────────────────────────────────────────┐
│                    ChartGrid.tsx                                  │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ useDeferredValue(grid)                                     │  │
│  │  • Prevents intermediate "half-ready" renders              │  │
│  │  • Shows old grid while new one is being prepared          │  │
│  │  • isTransitioning = gridProp !== grid                     │  │
│  └────────────────────────────────────────────────────────────┘  │
│                              │                                   │
│              ┌───────────────┼───────────────┐                   │
│              ▼               ▼               ▼                   │
│  ┌──────────────────┐ ┌──────────────┐ ┌──────────────────────┐  │
│  │ useStabilization │ │ useCellSize  │ │ useRowHeight         │  │
│  │  • Prevents      │ │ Overrides    │ │ Calculation          │  │
│  │   layout thrash  │ │  • user      │ │  • ResizeObserver    │  │
│  └──────────────────┘ │   widths     │ │  • min height        │  │
│                       │  • user      │ └──────────────────────┘  │
│                       │   heights    │                           │
│                       │  • reset     │                           │
│                       └──────────────┘                           │
│              │               │               │                   │
│              └───────────────┼───────────────┘                   │
│                              ▼                                   │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ useChartGridLayout                                         │  │
│  │  • columns, rows from grid.layout                          │  │
│  │  • plotTemplateColumns (CSS grid-template)                 │  │
│  │  • plotRowsSpec (row heights)                              │  │
│  │  • dynamicXAxisPx, dynamicYAxisPx (gutter sizes)           │  │
│  │  • leftFixedWidthPx (labels + Y-axis)                      │  │
│  │  • topHeaderHeight (facet headers)                         │  │
│  └────────────────────────────────────────────────────────────┘  │
│                              │                                   │
│              ┌───────────────┼───────────────┐                   │
│              ▼               ▼               ▼                   │
│  ┌──────────────────┐ ┌──────────────┐ ┌──────────────────────┐  │
│  │ useScrollSync    │ │ useContainer │ │ DOM Refs             │  │
│  │  • scrollOffsets │ │ Dimensions   │ │  • containerRef      │  │
│  │  • onWheelCapture│ │  • width     │ │  • hScrollRef        │  │
│  │  • translateY    │ │  • height    │ │  • vScrollRef        │  │
│  │   sync           │ └──────────────┘ │  • plotsTranslateRef │  │
│  └──────────────────┘                  │  • plotGridRef       │  │
│                                        └──────────────────────┘  │
└─────────────────────────────┬────────────────────────────────────┘
                              │
                              ▼ Props
┌──────────────────────────────────────────────────────────────────┐
│                    MultiPlotGrid.tsx                              │
│  Assembles the three-layer structure from:                       │
│   • TopFacetLabels, PlotArea, XAxes (Layer 1)                    │
│   • LeftFacetLabels, YAxes (Layer 2)                             │
│   • GridResizeOverlay                                            │
└─────────────────────────────┬────────────────────────────────────┘
                              │
             ┌────────────────┼────────────────┐
             ▼                ▼                ▼
┌────────────────────┐ ┌──────────────┐ ┌──────────────────────────┐
│ PlotArea           │ │ XAxes/YAxes  │ │ FacetLabels              │
│  • CSS Grid layout │ │ • Standalone │ │ • TopFacetLabels         │
│  • ObservablePlot  │ │   axis-only  │ │ • LeftFacetLabels        │
│    cells           │ │   plots      │ │ • Hierarchical spans     │
│  • suppressAxes()  │ │ • Domain     │ └──────────────────────────┘
│    removes axes    │ │   matching   │
│    from cell plots │ └──────────────┘
└────────────────────┘
             │
             ▼
┌──────────────────────────────────────────────────────────────────┐
│                    ObservablePlot                                 │
│  • Renders individual Plot.plot() to SVG                         │
│  • Sized by a shared singleton ResizeObserver (useElementSize)   │
│  • Calls onPlotRenderComplete(plotId) when done                  │
└──────────────────────────────────────────────────────────────────┘
```

---

### **Hook Responsibilities**

| Hook | Purpose | Key State |
|------|---------|-----------|
| `useChartGridLayout` | All layout math: grid dimensions, gutters, templates | `LayoutCalculations` |
| `useScrollSync` | Keeps Layer 1 plots in sync with Layer 2 vertical scroll; forwards wheel and vertical touch drags on Layer 1 to Layer 2 | `scrollOffsets`, `onWheelCapture` |
| `useCellSizeOverrides` | User can drag gridlines to resize cells; sizes persist per sheet (`panelLayout.cellSizes`) while the layout signature matches. Right-click → "Reset Facet Sizes" clears them | `userCellWidth`, `userCellHeight`, `handleReset` |
| `useRowHeightCalculation` | Computes row height from container / row count | `rowHeightPx` |
| `useContainerDimensions` | ResizeObserver tracking container size | `{ width, height }` |
| `useStabilization` | Prevents rapid re-layout during transitions | `pendingRowHeightRef` |
| `useDoubleTap` | Touch double tap on a cell opens Zoom facet directly (tablet only; desktop uses the right-click menu) | capture-phase pointer handlers |
| `useAxisRangeDrag` | Mouse drag of an end of a value scale, with click threshold and Escape | `drag`, `startDrag`, `takeDragClick` |
| `useAxisRangePreview` | The dragged end, kept after the release until the redrawn grid arrives | `AxisRangePreview` |

---

### **External Connections**

**Props from ChartArea:**
- `grid: GridResultModel` — The generated grid result with `cells`, `layout`, and optional `headers`
- `data: QueryResult` — Raw data (currently unused in ChartGrid, data is embedded in cell options)
- `onPlotRenderComplete` — Callback to coordinate rendering completion
- `onAxisRangeChange` — Saves a fixed axis range (field override, one undo step). Only `ChartArea` passes it; without it (`SheetView`, dashboards) ranges are shown but cannot be edited
- `categoryAxisActions` — Filters by categories selected on an axis (`useFilterActions`) and changes their order (`useCategoryOrderActions`). Also only from `ChartArea`; without it nothing can be selected

**Renders:**
- `ObservablePlot` — The actual Observable Plot renderer (for plot cells). If drawing fails, it clears the cell, shows `ChartErrorMessage` and still reports the plot as complete; the next successful draw removes the message. An axis strip that fails stays empty
- `PieSvgRenderer` — Custom SVG renderer for pie cells

**Imports from:**
- `chartLayoutConfig` — Constants: `MIN_GRID_ROW_PX`, `MIN_GRID_COLUMN_PX`, `GRID_DIVIDER_COLOR`, gutter sizes. The scrollbar gutters (`VERTICAL_SCROLLBAR_GUTTER_PX`, `HORIZONTAL_SCROLLBAR_GUTTER_PX`) are platform-aware: the real scrollbar thickness is measured once at module load and clamped to a minimum default, so overlay-scrollbar platforms (macOS) and jsdom keep the legacy values while classic-scrollbar platforms (Windows) reserve the correct width.
- `observable-plot-generator/gridModel` — `GridResultModel` type and helpers

---

### **Key Patterns**

1. **Three-layer scrolling** — Horizontal and vertical scrolling are separated to allow fixed Y-axes while plots scroll horizontally
2. **Transform-based sync** — `translateY(-scrollTop)` keeps plots aligned with vertical scroll without re-rendering
3. **External axes** — Axes are rendered separately from plots using `suppressAxes()` to remove them from cells. Its result is memoized per cell: `ObservablePlot` only skips a redraw when the `options` reference is identical, so deriving a fresh object each render would re-run `Plot.plot()` and replace every cell's SVG whenever `PlotArea` re-renders, for whatever reason
4. **useDeferredValue** — React 18 feature to defer spec updates, showing old chart during transitions
5. **Aggressive memoization** — All components use `React.memo` with custom comparators to prevent re-renders
6. **User resize** — `GridResizeOverlay` provides drag handles on gridlines for manual cell sizing. The category axis of bar, tick, box and gantt charts has no handle (`plotResizePolicy`); Band thickness sizes it instead
7. **Sticky facet values** — Facet value labels (`facetLabels/FacetValueLevel`) use `position: sticky` so a label spanning many rows/columns stays at the visible edge of its scroll layer while its segment is on screen (left values: vertical layer, top values: horizontal layer). Offsets follow the alignment along the scroll axis: start → leading edge, end → trailing edge, center → both. Value cells use `overflow: clip` (not `hidden`, which would make each cell the sticky label's scroll container), and the label never fills its cell along the scroll axis, otherwise it has no room to move
8. **Map pan/zoom** — Map cells declare `geo` viewport axes keyed per cell (`lon@plotId`; the lat axis is in Mercator y, so pan/zoom is linear), so the shared viewport gestures, WASD and the CSS preview act on one facet only, and `independentDomains` doesn't lock them. Map axes zoom together (`lockAspect`), keeping the frame's aspect ratio. Projected plots have no x/y scale; a map fills its frame, so `axisFrame` spans the whole svg, and the preview reads the shown range from `geo.drawn(w, h)`; `geo.home(w, h)` is the axis's natural (reset) range. Map cells render without external axis gutters (`__hideExternalAxes`)
9. **Fixed axis range** — `AxisRangeControl` lies over each scale whose axis the chart declares as a value axis (`getValueAxes`, see the generator's `ARCHITECTURE.md`, section 7). A click opens the popover, which also sets where the axis starts; with the mouse the ends can be dragged, which only redraws the numbers until the release. `PlotArea` clips a cell along such an axis only if its marks reach beyond the range (`clipsAxis`), since a dot right at the end would be cut in half otherwise
10. **Resize handles and touch** — On tablets the handles' hit areas (24 px) cover most of a Y scale. A touch that stays in place is passed on to what lies below them (`GridResizeHandle`). A press without movement ends with delta 0 and must keep automatic sizes
11. **Selecting categories** — `CategoryAxisControl` lies over each scale whose axis the chart declares as a category axis (`getCategoryAxes`). One layer covers the scale and finds the category from the pointer position, so an axis with thousands of categories adds no elements. The selection lives in a store in context (`CategorySelectionProvider`), so a click re-renders the controls only. It is cleared by a new grid (except after sorting or moving), Escape, and a click outside `[data-category-selection]`. With the mouse, categories can be dragged along the scale (`useCategoryDrag`); the chart is redrawn on release only. Facet headers (`facetLabels/FacetLevel`) can be selected and dragged in the same way if the grid's header level has a field with categories; there the elements themselves tell the places, and a drag stays among the headers of the same parent
