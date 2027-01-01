# Build a chart

A chart starts with two fields: one on the X axis, one on the Y axis. DataSlicer draws after each field you add, so the first one already shows something, and picks a fitting chart type. Everything else is added the same way, one field at a time.

## Put fields on the axes

<video src="../assets/snippets/first-bar-chart.webm" poster="../assets/snippets/first-bar-chart.png" controls loop muted playsinline width="100%"></video>

1. Drag a dimension from **Fields** to the **X axis** (on a tablet: tap the field and choose **X Axis**).
2. Drag a measure to the **Y axis**.

The chart shows one bar for each value of the dimension. Not sure which field is which? See [Field basics](../field-basics/index.md).

## Choose how to summarise

<video src="../assets/snippets/choose-summary.webm" poster="../assets/snippets/choose-summary.png" controls loop muted playsinline width="100%"></video>

1. Right-click the measure on its axis (on a tablet: double-tap it).
2. Open **Aggregation** and choose, for example, **avg** for the average.

A field from **Measures** starts as a sum. That fits amounts such as revenue. A dimension that you turn into a measure is counted at first. For weights, prices or temperatures, the average usually says more. [More about measures](field-types.md#measures)

## Add color

<video src="../assets/snippets/color-by-dimension.webm" poster="../assets/snippets/color-by-dimension.png" controls loop muted playsinline width="100%"></video>

1. Open **Field Overrides**.
2. Drag a dimension to **Color**, beside the palette icon (on a tablet: tap the field and choose **Color**).

Each value gets a color of its own, and bars are split into stacked parts. With more values than the palette has colors, the colors repeat. A measure on **Color** gives a gradient instead. [More about colors](chart-customization.md#color-scheme)

## Show a trend over time

<video src="../assets/snippets/line-chart.webm" poster="../assets/snippets/line-chart.png" controls loop muted playsinline width="100%"></video>

1. Put a measure on the **Y axis**.
2. Right-click a date field in **Fields** (on a tablet: double-tap it), open **Timeline Parts** and choose a time step, such as **Month**.
3. Drag the date to the **X axis**. You get one bar for each step.
4. Right-click the date on the axis and choose **Continuous**. The bars become a line.

[More about line charts](chart-types.md#line-chart)

## Show every row

<video src="../assets/snippets/scatter-plot.webm" poster="../assets/snippets/scatter-plot.png" controls loop muted playsinline width="100%"></video>

1. Right-click a number in **Fields** (on a tablet: double-tap it) and choose **Dimension**. It is then no longer summarised.
2. Do the same with a second number.
3. Drag one to the **X axis** and the other to the **Y axis**.

Each row becomes a dot. If you get a table or rows of ticks instead, a number is discrete, as whole numbers with few different values are at first: right-click it and choose **Continuous**. [More about scatter plots](chart-types.md#scatter-plot)

## Split into small charts

<video src="../assets/snippets/scatter-faceted.webm" poster="../assets/snippets/scatter-faceted.png" controls loop muted playsinline width="100%"></video>

Drag another discrete dimension to the **X axis**. You get one chart for each of its values, side by side and on the same scale. On the **Y axis**, it places them below each other.

In a bar chart, drop it in front of the dimension that is already there. [More about small charts](faceting.md)

## Change the chart type

<video src="../assets/snippets/change-chart-type.webm" poster="../assets/snippets/change-chart-type.png" controls loop muted playsinline width="100%"></video>

1. Open **Field Overrides**.
2. Click the icon of the chart type you want.

The first icon in the row, **Auto-detect chart type**, lets DataSlicer choose again. [More about chart types](chart-types.md)
