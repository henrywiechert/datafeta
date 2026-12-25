# Beeswarm: a third distribution chart, and duplicate rows in distributions

**Status (Dec 25, 2026):** plan approved by the user. Step 1 is done (Dec 26). Whether tick strips should keep it is open again, see "Duplicate rows".

## Problem

- **No view of single rows and density together.** A tick strip shows every value, but equal and close values cover each other. A box plot shows five numbers and hides the shape. A beeswarm places one dot per row side by side, so the width of the swarm shows how many rows there are around a value.
- **Distribution charts lose duplicate rows.** On tables over 5,000 rows, the server returns each combination of value and category once. A beeswarm would show the wrong shape. Charts that exist today are affected as well (see "Duplicate rows").

## Decisions

Decided by the user (Dec 25, 2026):

- A swarm that does not fit its band is **squeezed**, so dots may overlap. Bands do not become wider for it.
- The fix for duplicate rows **includes tick strips**.

Proposed with this plan and confirmed by the user (Dec 26, 2026):

| Topic | Proposal |
|---|---|
| Place in the UI | Third entry, "Beeswarm", in the Distribution menu, next to Tick-Strip and Box-Plot. No new chart type |
| Dot size | The Size slider sets the largest radius, 3 px by default. Dots shrink down to 1.5 px before the swarm is squeezed |
| Size field | Ignored, as for tick strips |
| Number of dots | At most 10,000 per chart (tick strips: 50,000). Lower limits in the settings still apply |
| Large tables | Sampling keeps the smallest and largest value of each category, also for tick strips |
| Density chart | Gets the fix for duplicate rows too, as it uses the same kind of query |

## Duplicate rows

### Before step 1

`generateOptimizationHints` set `enable_global_distinct` for every query without measures. The server follows it for tables of at least 5,000 rows (`small_table_threshold`). Measured with 6,000 rows that hold 3 different value/category pairs:

| Query | Rows returned |
|---|---|
| As the app sends it | 3 |
| With `enable_global_distinct: false` | 6,000 |

Other places that remove duplicates:

- **Rounding** (`AdaptiveRoundingStrategy`, off by default in the settings) adds its own `DISTINCT`, also when the hint is off.
- **The local DuckDB path** (`queryExecutionOrchestrator.ts`, cache hit) always set `distinct: true` for queries without measures.

Effect on the charts, for tables over 5,000 rows with repeated values:

| Chart | Effect |
|---|---|
| Tick strip | None: the ticks look the same. The first version of this plan said that their reference lines are wrong, but they have none: overlays are only offered where both axes are continuous |
| Density | The curve ignored how often a value occurs. Right after step 1, checked in the app |
| Box plot | Not affected, the server computes it from all rows |
| Scatter, and tick strips with two continuous axes | Their reference lines are computed from the returned rows, so they are wrong. Not part of this plan, see "Later" |

### Change

- A query **without measures and with continuous dimensions on exactly one axis** keeps all rows: no DISTINCT hint and no rounding hints (`needsDuplicateRows` in `utils/distributionUtils.ts`). The box plot query uses the same check of the axes, `isDistributionShape`, which existed twice before.
- **Gantt and pie are left out.** They are never sampled, so only DISTINCT limits their rows.
- The local path follows the hint of the query instead of always using DISTINCT.

**Open:** tick strips gain nothing from this themselves. They get more rows, and are sampled on tables over 50,000 rows even if there are few different values. In return, switching between tick strip and beeswarm needs no new kind of query. The alternative is to keep DISTINCT for tick strips.

### Sampling

Without DISTINCT, the limit applies to all rows instead of the different ones. A table with 1 million rows but 30,000 different values is drawn completely today and would be sampled to 50,000 rows afterwards. Rare values, and with them the ends of a strip, could disappear and change with each query.

- **The ends stay.** The stratified sampling draws the row with the smallest and the one with the largest value of each category first, so they count towards the limit. Only one row each, as many equal smallest values would crowd out the others. With a discrete color, this applies per color instead of per category. Random sampling without a category became `preserve_extremes`. The server (`result_budget_applier.py`) and the local SQL (`localSqlBuilder.ts`) do the same. On 10 million rows in DuckDB, the query takes 3.4 s instead of 2.1 s.
- **Rare values between the ends can still be missing** on tables over 50,000 rows. This is the price for the right density. The "S" pill shows that a chart is sampled. It missed samples with several categories, as their shares are rounded down (49,999 of 50,000 rows); it now compares with the full size that the rows carry (`total_cnt`).
- **The sample is proportional to the categories.** Only a discrete color guarantees each color a minimum number of rows.

## Layout

### Why not `Plot.dodgeX` / `dodgeY`

Plot's dodge replaces the position on the category axis by one measured from the edge or the middle of the frame. All categories would end up in one swarm. Plot expects one facet per category instead, but here the categories are a band scale that the axis, the selection and the facet grid rely on.

### Own layout

`utils/swarmLayout.ts` has pure functions without Plot. A mark around `Plot.dot` calls them in a `Plot.initializer`, where the pixel positions are known. It runs again on each redraw, so zooming and resizing lay the dots out anew.

