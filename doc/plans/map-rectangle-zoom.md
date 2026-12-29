# Rectangle zoom that filters: maps first, then scatter charts

**Status (Dec 29, 2026):** all four steps are committed (5dbf25d2, 421765b6, b68d3a82). After them: a zoom on the axis of an aggregated measure now filters the aggregate (see "Zoom on a measure axis"), committed (aa599654) and confirmed by Henry. The backend fix for measure filters on sheets without measures and bars excluded from the zoom on a measure axis are committed too (d5586d8a). Asked for by Henry: filter-based zoom on maps as in scatter charts, and maybe a rectangle instead of one direction only.

## Problem

- In scatter charts, `Ctrl` / `⌘` + drag zooms to a range by adding a filter, so the chart loads those rows again. On maps this gesture is switched off (`brushProps.disabled` in `useChartPipeline.ts`); maps can only pan and zoom the view.
- The view zoom of a **faceted** map does not load more detail: its cells share one query (see "Zoom does not refine faceted maps" in `geo-chart-starting-point.md`). A filter would.
- The area in view cannot be carried over to other sheets. A filter can (`Shift` on release).
- The gesture selects one direction only. For a map that makes no sense: nobody looks for "all rows between two longitudes". For a scatter chart, picking a cluster takes two drags and two queries.

## Goal

`Ctrl` / `⌘` + drag on a map draws a rectangle. On release the sheet gets two range filters, longitude and latitude, in one step: one query, one undo point. `Shift` on release applies them to all sheets. Reset zoom and Zoom out act on both.

Pan and wheel zoom stay as they are: they change the view, never the rows.

## Design

**Gesture.** `BrushOverlay` locks to an axis after 5 px. It gets a mode:

| Mode | Where | Drag gives |
|---|---|---|
| one direction | bars, lines, heatmaps, Gantt (as today) | a band along x or y |
| both | maps, scatter | a band along a border, a rectangle elsewhere (see Decisions, 3) |

As built: with `onRectangleEnd`, `BrushOverlay` decides on every move what the drag selects (`rectangleDragSelection()`); bands keep `BrushResult`, which the Gantt measurement uses too. The strip along each border is 24 px wide, or 15 % of the shorter side of a small cell. A band on a map filters one coordinate: along the top or bottom the longitude, along the left or right the latitude. The plan first had maps as "always a rectangle"; Henry expected the border rule there too (Dec 29, 2026).

**Pixels to coordinates.** `useBrushZoom` reads `plotElement.scale(axis)`, which a projected map does not have. Use what the map gestures use: `axisFrame()` for the frame and the geo axis for the range shown (`geo.drawn`, or the live view from the `ViewportController`). The result is in map space, where y is not latitude; `mapSpaceToGeoBounds()` converts it. Round outwards to about a pixel, so the filter reads `8.42` instead of `8.417293…`.

**Scatter charts (as built).** The rectangle is on where the chart type is scatter, both axes of the cell hold a continuous field and no axis has per-facet domains; otherwise the drag selects one direction as before. Each axis becomes the filter its band would give (a range, or a time range on a date axis), written together by `applyZoomFilters()`: one query, one undo point. With a table calculation on an axis the rectangle zooms the *view* of both axes and writes no filter, because a filter on the other axis would change the calculated values and the rectangle would no longer frame what it was drawn around. A band along the border of such a chart still filters, as before.

**Filters.** The fields come from `pickMapAxisFields()`, the same choice the map draws with. A binned virtual column on a shelf gets a range on the column itself. Its values are the bin starts, while the map draws each bin as a dot at its centre, so the range is moved by half a bin width (`binStartsCentredIn()`): the dots inside the rectangle stay, and no others.

**One step.** `applyRangeZoomFilters()` writes several ranges together: one `SET_FILTER_FIELDS`, the configurations, one `APPLY_FILTERS`. So there is one query and one undo point.

**All sheets.** `Shift` on release writes both ranges as global filters and removes this sheet's own zooms on the two columns, in one query. The preview gets a dashed edge and the label "All sheets". An undo entry held one global filter (`SessionFilterUndo`), and a rectangle writes two, so it now holds a list. That also removed the limit that Undo after Reset or Zoom out brought back at most one global zoom filter.

**View after the zoom.** Clear the pan/zoom view of the map. Its keys belong to a cell (`lon@plotId`), while `onClearViewport` gets plain column names, so they would stay and point into the old data. The map then fits the rows that are left, like a scatter chart does.

**Bins.** The automatic width comes from a filtered MIN/MAX query (`useMapAutoBinWidth`), so squares get finer on their own, with facets too. Squares cut by the rectangle hold only the rows inside. Snapping to the squares does not help, as their width changes with the zoom.

