# Axis range: fixed minimum and maximum for value axes

**Status (Dec 25, 2026):** done and merged to master. A range can be set in a popover at the axis or by dragging the scale. The user checked it on a real tablet.

## Problem

A value axis always takes its range from the data. The "Value axis" setting (`valueAxisStart`: auto, from zero, fit to data) only decides whether zero is included. A score or a utilization cannot be shown on 0..100, and two sheets cannot be given the same range to compare them.

## Decisions

Decided by the user (Dec 25, 2026):

- A range is set **per measure and per measure group**. There is no sheet-wide range.
- It is edited **at the axis itself**: first a popover and a pin, then dragging the scale. The Field Overrides panel gets no control for it.
- The first version covers minimum and maximum of measures only. Everything under "Later" stays out.
- Marks that stack or fill to zero (stacked bars, areas, filled lines) always keep zero in the axis. For positive values only the maximum has an effect; a minimum above zero is ignored. This is the rule "Fit to data" already follows.

## Behavior

| Case | Result |
|---|---|
| Min and Max set | The axis shows exactly this range, without padding |
| One side set | The other side stays automatic and follows "Value axis" |
| Resulting range is empty (e.g. Max 100, automatic minimum 150) | The range is not applied |
| Facets | The same range in every cell, also with independent axes |
| Values outside the range | Cut off at the edge of the cell. The data, totals, stacks and tooltips do not change |
| Bars, zero outside the range | Cut off at the edge of the axis, with the existing break mark |
| Pan and zoom on the value axis | The fixed range is the home view. The user can zoom out to values outside it; a reset returns to it |
| Zoom along the other axis of a line chart | A fixed side stays; an automatic side still follows the visible data |
| Measure group | One range for the group, set at the axis of Measure Values. Members have none, as they share the axis |
| Same measure placed twice | Each pane has its own range |
| 100% stacking, "Index lines to 100" | The range is not applied: the axis shows shares or an index, not the measure's values |
| Percentages (`valueFormat: 'percent'`) | Entered as shown (50 for 50%), stored as the fraction 0.5 |

Chart types: bar, line and scatter, the same as for "Value axis" (`isEffectiveValueAxisChart`).

## Design

### Setting

`FieldOverrideState.axisRange?: { min?: number; max?: number }` in `types/field.ts`, keyed by the id of the measure or of the Measure Values field.

Field overrides are already saved with the sheet, undoable and part of the chart cache key (`overridesToHashKey`), and an unknown key does not trigger a query. No new sheet setting and no migration are needed.

### Who can have a range

Every continuous measure on an axis, and Measure Values. The override mechanism does not cover this: `computeOverrideTargets` lists a field only when an axis has several continuous fields. Bars of one measure have no target, and for one measure over a date the target is the date.

`computeOverrideTargets` stays as it is, because chart generation uses it to resolve chart types and colors. `createAxisRangeLookup` (`utils/fieldOverrides.ts`, next to `createValueAxisStartLookup`) does not depend on it. As the range is edited at the axis, the panel needs no additional rows.

### Applying the range

Domains come from several places: shared measure domains, layers of Measure Values, per-cell line domains that are harmonized afterwards, and per-row or per-column domains of independent axes. Changing each of them would be fragile, so the range is applied once, at the end:

```
builders  ─►  facets, harmonizeLineChartDomains  ─►  styleCalcAxes  ─►  applyAxisRanges  ─►  applyChartViewport
declare the axis                                                         (new)
```

New module `observable-plot-generator/domains/axisRange.ts`:

- `resolveAxisRange(domain, range, keepsZero)`: the rules above as a pure function. Applying it twice gives the same result.
- `declareValueAxis(options, axis, { fieldId, range, keepsZero })`: a chart builder notes on its plot options which measure an axis belongs to, as `declareViewportAxis` does. It does so without a range too, because the axis needs to know that it can be edited and whose range it edits. (The cells of `barUnified` do not carry their fields.) Axes showing shares or an index are not declared, so they cannot be edited. Empty facet cells declare it as well, because the axis gutters read the first cell of a row or column.
- `applyAxisRanges(plots)`: sets the domain of every declared axis that has a range. If the axis can be panned, it also widens the declared extent to include the range. `applyChartViewport` limits the view to that extent and would otherwise cut 0..100 down to the data. The home view needs no change, since it is taken from the domain at that point.