1. Sort the dots of each category by value, so the same rows always give the same picture.
2. Estimate the width with binned stacking and choose the largest radius that fits, between 3 px (or the Size slider) and 1.5 px. The radius is the same for all categories.
3. Lay out each category around the middle of its band, with the algorithm of Plot's dodge (`interval-tree-1d` is installed as a dependency of Plot and would become a direct one).
4. If the widest swarm is wider than its band, scale all distances by one factor. The widths of the categories stay comparable.

Over 2,000 dots in a category, the chart uses binned stacking for all of them: dots are assigned to steps of one dot diameter and stacked from the middle outwards. It looks more regular, but takes almost no time.

Measured for normally distributed values along 700 px. A default band is 40 px (`BAR_STEP_PX`), 36 px without the padding:

| Dots | Radius | Swarm | Width | Binned stacking | Width |
|---|---|---|---|---|---|
| 50 | 3 px | 1 ms | 27 px | 0.1 ms | 20 px |
| 100 | 3 px | 1 ms | 44 px | < 0.1 ms | 34 px |
| 500 | 3 px | 2 ms | 159 px | 0.1 ms | 118 px |
| 1,000 | 1.5 px | 4 ms | 99 px | 0.1 ms | 91 px |
| 2,000 | 3 px | 27 ms | 475 px | 0.1 ms | 412 px |
| 5,000 | 3 px | 181 ms | 1,137 px | 0.2 ms | 972 px |
| 10,000 | 1.5 px | 429 ms | 705 px | 0.4 ms | 611 px |

**Known limit:** each cell of a facet grid is a plot of its own, so radius and squeezing are chosen per cell. Widths can be compared within a cell, but not between cells.

### Appearance

- Color works as for tick strips, with a field or a fixed color.
- The dots are visible marks, so tooltips and highlighting work on them directly. The transparent hover dots of the tick strip are not needed.
- The zoom dialog enlarges dots after the layout (`scaleMarkSizes.ts`), which would make them overlap. The dots get `MARK_FIXED_SIZE_CLASS`.

## Where the variant is used

`DistributionVariant` gets the value `'beeswarm'`. Older versions of the app do not know it and draw a tick strip, as they only check for `'box-plot'`.

A beeswarm keeps the cell types `tickX` / `tickY` and only draws other marks. Orientation, resizing, category axis, reference lines and limits then work as for tick strips.

| Place | Change |
|---|---|
| `tickStrip.ts` | Draws the swarm instead of ticks and hover dots. Reached from `chartRules.ts`, `barUnified.ts` and `cellCharts.ts` |
| `barFacetGenerator.ts` | Has its own copy of the tick strip (`buildTickStripOptions`). Both copies call one shared function for the marks |
| `cellCharts.ts` | `handleTickX` and `handleTickY` pass only a part of the context; the variant has to be added |
| `chartTypeClassifier.ts` | Limit of 10,000 dots. `isTickStrip` is only true without a category, so the variant has to be checked for charts with categories too |
| `ChartTypeControl.tsx` | Menu entry, icon, tooltip text |
| `sheetConfigHash.ts`, saved configurations | Already contain the variant; to be covered by a test |

## Steps

Each step is usable on its own and is committed by the user before the next one starts.

1. **Duplicate rows (done):** hints, local path and sampling that keeps the ends. The effect: right density curves on tables over 5,000 rows.
2. **Layout:** `swarmLayout.ts` with tests. Nothing visible yet.
3. **Chart:** the variant, the shared marks, the limit and the menu entry.
4. **Documentation:** `docs/building-charts/chart-types.md` (which has no section on box plots either), the generator's `ARCHITECTURE.md` and `CHART_TYPES.md`.

## Tests

- **Queries:** hints for continuous fields on one axis, on both axes and with measures; rounding switched on; the SQL run on DuckDB returns all duplicates for a table over 5,000 rows; server and local path return the same rows.
- **Sampling:** the smallest and largest value of each category are in the sample; the limit holds; the categories keep their proportions.
- **Layout:** no overlap while the swarm fits; never wider than the band; one factor for all categories; same rows in another order give the same picture; equal values; one dot; NULL; dates; both orientations.
- **Chart:** each of the four drawing paths draws dots for the variant; tick strip and box plot are unchanged; a saved sheet keeps the variant.
- **In the running app**, as marks are mocked in unit tests: with and without categories, facets, color, tooltips, reference lines, zooming, resizing, category selection, and a table over 50,000 rows.

## Risks

- **Step 1 changes existing charts.** Density curves change, because they were wrong. Tick strips on tables over 50,000 rows can become sampled where they were complete before.
- **More rows are transferred** for tables between 5,000 and 50,000 rows, up to the limit that applies today.
- **Redraws while zooming** repeat the layout. In the worst case (five categories of 2,000 dots) that is about 140 ms, estimated from the table above. If it is noticeable, the limit for binned stacking goes down.

## Later

- A box or a median line per category over the swarm. Exact values need the query of the box plot in addition to the rows.
- Radius and squeezing shared between the cells of a facet grid.
- Dot size by a field.
- Facets of a density chart: each cell has its own X range, but the axis below shows that of the first cell. Older bug, found while checking step 1.
- Duplicate rows in scatter charts: drawing them twice adds nothing, but reference lines, density and hexbin overlays are computed from the returned rows.
