# Measure groups: layers, group settings, repeated Measure Values

**Status (Dec 25, 2026):** steps 1 to 3 implemented and checked in the running app with a small CSV; not committed. User docs: `docs/building-charts/measure-groups.md`.

## Why

- A member of the group with its own chart type, size or color switched the whole cell to a separate generator (`measureValuesMultiMark.ts`, removed). It had no labels, stacking, line styles or tests, and failed as soon as a member was drawn as bars ("scale incompatible with channel: linear !== band").
- On a discrete axis member settings were merged ("first one defined wins") and applied to all members.
- There was no way to style the group as a whole, or to show the same measures as lines and circles in one pane.

## Decisions (user, Dec 24, 2026)

- Keep settings per member and add the group as a level above: member, then group, then sheet.
- Order: one render path with layers, then the group level, then a second Measure Values field.
- A "points on lines" option for the line mark is independent of this and not started.

## As built

### Layers (`observable-plot-generator/grid/`)

- `measureLayers.ts`: `planMeasureLayers` groups the members by their effective settings. One group is an ordinary chart; several are layers of one pane. Every layer goes through the normal chart builders.
- `mergeLayers.ts`: combines the charts of the layers into one plot. It binds each SVG element to its row instead of a row index, so tooltips and series highlighting work without knowing about layers. Layers must therefore not share row objects.
- **Band axis:** bars and ticks need one, so if any layer has them, all layers are drawn on the bar layout, also over a continuous field (`bandMark` in `PairChartRequest`).
- **Value axis:** `measureLayersDomain` covers each layer the way it is drawn: a line above stacked bars does not count into the stack.
- **Color:** a member's color with MeasureNames on Color is part of the color scale and needs no layer. Without MeasureNames on Color, line style or an axis, every member becomes a layer with a palette color.
- **Size:** a layer with another chart type than the sheet starts from that type's default size, not from the sheet's.

### Group level

- The settings are keyed by the id of the Measure Values field on the axis (`fieldOverrides[pill.id]`), so saved sheets need no migration.
- `computeOverrideTargets` returns the group, its members, and now also other measures on that axis, which had no row before.
- `MeasureLayerControls.tsx` offers fixed settings only. All members come from one wide query, so a color or size *field* for one member would split the rows of the others. Such fields stored in old sheets were never queried and are ignored.

### Repeated Measure Values

- `joinMeasureValues` keeps the first field on the axis and passes the others on as `repeatedMeasureValues`; each adds layers with its own group settings.
- Member settings belong to the first field; only colors apply to all.

### Labels in dots (Dec 25, 2026)

- "Labels: On" for a field works while labels are off for the sheet (`buildLabelConfig`). Before, it was ignored for every field override.
- Measure Values drawn as dots have their own label mark (`grid/dotLabels.ts`): the value only, in the dots if all labels of the layer fit (estimated from the number of characters), otherwise all above. Ordinary scatter charts keep their labels (x and y above the point).

- A label field that is nowhere else in the chart failed the Measure Values query ("must appear in the GROUP BY clause"): `buildUnpivotedQuery` selected it without grouping. It is now queried like any other field, as in charts without Measure Values. A label with several values per point splits the point, as a Tooltip field does.

## Limits

- "100%" stacking and "index lines to 100" do not apply to a cell with several layers.
- The pinned comparison in the tooltip lists the series of one layer.
- Overlays need a continuous axis; with a bar layer only reference lines are offered.
- Bars, lines and ticks on a band axis over a *continuous* field have no data labels (`createBar` in `cellCharts.ts` never draws them); dots do.

## Noticed, not changed

Read in the code, not run.

- Several measures over a discrete field (one pane each): their chart type, size and color overrides have no effect, only the value axis setting does. `barFacetGenerator.ts` reads the sheet's settings.
- Without MeasureNames on Color and without any setting, Measure Values over a continuous axis draw a single line through the values of all members.
- `viewSpec.measureGroups` (compatibility checks) is still read only by the debug view.
