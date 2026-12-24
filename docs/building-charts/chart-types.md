# Chart Types

DataSlicer automatically selects the most appropriate chart type based on the fields you place on the axes. You can also override the selection manually in the **Properties** panel.

---

## Bar Chart

**Best for:** comparing values across discrete categories.

- Place a Dimension on one axis and a Measure on the other.
- Bars can be **grouped** (side-by-side) or **stacked** when a Color field is present.
- Sort bars by the measure value (ascending or descending) using the sort controls in the Properties panel.
- A bar split by a Color Dimension is stacked. **Stacking** in the Properties panel switches between the values and
  **100%**, where each part shows its share of the bar's total.

---

## Line Chart

**Best for:** trends over time or ordered categories.

- Typically a Date/DateTime Dimension on X and a Measure on Y.
- A date field starts out **discrete** (one bar per distinct value). Right-click it on the shelf
  and choose **Continuous** to put it on a timeline; the bars become a line.
- Multiple lines appear when a Color or Line style Dimension is added. This also works over a discrete field, for example
  when you switch a bar chart to a line.
- **Fill:** the button in the **Line style** row of the Properties panel fills each line down to zero,
  with an adjustable opacity. The fills of several lines overlap. The value axis of a filled line
  always starts at zero.
- Works well for comparing multiple measures using [Measure Groups](measure-groups.md).
- To compare **growth** rather than absolute values (like a stock comparison chart), click the
  **100** toggle in the chart toolbar. Every line is divided by its value at the left edge of
  the view, so all lines start at 100 there (105 = +5 %). Panning or zooming re-anchors the lines
  to the new left edge. This changes only the display, not the query. A line whose first
  visible value is zero or negative can't be indexed and is hidden while the toggle is on.

<video src="../../assets/snippets/line-chart.webm" poster="../../assets/snippets/line-chart.png" controls loop muted playsinline width="100%"></video>

---

## Area Chart

**Best for:** how the parts of a total develop over time or across ordered categories.

- Set up the fields like a line chart, choose **Area** as the chart type and add a Color or Line style Dimension.
- The areas are always **stacked**: the top edge shows the total, and the height of an area its own value,
  which is also what the tooltip shows. To compare the series themselves, use a line chart, with
  a fill if you like.
- **Stacking** in the Properties panel switches between the values and **100%**, where each area shows its
  share of the total. The tooltip lists both the value and the share.
- In a 100% chart, shares are measured against the sum of all sizes, and negative values are drawn below zero:
  60, 20 and −20 become 60%, 20% and −20%. Dragging a zoom range on the percent axis has no effect.
- A series without data at a position counts as zero there.
- Works best with sums and counts. Averages are added up too, but their total has no meaning.
- If the chart shows the note "Sampled data: totals are too low", the result was limited to a sample
  of the rows. Filter the data or use a coarser date part to get exact totals.
- Linear regression, moving average, marginal rug and the **100** toggle are not available for several stacked series.
- Charts saved before areas were always stacked keep their look: overlapping areas over a date or number
  axis open as a line chart with a fill.

---

## Scatter Plot

**Best for:** correlation between two numeric measures.

- Place a Measure on X and a different Measure on Y.
- To plot **every row** instead of aggregated values, turn both numeric fields into Dimensions
  (right-click the field → **Dimension**). Numeric dimensions are continuous, so with one on each
  axis each row becomes a point.
- Add a Dimension to **Color** to distinguish groups.
- Add a Measure to **Size** to create a bubble chart.

<video src="../../assets/snippets/scatter-plot.webm" poster="../../assets/snippets/scatter-plot.png" controls loop muted playsinline width="100%"></video>

A Measure on **Size** (in **Field Overrides**) scales each point by its value. Here `Errors`
stays small almost everywhere, so the few points from an error burst stand out as large bubbles:

<video src="../../assets/snippets/size-by-measure.webm" poster="../../assets/snippets/size-by-measure.png" controls loop muted playsinline width="100%"></video>

---

## Tick Strip

**Best for:** distribution of a single measure without aggregation.

- Place a Measure on one axis; leave the other axis empty or use a low-cardinality Dimension.
- Each row in the data is drawn as an individual tick mark.
- Useful for seeing the spread and outliers in raw data.

---

## Cell Chart (Heatmap)

**Best for:** showing a value at the intersection of two categorical dimensions.

- Place a Dimension on X and a Dimension on Y.
- Add a Measure to **Color** — the cell is filled with a colour gradient.

---

## Gantt Chart

**Best for:** intervals and timelines (start/end events).

- Requires a Date or DateTime field defining the **start** time and another for the **end** time on the X axis.
- Each row is drawn as a horizontal bar spanning the interval.

---

## CDF Chart

**Best for:** cumulative distribution of a numeric measure.

- Place a Measure on the X axis.
- Each data point shows "what fraction of values are below this value".
- Useful for latency, response time, and percentile analysis.

---

## Map

**Best for:** where rows are, given longitude and latitude columns.

- Place a numeric **longitude** Dimension on X and a numeric **latitude** Dimension on Y (both
  continuous), then choose **Map** as the chart type. Each row becomes a point over country outlines.
- Color, Size, Shape and Tooltip work as in a scatter plot. Discrete Dimensions on the shelves become
  facets; each facet is its own map.
- **Bins:** with a Measure on the map (for example the count of rows on Size, or the sum of revenue on
  Color), DataSlicer groups the rows into longitude/latitude squares and draws one point per square,
  at its centre. Every row counts, however many there are. The width is chosen from the data's extent
  under the current filters and shown in the map's corner ("Binned 0.5°"). In the chart type settings,
  **Bin width** fixes a width instead, and **Points** groups by exact coordinates.
- With an automatic width, zooming in gives finer squares for the area you look at: once you stop
  zooming, DataSlicer queries the area in view (and a little around it) again. Back at the start view,
  the whole data is binned again. Maps with facets keep one width for all cells.
- **Background:** maps show country outlines and city names. If your administrator has set up map
  tiles, maps show those instead, with the tile provider's credit in the corner; **Background** in the
  chart type settings switches between **Tiles** and **Outlines**.
- You can also bin longitude and latitude yourself (**Create Bins…** on each field); the map then
  draws those bins at their centres.
- Each map fills its area and starts framed on its own points. The map uses the Mercator projection,
  so places near the poles (beyond 85° latitude) are not shown.
- **Pan and zoom:** drag to pan; the mouse wheel and a trackpad pinch zoom a map without facets, and Alt + wheel (Cmd + wheel on Mac) zooms a faceted map, so the page can still scroll; double-click to go back to
  the starting view. Zooming out stops when the world fills the map's width or height; in a wide map,
  pan up or down to reach the far north or south. Each facet pans on its own. The view is not saved
  with the sheet.
- With longitude/latitude on both axes but another chart type, DataSlicer shows a hint suggesting Map.

Country borders, coastlines and city names: [Natural Earth](https://www.naturalearthdata.com/) 1:110 million and 1:50 million (public domain). A wide view shows the largest cities; zooming in shows more.

---

## Overriding the chart type

In the **Properties** panel → **Chart Type**, use the dropdown to force a specific type. Choosing **Auto** returns control to DataSlicer's automatic selection.

---

## Multi-mark charts

You can combine chart types in a single view using [Measure Groups](measure-groups.md) — for example bars for one metric and a line overlay for another.
