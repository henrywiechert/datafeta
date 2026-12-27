# Faceting Module

Orchestrates faceted (small multiples) chart generation for Observable Plot.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           Entry Points                                   │
│  ┌─────────────────┐   ┌──────────────────┐   ┌────────────────────┐   │
│  │  planFacets()   │   │ validateFacets() │   │ generateFacetedGrid│   │
│  │  (facetPlanner) │   │ (facetValidation)│   │ (facetGenerator)   │   │
│  └────────┬────────┘   └────────┬─────────┘   └─────────┬──────────┘   │
│           │                     │                       │               │
└───────────┼─────────────────────┼───────────────────────┼───────────────┘
            │                     │                       │
            ▼                     ▼                       ▼
┌───────────────────────────────────────────────────────────────────────┐
│                        facetCoordinator.ts                             │
│  ┌─────────────────────────────────────────────────────────────────┐  │
│  │ coordinateFacetedGrid() - Chart-type agnostic orchestration     │  │
│  │                                                                  │  │
│  │  • Computes facet combinations (row × column)                   │  │
│  │  • Computes shared domains across all facets                    │  │
│  │  • Filters data per facet cell                                  │  │
│  │  • Delegates to CellGenerator (strategy pattern)                │  │
│  │  • Assembles final grid layout                                  │  │
│  └─────────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────────┘
            │
            ▼
┌───────────────────────────────────────────────────────────────────────┐
│                        Supporting Modules                              │
│  ┌───────────────┐  ┌───────────────┐  ┌────────────┐  ┌───────────┐ │
│  │ facetDomains  │  │  facetGrid    │  │ facetUtils │  │ barFacet  │ │
│  │ (domain calc) │  │ (layout calc) │  │ (shared)   │  │ Generator │ │
│  └───────────────┘  └───────────────┘  └────────────┘  └───────────┘ │
└───────────────────────────────────────────────────────────────────────┘
```

---

## Pipeline Flow

```
1. planFacets()          → Decides which discrete fields become facets
                           (returns FacetPlan or null)
                           
2. validateFacetCounts() → Checks facet counts don't exceed limits
                           (prevents browser overwhelm)
                           
3. generateFacetedGrid() → Generates the actual chart grid
   │
   ├─► deriveChartConfig()     → Determines bar orientation, category axis
   │
   └─► coordinateFacetedGrid() → Main orchestration
       │
       ├─► computeSharedDomainsForFaceting() → Shared scales
       ├─► filterRowsByFacets()              → Per-cell data
       ├─► CellGenerator(cellData)           → Per-cell plots
       └─► computeGridLayout()               → Final layout
```

---

## File Responsibilities

### `facetPlanner.ts`
**Entry point** - Analyzes fields to determine faceting strategy.

```typescript
planFacets(context) → FacetPlan | null
```

- X discrete dimensions → column facets
- Y discrete dimensions → row facets
- Returns `null` if no discrete dimensions

---

### `facetValidation.ts`
**Guard** - Prevents rendering too many facets.

```typescript
validateFacetCounts(context, plan) → FacetValidationResult
```

- Limit: 500 facets per direction (`FACET_LIMIT`), counted as observed value combinations
- Returns which direction(s) exceed limits
- Used by UI to show `FacetLimitDialog`

---

### `facetGenerator.ts`
**Chart-type-specific** generator entry point.

```typescript
generateFacetedGrid(context, plan) → PlotResult
```

Two paths:
1. **Bar/Tick Strip** → Uses `createBarCellGenerator()` from `barFacetGenerator.ts`
2. **Generic (scatter, line)** → Uses inline `cartesianCellGenerator`

---

### `facetCoordinator.ts`
**Core orchestrator** - Chart-type agnostic.

```typescript
coordinateFacetedGrid(config) → PlotResult
```

Responsibilities:
- Build facet combinations per axis (only value combinations present in the data, see below)
- Compute shared domains (ensuring consistent scales)
- Handle independent domains per row/column if configured
- Loop through all cells, filter data, call `CellGenerator`
- Assemble final grid with positions

**Key Types:**
```typescript
type CellGenerator = (cellData, context, sharedDomains, position, facetContext) => CellResult;

interface CellResult {
  plots: PositionedPlot[];
  columns: number;
  rows: number;
  columnSizes?: Array<number | 'fr'>;
  rowSizes?: Array<number | 'fr'>;
}
```

---

### `barFacetGenerator.ts`
**Specialized generator** for bar charts and tick strips.

```typescript
createBarCellGenerator(...) → CellGenerator
```

Handles:
- Multi-measure bar charts (multiple bars per facet)
- Tick strips (continuous dimension visualization)
- Category normalization (Date → string for band scales)
- Label rendering
- Tooltips with facet context

---

### `facetDomains.ts`
**Domain computation** for consistent scales across facets.

```typescript
computeSharedDomainsForFaceting(data, xFields, yFields, ...) → SharedDomains
```

Computes:
- Measure domains (min/max for continuous values)
- Numeric domains (for dimensions)
- Categorical domains (for band scales)
- Color scale (categorical or sequential)

---

### `facetGrid.ts`
**Layout computation** for grid positioning.

```typescript
computeGridLayout(baseCols, baseRows, colFacetTracks, rowFacetTracks) → GridLayout
computeFacetLabels(rowFields, colFields, ...) → FacetLabels
```

---

### `facetUtils.ts`
**Shared utilities** used across the module.

| Function | Purpose |
|----------|---------|
| `detectBarChartConfiguration()` | Detect bar/tick strip and category axis |
| `filterRowsByFacets()` | Filter data for a specific facet cell |
| `buildObservedFacetCombos()` | Build facet value combinations present in the data |
| `observedDomainValues()` | Keep the domain values that occur in a set of rows |
| `uniqueValuesForField()` | Get sorted unique values for a field |

---

## Strategy Pattern: CellGenerator

The `CellGenerator` type enables chart-type-specific rendering while keeping the coordination logic generic:

```typescript
// Bar chart cell generator
const barCellGen = createBarCellGenerator(xFields, yFields, ...);