**An empty rectangle** gives "No data available.", as in scatter charts. Reset zoom and Undo stay active and bring the data back, so there is no check beforehand.

## Decisions (Henry, Dec 29, 2026)

1. **Points on regions:** the zoom does not reach the query that fills the regions (`mapRegionLayerFilters`), so they keep their full values. A region cut by the rectangle would otherwise show a smaller total.
2. **Maps with regions only** have no coordinates to filter by: not in the first version. Later the rectangle could keep the regions it touches, as a list filter on the region field.
3. **Scatter:** the border decides, not the size of the drag. A drag that starts close to a border and stays along it selects one direction: along the bottom or top a range of x, along the left or right a range of y. Moving away from the border turns it into a rectangle, so a cluster near the edge can be selected, too. Everywhere else it is a rectangle. A drag without any height or width stays a band, as the rectangle would be empty. The preview always shows which one it is. To settle while building: how wide the strip is (proposal: 24 px, less in small facets).
4. **Lines and bars** stay with one direction. A rectangle would also filter the measure.

## Steps

Each step is usable on its own and is committed by the user before the next one starts.

1. **Rectangle on maps, for this sheet (built).** Brush mode, coordinates, both filters in one step, clearing the view, Undo, Reset zoom and Zoom out. Single and faceted maps, points and bins.
2. **All sheets (built).** `Shift` on release, undo entries with several global filters, the "All sheets" label on the rectangle.
3. **Rectangle in scatter charts (built)** (see Decisions, 3), including date axes and table calculations, which zoom the view instead of filtering.
4. **User docs (written):** `docs/reference/keyboard-shortcuts.md` and `chartControls.ts` (change both together), the Map and Scatter sections of `docs/building-charts/chart-types.md`.

## Tests and checks

- Unit: pixels to lon/lat after panning and zooming, in wide and tall cells and at the edge of the world; two filters give one query and one undo point; a second rectangle replaces the first; a user's own longitude filter stays.
- In the app, with the Earthquakes sample: points, bins, facets, tiles; a rectangle over Japan, then one inside it, then Undo twice; `Escape` during the drag; plain drag still pans.
- Dashboards: a zoom on a tile changes the sheet, as with scatter charts.
- ClickHouse.

Checked in the app so far (Dec 29, 2026, Earthquakes sample): a drag along the bottom border (longitude only), one along the left border with `Shift` (latitude for all sheets), moving away from the border and back; a rectangle on points, bins and facets; a rectangle with `Shift`, which filters the other sheets, replaces this sheet's own zoom and is taken back by one Undo; Redo; Reset zoom and Zoom out with two global filters, each followed by Undo; binned longitude and latitude columns on the shelves.

Scatter charts, checked in the app (Dec 29, 2026): a rectangle (two filters, one query), a band along the bottom and the left border, a drag that leaves the border, a flat drag, `Shift` (the other sheets are filtered, one Undo takes both back), a date axis, a faceted chart, Undo, Redo and Reset zoom.

Checked with step 4 (Dec 29, 2026): a table calculation on a scatter axis (running sum over time): the rectangle and a band along the left border zoom the view without a query, Reset zoom brings the view back. Measures on both axes: see Open points.

Not checked yet: points on regions in the app (unit tests only), dashboards, ClickHouse, a rectangle dragged by hand (the checks used simulated pointer events).

## Open points

- A zoom for all sheets leaves the pan/zoom view of the *other* sheets alone, so a map that was panned there keeps looking at its old area. One-direction zooms in scatter charts behave the same.
- Zoom out doubles the two ranges without rounding, so a filter can read `-0.4000000000000057`. Also true for scatter charts.
- With a table calculation on one axis, a filter zoom on the other axis keeps the zoomed view of the calculated axis, although its values change with the filter. The chart can then look empty until Reset zoom or a double-click. Also older; clearing that view together with the filter would solve it.

## Zoom on a measure axis (Dec 29, 2026)

Found while writing the docs, older than this plan: the range was read off the aggregated axis, but the zoom filter was a row filter on the raw column. With `SUM(Magnitude)` on X, a drag over 1,707 to 4,880 wrote `Magnitude >= 1707`, and the chart showed "No data available." Bands did this on every chart type, and the rectangle on a scatter chart of two measures.

As built (Henry asked for the fix; the choices were mine, and Henry confirmed them on Dec 29, 2026: "behaviour looks good"):

