# Event layer — vertical lines and phase bands from sparse event rows

**Status:** stages 0 to 4 implemented 2026-12-21, not committed; manual check with the real dataset pending
**Last updated:** 2026-12-21
**Branch:** `events`. Henry does the commits and pushes.

## Problem

A dataset holds two kinds of rows in one table, like a UNION of two tables that
only share the timestamp:

- many measurement rows: `timestamp`, measurements, `name` = NULL
- few event rows ("marks"): `timestamp`, `name` (a test phase), measurements NULL

The events should augment the measurement traces as vertical lines at their
timestamps, optionally as shaded bands from one event to the next (phases).
The solution has to stay generic: any field can carry events, on any dataset.

## Why the main query cannot carry the events

- Line charts drop rows without a finite value
  (`lineChart/dataPrep.ts`, `computeLineData`): events are invisible, but they
  do not break the traces either.
- Sampling: the line budget is a random sample plus min/max rows
  (`localSqlBuilder.applyLineBudgetSql`), the point budget random or
  stratified. A few event rows among many measurement rows get dropped at random.
- Filters: a sheet filter on a measurement-side column (`sensor IN (...)`)
  removes every event row, whose value there is NULL. The backend's union
  per-table filter scoping (`union/filter_scoping.py`) only applies to real
  table unions, not to one sparse table.
- Measure Groups skip NULL values when unpivoting (`transformMeasuresToRows`).
- The map region layer already queries its fills separately for the same
  reason (`viewPlanner/mapRegionLayer.ts`).

## Options considered

| Option | Generic | Survives sampling/filters | Size |
|---|---|---|---|
| A. Overlay "lines at values of a field" over the cell's rows | partly | no | small |
| B. Events shelf with its own query (chosen) | yes | yes | medium |
| C. General layers: several chart types in one plot | fully | yes | large |
| D. Measure Group member drawn as a rule (dummy measure) | no | no | tiny |

B first, built so that it becomes the first concrete case of C.

## Decisions

- 2026-12-21: Option B first, as a step toward general layers (C).
- 2026-12-21: The events query inherits only filters on the columns it queries:
  the position (axis) column and the event column, brush-zoom filters included.
  Other filters and aggregate (HAVING) filters are dropped.
- 2026-12-21: Facet-field filters are not applied in SQL. Events are matched to
  facet cells in the browser; an event whose facet value is NULL shows in every
  facet cell. (A SQL `device IN (A, B)` would drop those events.)
- 2026-12-21: Lines with labels, plus an option to shade a band from each event
  to the next one (phases).
- 2026-12-21: Implement all stages 0 to 4, stop between stages only on surprises.
- 2026-12-21 (implementation, supersedes the registry and planner points of
  the design below): `eventField` is not in `ENCODING_FIELDS`. That registry
  feeds query fields, query hashes, result remapping and local-cache slices,
  none of which may see the field; validation lists it explicitly instead.
  The layer is planned from the main view's axes in `useChartPipeline`, not
  stored in `ViewSpec`, because it never changes the main query.
- 2026-12-21: The events query selects the facet fields too, so events can be
  matched to facet cells in the browser.
- 2026-12-21: Side queries (map regions and events) use the Arrow endpoint like
  the main query, so timestamps decode to the same Dates (JSON gave strings).
- 2026-12-21: The overflow note says "Showing the first 2,000 events": the
  total is not known without a count query.

## Design

- **Registry:** `eventField` joins `ENCODING_FIELDS` with a new scope `'layer'`:
  drawn from its own query, never part of the main query. Query field
  collection skips that scope; validation and hashes still see the field.
- **Planner:** `viewPlanner/eventLayer.ts` `planEventLayer()` returns
  `{ eventField, positionField }` when the chart renders as line or scatter and
  a continuous dimension sits in the pane (X first, else Y). The position field
  is the axis field as used, so a day-level time axis gives day-level events.
- **Query:** grouped by position and event (no duplicates),
  `event IS NOT NULL`, `limit = cap + 1` to detect overflow (cap 2,000).