Builders that declare it: `buildBarOptions`, `buildLineOptions` and `handleScatter`. `mergeLayers` combines the declarations of its layers: if one layer keeps zero, the pane does.

`applyAxisRanges` also settles two things a single cell cannot know:

- **Keeping zero:** if the marks stack in one facet, the axis keeps zero in all of them. Otherwise the cells would have different axes.
- **Axis of a single value:** its automatic domain has no width (60..60). A range applies to it as well.
- **Bars on a cut axis:** with a fixed range the bars always start at zero, also with "Fit to data", and are cut off at the edge of the cell (step 3). The break mark is added here, once per pane. Without a range nothing changes: fitted bars still start at the edge of the axis.

Shares and indexed lines are not declared: `buildBarOptions` and `buildLineOptions` skip it for 100%, and `coreGridGenerator` passes no lookup for an indexed cell. (Since 2026-12-29 shares are declared without a range, as the axis dialog also switches between values and 100%.)

### Drawing

- **Clipping:** SVGs draw beyond their cell. `PlotArea` clips a cell along axes that can be panned, and along an axis with a fixed range, but only if the cell has values outside it or bars on an axis without zero. Otherwise a point at exactly 100 on a 0..100 axis would be cut in half.
- **Values outside the range:** `applyAxisRanges` finds them per cell and notes them on the declaration (`overflows`). It asks the marks for their channels (`mark.initialize`), so stacks are added up and bars include zero, whichever builder or layer they come from. Automatic axes are not checked. Marks with a clip of their own (the fixed reference line) don't count.
- **Facet zoom dialog:** `rescaleZoomPlotAxes` drops continuous domains so that Plot fits the axis to the cell. The axis of a measure with a range keeps the domain shown in the cell. The dialog draws its axes around the frame, so the marks are cut there instead of the whole SVG (`clipMarks` in `utils/plotMarks.ts`). Plot's own `clip` cuts along both axes, which would also cut dots and line labels at the edge of the other one.

### Editing at the axis

The scales are drawn by `YAxes` and `XAxes`, one `AxisZoomGutter` per grid row or column. Only declared value axes react; category and date axes stay as they are.

**Popover** (`AxisRangeControl.tsx` with the button and pins, `AxisRangePopover.tsx`, built from `labelPopoverControls` like `AxisLabelStylePopover`):

```
 100 ┤   ┌─ Axis range: AVG(score) ─┐
  75 ┤◄──│ Min [ 0    ]  Max [ 100 ] │
  50 ┤   │ empty = automatic         │
  25 ┤   │ [Reset to automatic]      │
   0 ┤   └───────────────────────────┘
```

- Hovering highlights the scale; a click opens the popover. The scale can also be reached and opened with the keyboard.
- A value is applied on Enter or when the field loses focus, not on every key, so that one entry is one undo step.
- A minimum that is not below the maximum is not applied, and the field shows an error.
- For axes that keep zero, a short hint says so. Others appear if the range is not applied because it shows none of the values, or if it is applied and all values lie outside, so the chart is empty (e.g. after the measure is split by another field). For the latter the drawn values of all cells count, not the automatic axis, which may start at zero.
- Measures that are dates have no popover.

**Pin:** a small icon near each fixed end of the scale. It is part of the scale's click area.

**Width of the Y scale:** it is estimated from the labels of the two ends and of the ticks between them, which are often longer (0 and 1, but 0.25 between; 0 and 6K, but 5.5K). Which ticks there are depends on the row height.

**Dragging the scale** (`useAxisRangeDrag`, `utils/axisRangeDrag.ts`), with the mouse only:

- Near the upper end (30% of the scale, at most 80 px) it changes the maximum, near the lower end the minimum. The other end stays where it is. In between, the scale only reacts to clicks. A flipped axis (Rank) works the other way around.
- The scale stretches: the number that was grabbed follows the pointer. Pulled towards the other end, the axis shows a larger range; pulled outwards, a smaller one.
- Values snap to round numbers that suit the span of the axis, of which at most 50 fit on it.
- During the drag only the tick labels follow, on all scales of the measure, and the new value is shown next to the pointer. The chart is redrawn on release, which is one undo step. Escape cancels.
- A movement of a few pixels still counts as a click.
- On an axis that keeps zero, only the end away from zero can be dragged. The axis of a single value has no width and can't be dragged.
- While the axis is zoomed, dragging is off, because the scale then shows the zoom and not the range. The popover still works.

**Existing interactions in the same place:**

