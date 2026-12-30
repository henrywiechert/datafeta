# loose collection of things still to be implemented

[ ] Linear Regression lines on color legend 'select'
- those lines do not vanish separately

# TODO List

## [DONE] vertical line chart not always correct
Problem config: discrete dimension on X axis and an cont. measure on the same axis, and a continous dimension on Y axis
Expecation: Vertically faceted chart, each chart should a vertical line chart.
Actual result: Horizontal line chart. Fields are flipped on the axes. Cont. measure is now on Y axis and vice versa.

## [DONE] Fix layout of Color section
- Field chip is centered, should be left aligned
- there is more spacing than in Filter section
- look and feel should be the same for all panels in that middle area

## [DONE] Filter section sorting
- sort values alphabetically (discrete values)

## [DONE] Filter section layout fix
- make item list more dense and smaller font

## [DONE] Filter section number fields
- number fields have a strange offset in frames (add screenshot)

## [DONE] Filter section filter string - regex
- support regex for filter string (optional)

## Clickhouse DB selector - first attempt error
- when using CH and switch to Viz page, there is red error, need to switch back and forth

## [DONE] Right scrollbar not touchable
- not selectable by mouse

## [DONE] Continous dimension for color
- gradient feature

## [DONE] add all used fields to tooltip
- add color + size when present
- add panel for additional fields for tooltips
- huger scatter data -> reduce data (remove duplicated pairs)

## [DONE] derived variables
- which language ?
- what is meant here - basic virtual columns exist ?
- great feature would be an integrated notebook to work on selected dataset.
-> Virtual Columns

## [] Filter
- LIKE query to be used in final query optionally.
- Otherwise restrict the number of selected items.
- Reset button for filter.

## [DONE] DateTime
- When used as cont. dimension, measures on Y doe not work, only dimensions.
- (no autoscale of X in active area, for dimension that works)
- I think that is no longer a problem. To be checked.

## [DONE] Negative Bar charts
- Not working

## [DONE] Endless Undo

## [DONE] No re-query on Size change

## [DONE] Axis flip

## [DONE] Move between axis -> no query
- Check also color/size/label move

## [DONE] tickStrip refactor

## [DONE] dropzone refactor

## [DONE] !!! Optimization hints do not work for cross DB tables.

## [DONE] Fix layout of middle panel
- Done, but could be improved

## [] Dashboard mode
- Tracked in [doc/plans/dashboard.md](doc/plans/dashboard.md).
- Per sheet chart areas combined in in one page.
- Keep controls visible, when not changing query.
- Data-set is unchanged. Filtering is then delegated to frontend.

## [] Sharing feature
- Store required data-set with config online. -> Not yet
- Share sheets and/or dashboard via link - Done
- different tiers of data availability
    - full data source access -> Done
    - shared sheet bound to single data source
    - sheet bound to selected filters data (data stored with the sheet)

## [DONE] Tooltips not working in Fullscreen

## [DONE] Better progress dialog
- Rendering, SQL query
- Works relatively well now.

## [] Query Optimization improvements. Still cases where everything hangs, because to many data points are rendered.
- Works relatively well now. Query optimization doc added.
- line charts sometimes do not have the 50.000 sampling limit - to be analyzed

## [DONE] Sheet switch destroys something
- Table lost
- Still virtual columns are sheet specific, they should be per session

## [DONE] Size not correctly applied when faceting is active.
- In facets (by measure) where size field is always 0, the size looks larger, than in facets where some points have 0.4
- I think size is only respected within facets. Not sure here yet.
- Fixed (d4e7b4f3e1cd552d90beeccfc517a6e796fc5ed9)

## [DONE] No tick strip when using DateTime as continous field only.

## [DONE] Shape encoding (circle, square, triangle, cross, diamond)

## [] Ordinal type
- // What Polaris suggests:
- type DataType = 'nominal' | 'ordinal' | 'quantitative';
- Ordinal would be ordered but strings (High, Medium, Low)
- Is that really needed ? Tableau does not have it.

## [] Hierarchical/chained filters -> 2 chained time filter.

## [DONE] Drill Down (Year->Month->Day ...)