- **Side query:** a generic `useLayerQuery` hook (extracted from
  `useMapRegionLayer`) runs, caches and aborts it.
- **Drawing:** `observable-plot-generator/layers/eventLayerMarks.ts`: a rule and
  a label per event (or a band per phase), clipped, excluded from tooltips and
  series highlighting. Appended in `coreGridGenerator` to every cell whose
  independent axis is the position field.
- **UI:** `EventFieldControl` in the global overrides panel: drop zone for a
  discrete field, settings for color, width, dashed, labels, lines vs. bands.

## Stages

| Stage | What | Status |
|---|---|---|
| 0 | `useLayerQuery` extracted from `useMapRegionLayer`, no behavior change | done |
| 1 | Data path: state, planner, events query + filter rule, hook, wiring | done |
| 2 | Drawing lines and labels, facet matching with NULL broadcast, notes | done |
| 3 | UI: events shelf, settings, persistence, render cache config | done |
| 4 | Phase bands | done |

Main files: `viewPlanner/eventLayer.ts`, `ChartArea/hooks/useLayerQuery.ts`,
`ChartArea/hooks/useEventLayer.ts`, `observable-plot-generator/layers/`,
`Overrides/EventFieldControl.tsx`; wiring in `useChartPipeline.ts`,
`coreGridGenerator.ts`, `facetGenerator.ts`, the VisualizationContext state
and the shelf plumbing (`EVENT_ZONE`).

## Success criteria

1. With X = timestamp, Y = measurement and `name` on Events, the main query is
   identical to the one without Events.
2. The events query has position + event dimensions, `event IS NOT NULL`, the
   limit, and only filters on the position and event columns (no HAVING).
3. Every cell with the position field as its independent axis gets one rule per
   event; cells with another axis field get none.
4. Faceted: an event with a facet value shows only in matching cells, a NULL
   facet value shows in all cells.
5. Loading or failed: the chart renders with a note. Over the cap: a
   "Showing N of M" style note.
6. Brush zoom re-runs the events query; pan/zoom does not, rules are clipped.
7. Bands: k events give k bands, band i from event i to event i+1, the last one
   to the cell's largest position value; drawn beneath the data.
8. Undo/redo and saved configurations restore the events settings. Other chart
   types hide the events but keep the field.
9. Frontend test suite, type check and lint pass; manual check with the real
   dataset after stage 3.

## Out of scope (follow-ups)

- Coloring events by value with a legend; tooltips on events.
- Choosing which events to show: a sheet filter on the event field also drops
  every measurement row, so this needs a filter owned by the layer (part of C).
- Events on bar, Gantt, heatmap or map charts.
- General layers (C) and a secondary Y axis
  (`docs/building-charts/measure-groups.md` documents one, the code has none).

## Path to general layers (C)

1. Chart types return marks plus their scale needs, so marks of different
   generators can share a cell. `measureValuesMultiMark.ts` already combines
   marks, but with its own copy of the line/bar/tick/dot logic.
2. `useLayerQuery` (stage 0) and the layer filter rule (stage 1) are reused.
3. `ViewSpec.layers[]`, layer UI, independent Y axis, merged legend, saved
   configuration migration.

## Session log

- 2026-12-21: analysis, options, plan agreed.
- 2026-12-21: stages 0 to 4 implemented with unit and generator tests; docs
  updated (`chart-customization.md`, `view-planner.md`, both ARCHITECTURE
  files, `Overrides.md`). Next: manual check in the app with the real dataset.
- 2026-12-21: labels of close events overlap: events got a hover tooltip (name
  and time) through the chart's tooltip. A mark can now carry tooltips of its
  own rows (`ownTooltipRender` / `ownTooltipFieldsOf` in `tooltipUtils.ts`),
  read by `addTooltipListeners`. Lines get an invisible 9 px hover rule under
  the data; bands are their own hover area. No filter action on the pinned
  tooltip (a filter on the event field would drop the measurement rows).
