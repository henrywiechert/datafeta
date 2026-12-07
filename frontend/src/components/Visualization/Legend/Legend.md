# Legend Module

The **Legend** module displays a color legend for the visualization when a color field is active. It supports both categorical (discrete) and continuous color scales.

---

## Module Structure

```
Legend/
├── ChartLegends.tsx          # The legends of one chart (color, background, shape, line style, size)
├── LegendPanel.tsx           # Main legend component (with filter-from-legend support)
├── BackgroundLegendPanel.tsx  # Facet background colour legend
├── SizeLegendPanel.tsx       # Size legend (discrete list or continuous sample strip)
├── LegendColumn.tsx          # Resizable, collapsible legend Panel + SplitHandle (editor and dashboard)
├── LegendStack.tsx           # Scroll container for stacked legend panels
│                             # (also holds the shown-filter cards, see Filters/ShownFilters.tsx)
└── LegendPanel.module.css    # Scoped styles
```

---

## Component: LegendPanel

### Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `colorField` | `Field \| null` | — | The field used for color encoding |
| `queryResult` | `QueryResult \| null` | — | Query result containing data for scale derivation |
| `colorScheme` | `string` | `'tableau10'` | Color scheme ID from `colorSchemes.ts` |
| `colorBias` | `number` | `0` | Bias for continuous color scales (-1 to 1) |
| `onFilterAction` | `(action, values, allDomainValues) => void \| undefined` | `undefined` | Callback for "Keep only" / "Exclude" filter actions. When `undefined` items are non-interactive |

### Behavior

- Returns `null` if no `colorField` or no valid scale can be derived
- Automatically detects categorical vs. continuous based on `deriveColorScaleInfo()`
- Updates reactively when color field, scheme, bias, or query result changes
- **Interactive mode (discrete only):** When `onFilterAction` is provided, legend items support selection and a right-click context menu

---

## Visual Rendering

### Categorical (Discrete) Legend

```
┌─────────────────────────┐
│ Color: category_name    │  ← Header with field name
├─────────────────────────┤
│ ■ Value A               │  ← Color swatch + label (clickable when interactive)
│ ■ Value B  ← selected   │  ← Highlighted background when selected
│ ■ Value C               │
│ ...                     │
└─────────────────────────┘
         ↓ right-click on selected item
┌─────────────────┐
│ Keep only       │  ← Context menu (reuses ContextMenu component)
│ Exclude         │
└─────────────────┘
```

- Each unique value gets a color swatch from the scheme
- Labels are formatted (numbers get locale formatting, nulls show "NULL")
- **Selection model:** Click = single select, Ctrl/Cmd+click = toggle (multi-select)
- **Context menu:** Right-click on a selected item opens "Keep only" / "Exclude"
- **Keep only:** Creates/updates a discrete filter with only the selected categories
- **Exclude:** Creates/updates a discrete filter with all categories *except* the selected ones

### Continuous Legend

```
┌─────────────────────────┐
│ Color: measure_name     │  ← Header with field name
├─────────────────────────┤
│ ████████████████████    │  ← Gradient bar
│ 0          1,234,567    │  ← Min/max labels
└─────────────────────────┘
```

- CSS gradient generated from color scheme range
- Shows actual min/max values from data (via `colorScale.rawMin`/`rawMax`)

### Size Legend

`SizeLegendPanel` draws each size at the pixel size the chart uses. Its data
comes from `deriveSizeLegendInfo()` (`sizeUtils.ts`), which shares the domain
derivation with `createSizeScale()`, so legend and marks cannot drift apart.

The glyph follows the chart type (`getSizeLegendGlyph()`):

| Chart type | Glyph |
|------------|-------|
| scatter, table | circle with the mark's radius |
| line | line segment with the mark's stroke width |
| heatmap | square as its share of a reference cell |
| bar, tick, gantt, pie, cdf, density | no size legend (size does not scale individual marks there) |

```
Discrete                        Continuous
┌─────────────────────────┐     ┌─────────────────────────┐
│ Size: Region            │     │ Size: SUM(Sales)        │
├─────────────────────────┤     ├─────────────────────────┤
│   ·    East             │     │ · ∘ ○ ◯ ⬤               │  ← 5 samples, min → max
│   ○    North            │     │ 1,204          98,530   │  ← min/max labels
│   ◯    West             │     └─────────────────────────┘
│   ·    NULL             │
└─────────────────────────┘
```