// Generic cartesian cell generator (inline)
const cartesianCellGen: CellGenerator = (cellData, ctx, domains, pos) => {
  const plots = generateCartesianPlots(config);
  return { plots, columns: xCount, rows: yCount };
};

// Same coordinator handles both
coordinateFacetedGrid({
  context,
  plan,
  cellGenerator: barCellGen, // or cartesianCellGen
});
```

---

## Nested (Sparse) Facet Combinations

With multiple facet fields on one axis (e.g. rows: Region › City), each axis
lists only the value combinations that occur in the query result, not the
Cartesian product of all values (`buildFacetSpace` → `buildObservedFacetCombos`).
A city that only exists under `East` therefore gets no row under `West`.

- Ordering is lexicographic by each level's sorted unique values, so a fully
  populated facet space renders exactly as a Cartesian product would.
- Every remaining facet row and column contains data in at least one cell.
  Individual cells can still be empty when a row combination and a column
  combination both exist but never together (the grid stays aligned).
- Hierarchical headers use `rowsOrderedValueTuples` / `colsOrderedValueTuples`
  to merge spans, so outer groups can have different numbers of inner values.
- `validateFacetCounts()` counts the same observed combinations, so the facet
  limit reflects the grid that is actually rendered.
- The table chart (`tableGrid.ts`) shares `buildFacetSpace` and behaves the same.

### Rows with a value to draw

In mark charts, "occurs in the query result" means: in a row that puts a mark
on a value axis (`createValueToDrawTest`). On every axis with continuous fields
one of them must have a value, so a bar needs its measure and a point both
coordinates.

- A group whose values are all NULL (e.g. `MIN` over NULLs) gets no facet
  row/column, and no category slot in a bar layout (also without facets).
- Zero is a value. `SUM` and `AVG` come back as 0 for a group without values,
  so such a group keeps its facet and slot.
- The cells still receive all of their rows from `FacetDataIndex`.
- Every row counts when the result has no column of a continuous axis field
  (heatmap, box-plot summary) or when no row has a value at all.
- The table chart lists every row: there a NULL group is content. For the same
  reason the query result keeps rows whose columns are all NULL; charts and
  legends get the result without them (`withoutEmptyRows` in `useChartPipeline`).

---

## Compact Category Axes (Bar Layout)

Faceted bar-layout charts (bars, tick strips, box plots, and dot/line/area marks
on a category axis) carry the same idea into the category band. The bar path
passes `compactCategoryAxis` to the coordinator, so each facet along the
category axis lists only the categories that occur in it:

- Vertical charts (categories on X): per facet column. Horizontal (categories
  on Y): per facet row.
- The global category order (sorted values, or a measure sort over the full
  data) is kept; facets only drop values (`observedDomainValues`).
- Cells hand the narrowed domain to the cell generator through
  `sharedDomains.categorical`, and each facet column/row is sized from its own
  cells (`FacetTrackSizes`), so a facet is `categories × BAR_STEP_PX` wide (or
  tall) and bars keep the same thickness everywhere.
- Cells in one facet column (row) share that column's (row's) categories, since
  the axis is drawn once per grid column (row). A cell can still have empty
  slots for categories that only occur in other cells of the column.
- Facets in the other direction do not narrow the band: with only row facets on
  a vertical bar chart, every row shows all categories.
- A histogram (`completeBins`) keeps the empty bins between the first and the
  last one of a facet, and its steps are narrower than `BAR_STEP_PX` with many
  bins.
- Gantt, heatmap and the other chart types keep the full category domain.

---

## Independent Domains

Faceted charts can have independent scales per row or column:

```typescript
independentDomains: {
  x?: boolean;  // Each column has its own X scale
  y?: boolean;  // Each row has its own Y scale
}
```

When enabled:
- Per-column domains computed from column's data only
- Per-row domains computed from row's data only
- Color scale always remains global (for consistency)

---

## External Connections

| Consumer | Entry Point |
|----------|-------------|
| `observablePlotGenerator.ts` | `planFacets()`, `generateFacetedGrid()` |
| `useChartGeneration.ts` | `planFacets()`, `validateFacetCounts()` |
| `FacetLimitDialog.tsx` | `FacetValidationResult` type |
| `configBuilder.ts` | `computeSharedDomainsForFaceting()` |

---

## Test Coverage

- `__tests__/independentDomains.test.ts` - Tests independent domain behavior