| Existing | Rule |
|---|---|
| Wheel with modifier over the scale zooms | Unchanged. It stays temporary; dragging saves the range with the sheet |
| Double-click on the zoom bar (`AxisViewportBar`) resets the zoom | Clicks on the bar do not open the popover |
| Tap on a resize handle (tablet: 24 px hit area, which covers most of the Y scale) | A tap that stays in place goes to what lies below. From 8 px on it is a resize |
| Row and column resize handles at the ends of the scale | They lie above the scale and win. The drag area starts where they end, which on tablets is further in (24 px hit area) |

**Wiring:** `ChartArea` passes an optional handler through `ChartRenderer` and `ChartGrid` to the axes. It dispatches `UPDATE_FIELD_OVERRIDE` after `useRecordUndoPoint`. `SheetView`, which dashboards use, passes none: the range and the pin are shown there, but cannot be edited. The memo comparisons of `YAxes` and `XAxes` have to include the handler.

**Facets:** the range belongs to the measure, so changing one scale changes all scales of that measure, also with independent axes.

**Panel:** no control. Since Dec 25, 2026 the "Value axis" setting is not there either, but in the popover of the axis as **Axis start** (user); it is set per measure, and **Apply to all axes** sets it for the sheet. Changing it keeps the ranges. Clearing a measure's row removes its range with its other settings.

## Steps

1. **Rules and lookup (done):** `axisRange.ts`, the type and `createAxisRangeLookup`, with unit tests. No visible change.
2. **Charts (done):** declare the value axes and apply the range, including the start of bars, layers and facets. Integration tests next to `valueAxisStart.integration.test.ts`.
3. **Drawing (done):** clipping in `PlotArea`, and the facet zoom dialog.
4. **Popover and pin (done):** with the wiring from `ChartArea`. The feature is usable after this step.
5. **Check in the running app (done)** with a small CSV: faceted bars (vertical and horizontal), stacks, lines over a discrete field and a date axis, scatter plots, independent axes, Measure Values, percentages, Rank, pan and zoom, invalid input, reset, undo, the facet zoom dialog, read-only in a dashboard. The user checked taps on a real tablet.
6. **Dragging the scale (done)**, with its own check in the app: vertical and horizontal, both ends, facets, click without moving, Escape, undo.
7. **Documentation (done):** "Axis Range" in `docs/building-charts/chart-customization.md` with a link from `measure-groups.md`, the generator's `ARCHITECTURE.md` § 7, `ChartGrid.md` and `Overrides.md`.

## Tests

- One and both sides; empty result; negative values; applying twice.
- Bars: plain, horizontal, stacked (minimum ignored), zero outside the range, "Fit to data" together with a fixed minimum.
- Bars over a continuous field.
- Lines: plain, filled, faceted, zoomed along the date axis, indexed to 100 (range not applied).
- Scatter: a range on each axis; pan and zoom beyond the data; reset.
- Facets: shared and independent axes, first cell empty.
- Measure Values: one layer, several layers, and a second Measure Values field on the axis.
- Percentages from table calculations; Rank on its flipped axis.
- A single measure that is not in `computeOverrideTargets`.
- Popover: opens on value axes only; invalid input; percentages; reset; read-only without a handler.
- Dragging: click or drag; snapping; Escape; flipped axis; axis that keeps zero; zoomed axis; next to a resize handle.
- Without a range every chart stays the same: the existing tests pass unchanged.

## Risks

- **Finding values outside the range uses `mark.initialize`**, which Plot does not document. An update of Plot could break it; `axisRangeOverflow.integration.test.ts` runs with the real library and would show it.
- **Values that are cut off are easy to miss.** Bars above the maximum look as if they ended there. The first version shows the real value only in the tooltip. A marker could follow if this turns out to be a problem.
- **Ranges stay when the aggregation changes.** 0..100 set for an average also applies after switching to a sum. The pin shows it, and the popover resets it.
- **Dragging shares its place with resizing and zooming.** This is why it is a step of its own: if it gets in the way, the popover works without it.
- **On tablets the resize handles cover most of the Y scale.** They leave about 8 of 33 px. Taps pass through them (`GridResizeHandle`); the user confirmed it on a real tablet. Dragging the scale can't work that way, so it is limited to the mouse; on a tablet the popover does the same.

## Later

- Ranges for numeric and date dimensions.
- Reversed axes, logarithmic scale, tick spacing.
