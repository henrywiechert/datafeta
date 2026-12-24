# Table calculations (window calcs)

**Status (Dec 24, 2026):** committed: registry refactor (0009fd2a), zoom-brush fix (da89f0f5), filter and leading-zero fixes (78c2c5de), percentages, Rank and % of Total (069c44a4). Rank and % of Total have only run on file data so far, not on ClickHouse. Moving average is parked (user, Dec 24), see the section below.

## How table calculations work

A measure can carry one table calculation: a second computation run on the *aggregated* result. User docs: `docs/building-charts/field-types.md` → "Table calculations".

| Calc | Result per bucket | Result column |
|---|---|---|
| Difference | value − previous value; empty on the first bucket | `DIFF(SUM(x))` |
| % Difference | (value − previous) / previous as a fraction; empty on the first bucket and when previous = 0 | `PCT_DIFF(SUM(x))` |
| Running Sum | cumulative total | `RUNNING_SUM(SUM(x))` |
| First Only | value on the first bucket, empty afterwards | `FIRST_ONLY(SUM(x))` |
| Rank | position by value, 1 = largest; equal values share a rank; no rank for a missing value | `RANK(SUM(x))` |
| % of Total | value / sum of all sizes, as a fraction | `PCT_TOTAL(SUM(x))` |

Pipeline:

1. **Ordering dimension:** `findWindowCalcOrderByDimension` (`frontend/src/utils/windowCalcUtils.ts`) picks, in this order, a timeline date part, then a continuous datetime, then any continuous dimension. The first match wins, and Tooltip counts. Discrete dimensions never qualify; that is a product choice, not a SQL limit. Without an ordering dimension the menu is disabled and a stored calc is ignored.
2. **Query description:** `queryBuilder.ts` sets `order_by_field` to the ordering dimension and `partition_by` to all other dimensions.
3. **Execution:** the orchestrator always sends calc queries to the backend, because local DuckDB-WASM has no calc path. `apply_window_calcs` (`backend/services/query_components/window_calc_builder.py`) wraps the aggregated SQL in an outer `SELECT … <expr> OVER (PARTITION BY … ORDER BY …)`. Union queries strip the calcs from their sub-queries and apply them once over the merged result. On ClickHouse, `lag` is `lagInFrame(toNullable(x), 1, NULL)` with a frame over the whole partition.

Semantics worth knowing:

- **Ordering:** the calc sorts inside `OVER (…)`. The order of the stored rows and the chart's sort order do not matter. The calc order is always ascending.
- **Determinism:** the query groups by all dimensions, so each ordering value occurs once per series; there are no ties.
- **Calcs run last:** they run after WHERE, HAVING and limits, including zoom filters. Running Sum restarts at the visible range.
- **Gaps:** missing buckets are not filled; Difference compares with the last bucket that has data.
- **Result budget:** sampling (`apply_result_budget`) wraps *after* the calc, so the values are computed on the full result.

## Decisions (user, Dec 21, 2026)

- Do the registry refactor first, without behaviour change, then add new variants.
- Which variants come first is not decided yet (see Open).

## As built: registry refactor

Before, the four calc names were hard-coded in eight places, and one list had already drifted: the Arrow adapter was missing `pct_diff(`.

### Frontend

`WINDOW_CALCS` in `frontend/src/utils/windowCalcUtils.ts` is the only list. Each entry has `label` (menu), `glyph` (chip) and `aliasPrefix` (result column). Key order is menu order.

- `WindowCalcType` is derived from its keys. `types/field.ts` re-exports it, the same way `Aggregation` comes from the aggregation registry. `types/query.ts` uses it for `WindowCalc.function` instead of a second union.
- `getWindowCalcSpec(value)` returns undefined for unknown names, so a stale config leaves the alias unwrapped as before.
- Readers:
  - `WINDOW_CALC_OPTIONS` (menu) is derived from the registry.
  - `getResultColumnNameForDateTime` (`datetimeUtils.ts`) builds the alias.
  - `FieldChipLabel.tsx` shows the glyph.
  - `arrowResultAdapter.ts` coerces string values to numbers for result columns with these prefixes.
- The only behaviour change: `PCT_DIFF(` values are now coerced to numbers like the other calc results.
- Deliberately not added yet: flags such as `needsOrdering` or `percentResult`. They come with the variants that need them.

