# Beeswarm: a third distribution chart, and duplicate rows in distributions

**Status (Dec 25, 2026):** plan approved by the user. All steps are done (Dec 26).

## Problem

- **No view of single rows and density together.** A tick strip shows every value, but equal and close values cover each other. A box plot shows five numbers and hides the shape. A beeswarm places one dot per row side by side, so the width of the swarm shows how many rows there are around a value.
- **Distribution charts lose duplicate rows.** On tables over 5,000 rows, the server returns each combination of value and category once. A beeswarm would show the wrong shape. Charts that exist today are affected as well (see "Duplicate rows").

## Decisions

Decided by the user (Dec 25, 2026):

- A swarm that does not fit its band is **squeezed**, so dots may overlap. Bands do not become wider for it.
- **Tick strips keep distinct rows** (Dec 26). They were part of step 1 at first, because this plan wrongly said that their reference lines were affected.

Proposed with this plan and confirmed by the user (Dec 26, 2026):

| Topic | Proposal |
|---|---|
| Place in the UI | Third entry, "Beeswarm", in the Distribution menu, next to Tick-Strip and Box-Plot. No new chart type |
| Dot size | The Size slider sets the largest radius, 3 px by default. Dots shrink down to 1.5 px before the swarm is squeezed |
| Size field | Ignored, as for tick strips |
| Number of dots | At most 10,000 per chart (tick strips: 50,000), adjustable in the query optimization settings since Dec 26. Lower limits in the settings still apply |
| Large tables | Sampling keeps the smallest and largest value of each category, also in tick strips with over 50,000 different values |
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
| Scatter, and tick strips with two continuous axes | Their reference lines are computed from the returned rows, so they were wrong. Not part of this plan, fixed Dec 27, 2026, see "Later" |

### Change

- **Density charts and beeswarms** keep all rows: no DISTINCT hint and no rounding hints (`needsDuplicateRows` in `utils/distributionUtils.ts`).
- **All other charts** keep distinct rows. In a tick strip, equal ticks cover each other. With all rows, tables over 50,000 rows would be sampled even if they have few different values.
- The local path follows the hint of the query instead of always using DISTINCT.

### Sampling

Without DISTINCT, the limit applies to all rows instead of the different ones, so more charts are sampled. Rare values, and with them the ends of a distribution, could disappear and change with each query.

- **The ends stay.** The stratified sampling draws the row with the smallest and the one with the largest value of each category first, so they count towards the limit. Only one row each, as many equal smallest values would crowd out the others. With a discrete color, this applies per color instead of per category. Random sampling without a category became `preserve_extremes`. The server (`result_budget_applier.py`) and the local SQL (`localSqlBuilder.ts`) do the same. On 10 million rows in DuckDB, the query takes 3.4 s instead of 2.1 s.
- **No full sorts without a category** (Jan 1, 2027). `preserve_extremes` ranked all rows three times. On 440 million rows in ClickHouse, a beeswarm ran out of memory or hit the 30 s limit. A query that only reads rows now takes the random sample, the smallest and the largest row with `ORDER BY … LIMIT` (1.4 s). Queries with DISTINCT, GROUP BY or JOIN still rank their result.
- **Nor with a category or a discrete color, on ClickHouse** (Jan 2, 2027). One `GROUP BY` collects a random sample, the number of rows and the two ends of each category, and only these rows are ranked (2 s instead of over 30 s on 440 million rows). DuckDB, and ClickHouse queries with DISTINCT, GROUP BY or JOIN, still rank their result.
- **Rare values between the ends can still be missing** on tables over 50,000 rows. This is the price for the right density. The "S" pill shows that a chart is sampled. It missed samples with several categories, as their shares are rounded down (49,999 of 50,000 rows); it now compares with the full size that the rows carry (`total_cnt`).
- **The sample is proportional to the categories.** Only a discrete color guarantees each color a minimum number of rows.

## Layout

### Why not `Plot.dodgeX` / `dodgeY`

Plot's dodge replaces the position on the category axis by one measured from the edge or the middle of the frame. All categories would end up in one swarm. Plot expects one facet per category instead, but here the categories are a band scale that the axis, the selection and the facet grid rely on.

### Own layout

`layoutSwarm` in `observable-plot-generator/utils/swarmLayout.ts` works on pixel positions and knows nothing about Plot. The marks (`utils/swarmDots.ts`) call it in a `Plot.initializer`, where the pixel positions are known. It runs again on each redraw, so zooming and resizing lay the dots out anew.

1. Put the dots of each category into a mixed order that is always the same for the same rows. In the order of their values, they formed slanted rows (noticed by the user, Dec 26).
2. Try the radii from 3 px (or the Size slider) down to 1.5 px in steps of 0.5 px, and take the first one with which all categories fit. Stacking (see below) is narrower and very fast, so it rules out the radii that are far too large.
3. Place each dot as close to the middle of its band as the dots before it allow. This is the rule of Plot's dodge. The placed dots are kept in steps along the value axis, so only the ones nearby have to be checked and its interval tree is not needed.
4. If no radius fits, scale all distances by one factor. The widths of the categories stay comparable.