- A range on the axis of an aggregated measure is a `measure` selection (`ZoomSelection`), written as a measure filter on the alias (`SUM(Magnitude)`), which becomes HAVING. The same on every chart type. `zoomFilterColumn()` gives the column a zoom filter compares, so `SUM(x)`, `AVG(x)` and the rows of `x` each keep a zoom filter of their own.
- **Zoom out** doubles the range. Nothing clamps it, as the full range of an aggregate is not known.
- **`Shift` leaves it on the sheet** (`canBeGlobal()`): the groups of an aggregate are those of the sheet. A rectangle with one measure side stays on the sheet as a whole. A first version wrote a global measure filter, and a sheet that aggregates nothing then failed (see below).
- **Bars do not zoom along their value axis** (Henry, Dec 29, 2026: "Exclude bar charts from measure zoom"; `drawsBars` in `useChartPipeline.ts`, the sheet's chart type or the measure's own in the Field Overrides). This replaced the open question of a better rule for stacked bars: bars split by a Tooltip or Label dimension stack without being known as stacked, and the zoom kept single parts. Lines and points still zoom.
- **A stacked value axis does not zoom** (`valueAxisIsStacked`, before only the 100 % axis): the filter would compare each part, not the total on the axis. Stacked bars kept 24 parts in 18 bars where 21 bars had their total in the range.
- **An axis with MeasureValues does not zoom:** it holds several measures. Before, the query failed.

Checked in the app (Earthquakes sample): a scatter chart of two sums per region (rectangle: the 20 points inside stay, one query; a second rectangle, Zoom out, Undo, Redo, Reset zoom; bands along the bottom and the left border; `Shift` on a band and on a rectangle), bars and a line of a sum per month (275 of 312 in the range stay), stacked bars (nothing happens, the category axis still zooms), a MeasureValues axis (nothing happens).

Checked in the app after bars were excluded (Dec 29, 2026, Earthquakes sample, a sum per region): on bars, by Auto and chosen, a drag along the value axis sends no query and all 258 bars stay; a drag along the category axis filters 52 regions, Undo brings all back; as a line, the drag along the value axis writes the measure filter. Not checked: a measure with its own chart type in the Field Overrides.

Still open here:

- A date as a measure (time axis) and a discrete measure (category axis) still get a row filter. Read from the code, not tried.
- With `Shift` the preview says "All sheets" also where the zoom stays on the sheet (measures, table calculations).
- Decided (Henry, Dec 29, 2026): a chart that leaves a measure filter out shows no hint. A line above the chart was built and removed again: it is annoying for people who know the tool. The data table keeps its notice (`TableRowsNotice`). Worth knowing: on a map with points on regions and a measure on Fill by, the fill query aggregates, so the filter applies to the region fills and not to the points.

Fixed (Dec 29, 2026, d5586d8a): a measure filter for all sheets broke every sheet that aggregates nothing. The query got HAVING without GROUP BY (`SELECT DISTINCT ... HAVING SUM(...)`), and DuckDB answered "must appear in the GROUP BY clause". Now a query without measures leaves measure filters out (`translate_to_sql` in `backend/services/query_service.py`), as the data table does. They are removed before the optimizer plans, because its estimate read the alias as a column, failed and switched the point reduction of scatter charts off. The other way, grouping such a sheet by its dimensions so that the filter selects categories, was not built: with the optimizer the groups of a scatter chart would depend on the rounding. `Shift` still leaves a measure zoom on its sheet.

## Not in this plan

- Tablets: the gesture needs a key. A button in the toolbar that switches dragging to selecting would solve it for all charts.
- A lasso or circle, and rectangles across the 180° line.

## Where things are

| What | Where (`frontend/src/`) |
|---|---|
| Gesture and preview | `components/Visualization/ChartGrid/BrushOverlay.tsx`, wired in `PlotArea.tsx` |
| Switched on for scatter charts | `onRectangle` in `brushProps` (`useChartPipeline.ts`), `drawsRectangle` in `PlotArea.tsx` |
| Filters, Zoom out, Reset | `components/Visualization/ChartArea/hooks/useBrushZoom.ts`, `utils/filterActions.ts` |
| Switched on for maps with coordinates | `brushProps` in `components/Visualization/ChartArea/useChartPipeline.ts` |
| Pixels on a map | `mapRangeBetween()` in `ChartGrid/viewport/useViewportGestures.ts`, `utils/mapUtils.ts` |
| View keys per cell | `observable-plot-generator/viewport/chartViewport.ts` (`cellViewportKey`) |
| Area queried while zoomed | `viewPlanner/mapBinning.ts`, `useMapViewBinning.ts` |
| Fill query of the regions | `useMapRegionLayer.ts`, `viewPlanner/mapRegionLayer.ts` |
| Global filter undo (a list per undo entry) | `contexts/sessionFilterUndo.ts`, `hooks/useRecordUndoPoint.ts` |