### Backend

`WINDOW_CALC_BUILDERS` in `window_calc_builder.py`: one small function per calc, `(quoted_alias, over_content, dialect) -> expression`. It replaces the if-chain, and the SQL is byte-for-byte unchanged. The `Literal` in `backend/models/query.py` stays as the API contract, and a test checks that it equals the builder keys.

Not covered: nothing checks the frontend names against the backend names. Adding a calc means one row on each side.

### Tests

- `frontend/src/utils/windowCalcUtils.test.ts` (new):
  - every entry is complete, and alias prefixes are unique;
  - unknown names are rejected (including `toString`);
  - menu order and labels match the old ones;
  - the four aliases are pinned to the old strings;
  - a stale calc stays unwrapped.
- `arrowResultAdapter.test.ts`: `PCT_DIFF(…)` and `DIFF(…)` strings are coerced without Arrow type metadata.
- `test_window_calc_builder.py::test_every_api_function_has_a_sql_builder`.

## Checked in the browser (Claude, Dec 21): zoom brush on a calc axis

On the user's ClickHouse table `rukieten.beehive`:

- **Chart:** `time` (continuous) on X, `ip` and `weight_total_median_kg (sum) Δ` on Y, 45,365 rows.
- **Brush:** a Cmd-brush on the Y axis emptied the chart (0 rows). The generated SQL had:
  ```sql
  `weight_total_median_kg` >= -0.0705 AND `weight_total_median_kg` <= 0.0430
  ```
  in the **raw WHERE**, using Difference units against raw weights. The user saw the same result with their own brush.
- **Cause:** `useBrushZoom` → `addFieldAsContinuousFilter` → `buildZoomFilterConfig` always writes a `continuous` filter on the raw column, also for aggregated measures. On a calc axis the units differ, and a filter before the calc would change the calc values anyway.
- **Second problem:** the filter panel (`useFilterMetadata`) treats an aggregated measure as a `measure` filter (HAVING on the result alias). It overwrites the brush's *pending* config with an empty `measure` filter. As a result the chip says "Sheet filter" instead of "Zoom filter", Min/Max are empty, and the panel says "not applied yet". The *applied* brush filter is what empties the chart.
- **State left behind:** Claude undid both the user's brush filter and its own. Apply was not pressed.

Side note: in that chart the ordering dimension is raw `time`, so Difference is per reading (±0.4 kg), not per day. For the daily increase, set `time` to Day (timeline).

## Zoom brush on a calc axis: fix (Dec 23)

The user chose option a only: a brush on a calc axis sets the chart viewport. No filter, no query, no undo entry (like pan/zoom); Shift changes nothing.

- `PlotArea` passes the brushed axis's viewport column in `PlotBrushEvent.viewportColumn`; `useBrushZoom` hands it to `onZoomViewport`.
- Line and area charts declared a viewport only on the independent axis. `buildLineOptions` now also declares it on the value axis when that measure has a table calculation, so Alt+wheel and drag work there too.
- Bar and other charts without a viewport on the axis: the brush does nothing.
- Checked by Claude on a test CSV (line chart, Difference on Y); the user has not checked it.

## Parked: moving average (not started)

Parked by the user on Dec 24, because the "Moving average" overlay already covers the need. The notes below are kept in case it comes back. It would be the first calculation with a setting of its own, the window size.

**Questions for the user before building**