- **Discrete:** one entry per value in scale order (alphabetical), plus a
  NULL entry when nulls are present (drawn at the size nulls get). Rendered by
  `DiscreteEncodingLegendPanel`, so Keep only / Exclude work as on the shape
  legend.
- **Continuous:** five glyphs sampled at even steps from the data minimum to
  maximum (one when they are equal); non-interactive.
- Glyphs are drawn at true size; a wide size range scrolls horizontally.
- Per-measure size overrides are not reflected; the legend shows the sheet's
  size field.

---

## Data Flow

```
colorField + queryResult + colorScheme + colorBias
                    │
                    ▼
        deriveColorScaleInfo()
        (colorSchemeUtils.ts)
                    │
                    ▼
         ┌─────────┴─────────┐
         │                   │
    kind: 'categorical'  kind: 'continuous'
         │                   │
         ▼                   ▼
   discreteItems        continuousLegend
   (label + color        (gradient, min, max)
    + raw value)[]              │
         │                      │
         ├──────────┬───────────┘
         │          │
         ▼          ▼
    LegendPanel UI (render)
         │
         │ user selects items + right-clicks
         ▼
    onFilterAction('keep' | 'exclude', values, allDomainValues)
         │
         ▼
    handleLegendFilterAction (useFilterActions, wired by useChartPipeline)
         │
         ├── existing filter? ──► updateExistingDiscreteFilter()
         │                           (filterActions.ts)
         └── no filter? ──────► addFieldAsDiscreteFilter()
                                    (filterActions.ts)
         │
         ▼
    SET_FILTER_CONFIGURATION + APPLY_FILTERS dispatches
         │
         ▼
    Query re-executes, chart updates
```

---

## External Connections

| Connection | Direction | Description |
|------------|-----------|-------------|
| `ChartLegends` | ← | Renders `LegendPanel` when the chart has a color field and rows; passes `onFilterAction` and `onHighlightChange` for discrete fields only. Its data comes from `useChartPipeline().legends` |
| `ChartArea` | ← | Renders `ChartLegends` below the shown-filter cards inside `LegendColumn` |
| `SheetView` | ← | Renders `ChartLegends` inside `LegendColumn` (dashboard tiles) |
| `colorSchemeUtils` | → | Uses `deriveColorScaleInfo()` to compute scale |
| `colorSchemes.ts` | → | Imports `DEFAULT_CATEGORICAL_SCHEME` |
| `fieldUtils` | → | Uses `getFieldDisplayName()` for header label |
| `ContextMenu` | → | Reuses the shared context menu component for "Keep only / Exclude" popup |
| `filterActions.ts` | → (via ChartArea) | `addFieldAsDiscreteFilter()` / `updateExistingDiscreteFilter()` to create/update filters |
| `types.ts` | → | `Field`, `QueryResult` types |

---

## CSS Classes

| Class | Description |
|-------|-------------|
| `.container` | Flex column, full height, light background |
| `.header` | Title bar with field name |
| `.content` | Scrollable area for legend items |
| `.gradientLegend` | Container for continuous gradient |
| `.gradientBar` | The actual gradient visualization |
| `.gradientLabels` | Min/max label row |
| `.legendItem` | Single categorical item row |
| `.legendItemInteractive` | Adds cursor pointer and hover effect (only when `onFilterAction` is provided) |
| `.legendItemSelected` | Highlighted background for selected items |
| `.colorSwatch` | 16×16 color box |
| `.legendLabel` | Text label with truncation |

---

## Usage

```tsx
// In ChartArea.tsx
const { legends } = useChartPipeline(fullscreenWrapperRef);
...
<LegendColumn>
  <ShownFilters />
  <ChartLegends {...legends} />
</LegendColumn>
```

`LegendColumn` goes after the plot's `Panel` in a horizontal panel group. It
can be resized with the handle and collapsed to a "Legend" rail (double-click
the handle, its hover button, or the rail to expand). Width
(`panelLayout.legendWidth`) and collapsed state (`panelLayout.legendCollapsed`)
are stored per sheet, so the editor and a dashboard tile showing the same sheet
share them.

`ChartLegends` renders each legend only when its channel has a field and the
query returned rows, and never in the raw-rows table view. The size legend
additionally needs a chart type that sizes individual marks. The
`onFilterAction` callback is only provided for discrete color fields, keeping
continuous legends non-interactive. Shown filters are not part of
`ChartLegends`: the editor stacks them above it, and a dashboard gives them
their own panel.