## [DONE] Zoom via UI
- now supported (Ctrl-Mouse)
- based on zoom-filters

## [DONE] Expose Filters to ChartArea UI
- done - tooltips support filtering and color legend as well

## [] Geographical Maps

## [DONE] Pie Charts

## [] Text as primary Mark -> wordcloud
- Generally apply the concept of alwayas having a primary mark
- also for cases where no cont. field is present

## [ONGOING] Reference / Trend lines / Bands
- linear regression - Done
- moving average - Done
- more helpers still to come
  - bollinger bands removed (no use of it)
  - clustering ?


## [] Table calculations ?
- moving avg, running total, percent of total, rank, year over year change

## [DONE] Category reorder by drag/drop
- Reorder for bar charts present in pop up on axis. - in measure menu on Axes

## [DONE] Manual Color assigmnets for discrete colors
- per sheet, per field: legend right-click "Color…", or "Edit colors…" in the Color scheme popover
- automatic colors stay stable under filters (slot = position among all values of the field,
  up to 1000 values; above that a hash of the value); visible values that share a slot are moved apart

## [DONE] Arrow columnar storage

## [] DateTime filter for multiple tables (different spans)
- consider filter in "All Time" detection

## [DONE] Consistent Naming for aggregates in all panels and tooltip
- support aliases maybe - Aliases supported
- most aggragation naming consistent now

## [DONE] Tighter DateTime filter config layout

## [DONE] Tighter layout for Virtual columns

## [DONE] Gantt Charts

## [] Filter by Selection (provide list of discrete categories involved)
- what is meant here ?

## [DONE] Filter (or Zoom) facet by right click into facet
- filter and zoom available

## [DONE] UI driven filters (right click on data point, show all involved filterable categories, select the ones that shall match to selection)
- DONE

## [DONE] Un-share domain for dimensions at faceting.
- Autoscale min..max
- buttons now available in chart area to unlink domains on X/Y

## [] Add better viz for facets
- e.g. show alias as overlay per facet row/column
- not really needed, as now facet labels can be formatted (direction, size etc.)

## [DONE] Add legend stack to fullscreen view

## [] Hierarchical colors
- discrete color as primary grouping
- continous color per group

## [] Discrete Filter for Many elements
- SQL like search does not work for thousands of elements

## [] Gantt chart width ends with start of last event
- too short GANTT chart
- should be start + size + margin

## [] Explicit removal of zoom filter does not trigger query
- should trigger

## [] Undo across sheets
- remember Undo per sheet, also when sheet changes
- doesn't it work now ??

## [] Zoom: remember zoom across sheets (zoom is global config?)
- Use case: Zoom in, change sheet, switch back, Undo should now revert zoom action

## [DONE] Remember UI panel sizing across sheet changes
- Also store this in snapshot

## [] Regex not stored in snapshot
- What is meant here ?

## [DONE] Filter aggregations (SUM(field) > x)
- currently only absolute values are filterable
- aggregation filter only makes sense in aggregation views

## [DONE] Wrong header description
- Wrong order and horizontal placement
- I want FirstLevel | SecondLevel ...

## DateTime wrongly decoded in some kaggle datasets
- add formatter, maybe preview ?

## Geodata

## [DONE] Reverse analog color scale

## [DONE] Line chart labels
- single label at the right end of the line (when it is a single category per line)
- Off / Line end / Inside, per sheet. Labels that collide are thinned in the
  generator and pushed apart in pixel space after render.

## [] Properties panel shrinks on sheet revisit with collapsed Fields panel
- found 2026-12-02, see doc/plans/dashboard.md "Found during stage 2"
- 286 px -> 257 -> 225 over two returns; stored middlePanelSize 18 -> 14
- each step is about the Fields rail width; the shrunk size is persisted

## [] Sheet render cache never hits on revisit
- found 2026-12-02, see doc/plans/dashboard.md "Found during stage 2"
- ChartArea saves under the full chart config hash, useQueryExecution looks up
  under the query-only config hash, so every return to a sheet re-queries
- open: should a revisit use the render cache at all?