**Stacking.** The time does not depend on the number of dots, but on how many lie close together: 2,000 spread values take under 10 ms, 2,000 equal ones 160 ms. Above a limit (`MAX_CLOSE_PAIRS`), the dots are assigned to steps of one dot diameter and stacked from the middle outwards, in the same mixed order. In the order of their values, the stacks showed slanted rows too (noticed by the user in a chart without categories, which is denser). The result looks almost like the swarm: for 10,000 dots it takes 7 ms instead of 234 ms.

Measured along 700 px, normally distributed values unless noted, best of three runs:

| Dots | Band 36 px | Band 400 px |
|---|---|---|
| 100 | < 1 ms | < 1 ms |
| 2,000 | under 10 ms | 10 ms |
| 5 categories of 2,000 | 35 ms | 52 ms |
| 2,000, only 11 different values | 15 ms | 15 ms |
| 10,000 in one category, stacked | under 10 ms | under 10 ms |

A default band is 40 px (`BAR_STEP_PX`), 36 px without the padding. About 60 dots with a radius of 3 px fit into it.

**Known limit:** each cell of a facet grid is a plot of its own, so radius and squeezing are chosen per cell. Widths can be compared within a cell, but not between cells.

### Appearance

- Color works as for tick strips, with a field or a fixed color.
- The dots are visible marks, so tooltips and highlighting work on them directly. The transparent hover dots of the tick strip are not needed.
- The zoom dialog enlarges dots after the layout (`scaleMarkSizes.ts`), which would make them overlap. The dots get `MARK_FIXED_SIZE_CLASS`.

## Where the variant is used

`DistributionVariant` has the value `'beeswarm'`. Older versions of the app do not know it and draw a tick strip, as they only check for `'box-plot'`.

A beeswarm keeps the cell types `tickX` / `tickY` and only draws other marks. Orientation, resizing, band thickness and the category axis then work as for tick strips.

| Place | What it does |
|---|---|
| `swarmDots.ts` | The marks, used by both tick strip builders |
| `tickStrip.ts` | Reached from `chartRules.ts`, `barUnified.ts` and `cellCharts.ts` |
| `barFacetGenerator.ts` | Has its own copy of the tick strip (`buildTickStripOptions`) |
| `queryExecutorPlan.ts` | Limit of the dots: `maxPointsBeeswarm` in the settings, 10,000 by default |
| `defaultManualSize` in `chartLayoutConfig.ts` | The Size slider is a radius for a beeswarm and a thickness for the other two, so its value is reset when the variant changes between them |
| `ChartTypeControl.tsx` | Menu entry and icon |

**Which charts draw the variant.** The setting stays when the chart type changes, so a Gantt chart can still have `'box-plot'`. Before step 3, Gantt, heatmap, pie, map and density charts then sent the query of the box plot. `drawnDistributionVariant` in `utils/distributionUtils.ts` now answers this for the queries and the limit.

**Known limit:** with a measure on Color, Label or Tooltip, the query is grouped, as in all charts. The swarm then has one dot per different value instead of one per row.

## Steps

Each step is usable on its own and is committed by the user before the next one starts.

1. **Duplicate rows (done):** hints, local path and sampling that keeps the ends. The effect: right density curves on tables over 5,000 rows.
2. **Layout (done):** `swarmLayout.ts` with tests. Nothing visible yet.
3. **Chart (done):** the variant, the shared marks, the limit and the menu entry, and the right query after a box plot. Checked in the app with 3,000 and 30,000 rows, both orientations, facets, color and tooltips.
4. **Documentation (done):** `docs/building-charts/chart-types.md` (with box plots, which had no section), `chart-customization.md`, `faceting.md`, `docs/reference/view-planner.md`, the generator's `ARCHITECTURE.md` and `CHART_TYPES.md`, `observable-plot.md` and `DUCKDB_WASM.md`.

## Tests

- **Queries:** hints for continuous fields on one axis, on both axes and with measures; rounding switched on; the SQL run on DuckDB returns all duplicates for a table over 5,000 rows; server and local path return the same rows.
- **Sampling:** the smallest and largest value of each category are in the sample; the limit holds; the categories keep their proportions.
- **Layout:** no overlap while the swarm fits; never wider than the band; one factor for all categories; same rows in another order give the same picture; equal values; one dot; NULL; dates; both orientations.
- **Chart:** each of the four drawing paths draws dots for the variant; tick strip and box plot are unchanged; a saved sheet keeps the variant.
- **In the running app**, as marks are mocked in unit tests: with and without categories, facets, color, tooltips, reference lines, zooming, resizing, category selection, and a table over 50,000 rows.

## Risks

- **Step 1 changes existing charts.** Density curves change, because they were wrong. On tables over 50,000 rows they are computed from a sample.
- **More rows are transferred** for tables between 5,000 and 50,000 rows, up to the limit that applies today.
- **Redraws while zooming** repeat the layout. That took at most about 50 ms in the measurements, plus the time for drawing the dots.

## Later

- A box or a median line per category over the swarm. Exact values need the query of the box plot in addition to the rows.
- Radius and squeezing shared between the cells of a facet grid.
- Dot size by a field.
- ~~Duplicate rows in scatter charts~~ (done Dec 27, 2026): the query keeps all rows while an overlay needs them, see "Overlays" in the generator's `ARCHITECTURE.md`.