1. Window size: fixed choices in the menu (3, 7, 14, 30 points; Claude's suggestion) or a free number?
2. The first points, where the window is not full yet: average the points there are (suggested), or leave them empty?
3. Which points: each point and the ones before it (suggested, usual for time series), or centered around it?

**Design notes**

- SQL: `avg(value) OVER (PARTITION BY <others> ORDER BY <ordering dimension> ROWS BETWEEN N-1 PRECEDING AND CURRENT ROW)`, the same on DuckDB and ClickHouse. The frame counts rows, so with gaps "7 points" is not 7 days. Say so in the user manual, as for Difference.
- It needs an ordering dimension (`needsOrdering: true`), and the partition is the same as for Running Sum, so `planWindowCalc` covers it.
- The window size has to travel along: `Field` (saved with the chart), `WindowCalc` in `types/query.ts` and `backend/models/query.py` (optional, validated, at least 2), and the builder in `window_calc_builder.py`, whose signature has no parameter yet.
- The size belongs in the result column, e.g. `MOVING_AVG_7(SUM(x))`: measures are deduplicated by alias, so 7 and 30 points of the same measure would otherwise collapse into one. `isWindowCalcAlias` and `NUMERIC_RESULT_PREFIXES` (`arrowResultAdapter.ts`) match `PREFIX(` and must accept the number.
- Places that must see a changed size: the memo comparison and `fieldPropertiesKey` in `ChipWithTooltip.tsx`, and the chip label (`FieldChipLabel.tsx`, e.g. `sales (sum) avg 7`). A missing comparison there kept labels stale until Dec 24.
- Menu: `FieldMenuItems.tsx` builds the entries from `WINDOW_CALC_OPTIONS`; a submenu with the sizes fits there.
- `noRollup: true`, no percent, normal axis.
- The overlay "Moving average" (`overlays/movingAverage.ts`) stays. It is centered and its window is a percentage of the points, so the two lines differ. The manual should explain when to use which.

## Open

1. **Brush on a plain aggregated measure axis (not chosen, option b):** it still writes a raw-column WHERE. It would instead write the same `measure` (HAVING) filter as the panel, marked as a zoom filter. Charts that don't aggregate (raw scatter) keep the raw WHERE.
2. **Δ chip in the Filters panel (fixed Dec 24, 78c2c5de):** a filter on a calc field became HAVING on the plain aggregate, before the calc. `convertFilterConfigsToFilters` now skips it, also in saved charts, and the filter card explains why. With Table Calculation → None in the chip's menu it becomes a filter on the plain aggregate. The menu no longer offers to add a calc to a filter chip.
3. **New variants:** Rank and % of Total are built (069c44a4). Still from `todo.md`: moving avg, YoY (running total already exists).
   - Both need no ordering dimension (`needsOrdering: false`). `planWindowCalc` decides what is compared: the marks at the same position of the ordering dimension if there is one and other dimensions exist, otherwise all marks, facets included (user, Dec 24).
   - **Rank axis:** 1 is at the top in line and scatter charts (user, Dec 24). `utils/calcAxes.ts` sets `reverse` on the y axis and whole-number ticks. Bars, areas and filled lines keep their direction because they grow from zero. Pan and zoom follow through `axisFrame`.
   - **% of Total** divides by the sum of absolute values, like the 100% charts. That was Claude's choice for negative values, not confirmed by the user.
   - Open ideas: choosing what is compared (e.g. within a facet), smallest first.
   - Moving average (N buckets) is parked. YoY later, because a version that handles gaps (RANGE frame or date-shifted join, which differ by dialect) is the hard part.
   - A Pareto chart (running sum over products sorted by sales) needs ordering by the measure too.
   - Moving average already exists as a visual overlay (`overlays/movingAverage.ts`). A calc version would be a real measure (tooltip, scatter, color, facets).
   - "Index to first" already exists as the toolbar button "Index lines to 100 at the left edge". Do not duplicate it as a calc without a reason.
4. **Menu hint and docs:** the hint says "Add a date field (e.g. as Day)…" (`FieldMenuItems.tsx`), and the docs say "typically a datetime field". Any continuous dimension works. Rewording was proposed but not decided.
5. **% results shown as percentages (069c44a4):** `percentResult` in the registry, `valueFormat: 'percent'` on the fields while drawing (`utils/valueFormat.ts`). Covers axes, tooltips, pinned comparison, value labels, text tables, color and size legends. The values stay fractions. A field is only marked when the calculation runs: without an ordering dimension its column holds the plain sum. Not covered: Measure Values, where one axis can mix units.
6. **Leading zeros in text (fixed Dec 24, 78c2c5de):** `arrowResultAdapter.ts` turned the text `MIN(zip)` = "01234" into 1234, and `validateAndCleanData` did the same to every text column, also dimensions. The adapter now only converts results that are always numbers, read from the aggregation registry. `validateAndCleanData` leaves a column alone if one of its values has a leading zero. Other digit-only text is still converted for charts, as before.
7. **Data table with a filter on a plain aggregate (fixed Dec 24):** the HAVING filter was sent with a raw-row query, the backend answered 500, and the table looked empty. `useTableRowsQuery` now leaves such filters out, and `TableRowsNotice` says so. It also shows the error of a failed query.