## [] Console noise on the visualization page
- MUI warning: Tooltip child (AreaChartIcon) cannot hold a ref
- three 404s for resources

## [DONE] Top tick label cut in half
- found 2026-12-04 during dashboard stage 6a, also in the editor
- the first and the last label of an axis are moved inside it, or left out next to a close neighbour (keepTickLabelsInside.ts)

## [] Second "Exclude" in table-rows mode may not re-query
- found 2026-12-05 while planning dashboard stage 6b, see doc/plans/dashboard.md
- filtersToHashKey (utils/sheetConfigHash.ts) leaves out excludedValues and
  totalAvailableCount
- on a pure exclusion (empty selection) a second "Exclude" only lengthens the
  exclusion list, so the key stays, useChartPipeline keeps the old filter
  configurations and neither the chart nor the rows query changes
- inferred from the code, not reproduced

# Feature ideas

Noted 2026-12-30. Ideas only: nothing is designed or scheduled.

## [] 3D charts

## [] Sparklines in table
- parked 2026-12-30
- a small line per row inside a table cell
- would be a display mode of a measure in the pivot table ("trend over" a date field),
  fed by a second query grouped by the table's header fields plus the date period

## [] Pivot table (enhancements)
- this is the Table view, the default when all axis fields are discrete
  (chart type `table-refactor`, chartTypes/tableGrid.ts)
- [DONE 2026-12-30] cells show values only, also with several measures / fields
- [DONE 2026-12-30] tooltips on the cells (hover, click to pin, filter actions):
  headers, the cell's fields with their names, Color / Size / Shape, Tooltip shelf
- [DONE 2026-12-30] marks and colours (described in docs/building-charts/chart-types.md "Table"):
  - a symbol only with a field on Size or Shape, or when the table shows no text
  - Color colours the symbols if there are any, else the text
  - Background fills the cells; in a table it also takes a measure (gradient, opacity up to 100%)
  - "Show labels" off hides the text; Label density is not offered in a table
  - bold / italic per Label field (chip menu "Text Style"), read by the table only
  - rows as high as their stacked values need
  - no Zoom facet for table cells (menu and tablet double tap)
  - columns as wide as their content and header value need (64 to 240 px); the table no
    longer stretches to its area; a size set by dragging stays when the data changes
- [DONE 2026-12-30] a measure on Background in cells that another field splits (e.g. a
  dimension on Color): sum, count, min and max are rolled up to the cell, and the legend
  spans the cell values (backgroundCellRows in chartTypes/tableGrid.ts)
- open: an average, median or distinct count on Background stays unfilled in split cells
  (needs a query at the grain of the cells)
- open: the tooltip of a split cell lists the parts of the Background measure, not its rolled-up value
- open: the gradient legend of a Background measure does not show the opacity
- open: bold / italic for the labels of other chart types (they write all Label fields into one text)
- open: no tooltip on the value columns / rows of a measure on an axis
- open: a dimension on the Tooltip shelf is grouped by, so a cell then stacks one
  value per group (was so before; without field names it is harder to read)
- the website still lists "Pivot table" as "coming soon"

## [DONE] Data table view (icon in the chart controls)
- CSV export, 2026-12-30: button in the pager; all pages with the row filters and
  the sort order, at most 100,000 rows (TABLE_ROWS_EXPORT_LIMIT), built in the browser
- open: not described in the user manual, which has no page on the data table

## [] Field analysis shown in the field chip
- analyze all fields and show important properties directly in the chip:
  all zeroes, all null, high / low cardinality
- the Quick View of a field already computes a profile per field on demand
  (types/fieldProfile.ts, QuickViewPanel.tsx); this idea is about all fields
  at once, visible without opening anything

## [DONE] Default role of numeric fields
- 2026-12-30: an integer column with at most 20 distinct values, each at least 3 times on
  average, starts as a discrete dimension (backend: column_hint_service.py marks the
  column, checked on the first 100,000 rows; frontend: CATEGORY_EXCEPTIONS in fieldUtils.ts)
- open: further exceptions, e.g. by name (id, code, year); each can misfire, so none is built
- open: a field's role changed by hand in the Fields panel is not remembered over a reload

