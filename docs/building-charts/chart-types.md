# Chart Types

DataSlicer automatically selects the most appropriate chart type based on the fields you place on the axes. You can also [choose the type yourself](#overriding-the-chart-type).

---

## Bar Chart

**Best for:** comparing values across discrete categories.

- Place a Dimension on one axis and a Measure on the other.
- Sort bars by the measure value (ascending or descending) with [**Bar Sort Order**](chart-customization.md#sort-order-bar-charts).
- A bar split by a Color Dimension is stacked. To switch between the values and **100%**, where each part shows its
  share of the bar's total, click the numbers of the value axis and choose under **Stacking**.
- Dragging a zoom range on the value axis of bars has no effect. On the category axis it filters as usual.
- A date as a Measure, such as the latest date per customer, is drawn as dots on an axis that fits the dates. Bars have
  to start at zero, and there is no zero for dates. Right-click the date field, choose **Measure**, then **Continuous**.
- For a histogram, create bins of a numeric field and place them on X, with a count on Y. See
  [Numeric Binning](../advanced/virtual-columns.md#numeric-binning).

---

## Line Chart

**Best for:** trends over time or ordered categories.

- Typically a Date/DateTime Dimension on X and a Measure on Y.
- A date field starts out **discrete** (one bar per distinct value). Right-click it on the shelf
  and choose **Continuous** to put it on a timeline; the bars become a line.
- Multiple lines appear when a Color or Line style Dimension is added. This also works over a discrete field, for example
  when you switch a bar chart to a line.
- **Fill:** the button in the **Line style** row of **Field Overrides** fills each line down to zero,
  with an adjustable opacity. The fills of several lines overlap. The value axis of a filled line
  always starts at zero.
- Works well for comparing multiple measures using [Measure Groups](measure-groups.md).
- To compare **growth** rather than absolute values (like a stock comparison chart), click the
  **100** toggle in the chart toolbar. Every line is divided by its value at the left edge of
  the view, so all lines start at 100 there (105 = +5 %). Panning or zooming re-anchors the lines
  to the new left edge. This changes only the display, not the query. A line whose first
  visible value is zero or negative can't be indexed and is hidden while the toggle is on.

<video src="../assets/snippets/line-chart.webm" poster="../assets/snippets/line-chart.png" controls loop muted playsinline width="100%"></video>

---

## Area Chart

**Best for:** how the parts of a total develop over time or across ordered categories.

- Set up the fields like a line chart, choose **Area** as the chart type and add a Color or Line style Dimension.
- The areas are always **stacked**: the top edge shows the total, and the height of an area its own value,
  which is also what the tooltip shows. To compare the series themselves, use a line chart, with
  a fill if you like.
- To switch between the values and **100%**, where each area shows its share of the total, click the numbers of
  the value axis and choose under **Stacking**. The tooltip lists both the value and the share.
- In a 100% chart, shares are measured against the sum of all sizes, and negative values are drawn below zero:
  60, 20 and −20 become 60%, 20% and −20%.
- Dragging a zoom range on the value axis of a stacked chart has no effect, with values or shares: a filter
  would compare each part, not the total the axis shows.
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
  axis each row becomes a point. A whole number with few different values starts as a discrete
  Dimension: choose **Continuous** for it as well.
- Add a Dimension to **Color** to distinguish groups.
- Add a Measure to **Size** to create a bubble chart.
- **Zoom to an area:** Ctrl + drag (Cmd + drag on Mac) draws a rectangle and filters both axes to it in
  one step, for example to pick out a cluster. With Measures on the axes, the points whose aggregated
  values lie inside stay. A drag along a border of the chart selects one direction only. See
  [Chart Controls](../reference/keyboard-shortcuts.md#zoom-and-move).
- On larger tables, rows with the same position are loaded only once, as their points cover each other. If you switch on
  an overlay that counts rows (**Linear Regression**, **Density**, **Hexbin**, or **Reference Lines** such as the mean),
  DataSlicer loads all rows, so its numbers are right.
- Above 50,000 rows (20,000 with a discrete Color field), such an overlay is computed from a random sample, and the **S**
  next to the number of rows lights up. Rare points can then be missing in the chart; they come back when you switch the
  overlay off. The limits are in the **Query optimization settings** in the chart toolbar.

<video src="../assets/snippets/scatter-plot.webm" poster="../assets/snippets/scatter-plot.png" controls loop muted playsinline width="100%"></video>

A Measure on **Size** (in **Field Overrides**) scales each point by its value. Here each bubble is an
airline, placed by its average distance and departure delay. Its size shows the number of flights:

<video src="../assets/snippets/size-by-measure.webm" poster="../assets/snippets/size-by-measure.png" controls loop muted playsinline width="100%"></video>

---

## Distribution Charts

**Best for:** how the values of a numeric or date field are spread, for example response times per server.

- Turn the numeric field into a Dimension (right-click the field → **Dimension**) and place it on one axis.
  Numeric dimensions are continuous, so the chart shows single rows instead of a total.
- Leave the other axis empty, or place a discrete Dimension there to compare its values side by side.
- There are three variants. The small arrow on the distribution button in **Field Overrides** switches
  between them:

| Variant | Shows | Good for |
|---|---|---|
| **Tick-Strip** | A line at each value | The range of the values, gaps and outliers |
| **Box-Plot** | Five numbers: minimum, lower quartile, median, upper quartile, maximum | Comparing many categories, tables of any size |
| **Beeswarm** | A dot for each row | The shape: where many rows are, and whether there is more than one peak |

- **Band thickness** in the chart toolbar gives the categories more space.

### Tick Strip

- Equal values are drawn on top of each other, so a tick strip does not show how many rows have a value.
- The **Size** slider sets the length of the ticks.

### Box Plot

- The box reaches from the lower to the upper quartile, with a line at the median. The lines on both sides end at the
  smallest and the largest value; outliers are not drawn separately.
- It is always computed from all rows, however large the table is.
- The tooltip lists the five numbers and the number of rows.

### Beeswarm

- Dots with close values are placed side by side, so the swarm is wide where there are many rows.
- Color works as in a scatter plot, and the tooltip shows the row of a dot.
- The **Size** slider sets the largest size of the dots. They shrink if a category would not fit into its band. If that
  is not enough, all categories are squeezed by the same factor and dots overlap. Their widths can still be compared.
  More **band thickness** makes a dense swarm easier to read.
- With facets, each cell chooses the size of its dots on its own. Compare widths within a cell, not between cells.
- At most 10,000 dots are drawn. To change this, open the **Query optimization settings** in the chart toolbar and set
  **Max points (beeswarm cap)**. The other point limits there apply too, so the lowest one counts.
- Larger tables are sampled, and the **S** next to the number of rows lights up. The sample keeps the share of each
  category and its smallest and largest value. With a discrete Color field, this applies to each color instead.
- With a Measure on Color, Label or Tooltip, the rows are grouped: there is one dot for each different value instead of
  one for each row.

---

## Cell Chart (Heatmap)

**Best for:** showing a value at the intersection of two categorical dimensions, or along a single one.

- Place a Dimension on X and a Dimension on Y.
- With a discrete Dimension on only one of them, the cells form a single row or column.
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

## Density Chart

**Best for:** the shape of a distribution, for example whether the values have more than one peak.

- Turn a numeric field into a Dimension (right-click the field → **Dimension**), place it on X and choose
  **Density** as the chart type. The chart is a smooth curve, high where many rows are. The Dimension has to be
  continuous: if the chart does not change, right-click the field and choose **Continuous**.
- A discrete Dimension on **Color** draws one curve per value in the same chart. On Y it gives each value a chart
  of its own.
- Each curve is scaled to its own number of rows. Compare where the curves peak and how wide they are, not how
  many rows they stand for. The Y axis therefore has no numbers. For counts, use a
  [histogram](../advanced/virtual-columns.md#numeric-binning).
- **Smoothing** below the chart types decides how much detail you see: too little shows chance bumps, too much hides
  real peaks. The other settings there change the fineness of the curve, its line and its fill.
- Large tables are sampled, and the **S** next to the number of rows lights up. Each curve is drawn from at most
  10,000 rows, also while the **S** is off.

---

## Pie Chart

**Best for:** the shares of a few parts in one total.

- Place a Measure on X or Y, a discrete Dimension on **Color**, and choose **Pie** as the chart type. Each value of the
  Dimension becomes a slice, labelled with its share. A value whose total is zero or empty gets no slice.
- Use a sum or a count. Averages do not add up to a total, so their shares have no meaning.
- A discrete Dimension on an axis gives one pie per value. Each pie shows the shares within its own total. To show how
  large the totals are, drag the same Measure onto **Size** as well: a smaller total then gives a smaller pie.
  Very small pies all get the same smallest size, so that they stay visible.
- Several Measures on one axis give a pie each. With Measures on both axes there is no pie.
- A pie whose slices are partly positive and partly negative cannot be drawn, and a message says so. Use a bar chart
  instead. If all slices are negative, the pie shows their sizes.
- Many or similar slices are hard to compare; a bar chart sorted by value shows them better.
- The pie chart is marked as experimental in the app.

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
- **Zoom to an area:** Ctrl + drag (Cmd + drag on Mac) draws a rectangle and filters longitude and
  latitude to it in one step. The map then loads only the rows inside and frames them, so bins get
  finer, with facets too. Hold Shift when you let go to apply the area to all sheets. A drag along a
  border of the map selects one direction: along the top or bottom a range of longitude, along the left
  or right a range of latitude. **Reset zoom** in the chart toolbar removes the filters again.
- With longitude/latitude on both axes but another chart type, DataSlicer shows a hint suggesting Map.

Country borders, coastlines and city names: [Natural Earth](https://www.naturalearthdata.com/) 1:110 million and 1:50 million (public domain). A wide view shows the largest cities; zooming in shows more.

---

## Table

**Best for:** reading exact values by two sets of categories (a pivot table).

- Place only discrete fields on the axes: those on Y become row headers, those on X column headers. This is what
  DataSlicer draws by default when no axis holds a continuous field.
- Drag fields onto **Label** to write their values into the cells, one line per field. The cells show the values
  only; hover a cell to see each value with its field name, and click to pin the tooltip and filter from it.
- **Show labels** in the Labels settings hides the text again; the cells then show a symbol each.
- A field on **Size** or **Shape** adds a symbol to each cell. Without them, a table with text shows no symbols.
- **Color** colours the symbols if the cells have any, otherwise the text. If the colour field splits a cell into
  several values, each is written in its colour.
- **Background** fills the cells. Besides a Dimension, a table also accepts a Measure there, drawn as a gradient;
  its button holds the colour scheme and the opacity. A cell that holds several values of a Dimension stays unfilled.
- If another field, such as a Dimension on Color, splits the cells, a Measure on Background still colours each cell
  by its value as a whole: a sum or count of the parts added up, a minimum or maximum taken over the parts. The legend
  shows the range of these cell values. An average, median or distinct count of a whole cell cannot be had from its
  parts, so such cells stay unfilled.
- To set a Label field in **bold** or *italic*, right-click it on the Label shelf and choose **Text Style**. This
  tells the lines of a cell apart.
- A Measure on an axis becomes a column (Y) or a row (X) beside the cells, with its value for each table row or
  column.
- The table is as large as its content: a column is as wide as its values and its header need, a row as high as its
  cells need. It does not stretch to fill the area, and a wide table scrolls sideways. Drag a border between cells to
  resize all of them; **Reset Facet Sizes** in the right-click menu returns to the automatic size.
- The table is paged; choose the rows per page below it.

---

## Overriding the chart type

Open **Field Overrides** and click the icon of a chart type. The first icon in the row, **Auto-detect chart type**, returns to DataSlicer's automatic selection.

---

## Multi-mark charts

You can combine chart types in a single view using [Measure Groups](measure-groups.md) — for example bars for one metric and a line overlay for another.
