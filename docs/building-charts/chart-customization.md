# Chart Customization

Most settings for the look of a chart are in **Field Overrides**, in the panel between the fields and the chart.

---

## Color Scheme

Controls how the **Color** encoding is rendered.

- **Categorical palettes** (e.g. Tableau 10, Set1) — for Dimension fields with distinct values. Each value gets a colour of its own; with more values than the palette has colours, they repeat.
- **Sequential / diverging palettes** (e.g. Viridis, Blues, RdBu) — for Measure fields on Color. Values are mapped to a colour gradient.

To change the palette, click the palette icon in **Field Overrides**.

**Color assignment** — in the same menu, for a discrete field on Color:

- **Palette order** (default): the first value shown gets the first colour of the palette, the second value the second colour, and so on. Filtering can change the colours.
- **Stable**: a value keeps its colour when you filter. The colour depends on the value's position among all values of the field, so a chart with a few values may not use the first colours of the palette.

Sheets saved before this setting existed stay on **Stable**.

**Color bias** — a slider that shifts the luminance/saturation of the selected palette. Useful when the default colours are too light or dark for your display.

**Manual colour** — right-click a value in the legend and choose **Color…** to give it a colour of its own. **Edit colors…** in the palette menu lists the values with their colours and can reset them.

---

## Size

When a Measure is placed on the **Size** drop zone:

- Click **Size** in **Field Overrides** to set the smallest and the largest mark size in pixels.
- Useful for bubble charts where you want to emphasize differences in magnitude.
- The **Reverse sizes** button next to the range draws larger values smaller, for example to make the lowest values or the earliest dates stand out. The legend follows.
- [Distribution charts](chart-types.md#distribution-charts) ignore a Size field. Their slider sets the length of the ticks, the height of the boxes, or the largest size of the dots.

---

## Labels

- Click the **Labels** icon in **Field Overrides** and turn on **Show labels** to display the measure value on each mark.
- Labels are automatically positioned to minimise overlap.

---

## Events (Line and Scatter Charts)

Some datasets mix measurement rows with rare event rows, for example test phases: the event rows carry a timestamp and a name, the measurement rows carry the values. Drop the field that names the events (e.g. `name`) on **Events** in **Field Overrides** to draw each event at its position on the continuous axis (usually time):

- **Lines** — a vertical line with its label at each event.
- **Bands (to next)** — a shaded band from each event to the next one, e.g. one band per test phase. The last band ends at the last data point of the chart.

The flag button next to the zone opens the settings: lines or bands, colour, line width, dashed, labels.

Hover near an event line (or anywhere in its band) to see the event's name and time in a tooltip. When many events sit close together and their labels overlap, switch **Labels** off and read them on hover.

How the events are found:

- Every row where the Events field has a value is an event. The events are queried on their own, so sampling and the measurement filters do not drop them.
- Of the sheet's filters, only those on the time axis field and on the Events field apply to the events. A filter on another column would remove all events, whose value there is empty.
- With facets, an event appears in the facet cells its own value matches; an event without a value for the facet field appears in every cell.
- At most 2,000 events are drawn; the chart notes when there are more.
- Zooming in with the brush narrows the events too; panning does not query them again.

---

## Sort Order (Bar Charts)

Right-click the measure on its axis (on a tablet: double-tap it) and open **Bar Sort Order**:

- **None (Natural Order)** — bars appear in the natural data order.
- **Ascending ↑** / **Descending ↓** — bars are sorted by the value of this measure.

### Order of categories

Right-click a category on an axis, or a facet header, to change the order of its field (on a tablet: tap it, then **More…**):

- **Sort ascending** / **Sort descending** — by name, number or date. Empty values come last.
- **Sort by value ↑ / ↓** — the same as the setting above, for charts that support it.
- **Manual order** — returns to your own order after another sorting.

For an order of your own, for example Low, Medium, High, drag a category along the axis, or a facet header along the headers, with the mouse; a line shows where it will land. If it is part of a selection, all selected categories move together. The chart scrolls when you reach its edge, and Escape cancels. Not available for dates and for more than 1,000 categories.

The order belongs to the field and the sheet: it also applies when the field makes facets or table headers. Colors, the legend and the order of stacked segments do not change. Values that appear later come after the ones you have ordered.

---

## Axis Formatting

- Axis tick labels are formatted automatically based on the field type (numbers use compact notation for large values, dates use locale-appropriate formats).
- To rename a field's axis label, right-click the field in the axis drop zone and choose **Rename**.
- Click an axis label to change its font size and orientation. For the values in facet headers, right-click one and choose **Label style…**; for the field names above or beside them, click the names.
- If the axis shows categories, the same dialog has a **Category labels** section with their font size and, on the X axis, their orientation. It also opens with a right-click on a category and **Label style…**. The space for the labels follows the font size, unless you have set it by dragging.
- Drag the line between an axis label or facet header and the chart to resize the label column or row. Use **Reset size** in the label's format dialog to return to the automatic size.

---

## Value Axis Start (Bar, Line and Scatter Charts)

Bars start at zero, because a bar's length shows its value. Lines and points are fitted to the data, unless they are drawn over a discrete field: these start at zero like the bars, so the axis stays put when you switch a bar chart to a line or scatter chart. To change this, click the numbers of the axis and choose under **Axis start**:

- **Auto** — bars, areas, filled lines and charts over a discrete field start at zero; other lines and points are fitted to the data.
- **From zero** — lines and points start at zero too.
- **Fit to data** — bars are fitted to the data too, which shows small differences between large values. The bars then start at the edge of the axis, and a small zigzag at the foot of the axis marks that it does not start at zero: compare the bars by the axis values, not by their lengths.

Stacked bars, areas and filled lines always start at zero: cut off, their segments and fills could not be compared. **Axis start** is therefore missing in their dialog. It changes nothing for values on both sides of zero, as zero is inside the axis anyway. The dialog of stacked bars and areas has [**Stacking**](chart-types.md#bar-chart) instead, which switches between the values and 100%. That is all it offers for 100% bars and areas, as their axis always shows the shares. Stacking is a setting of the sheet: all its stacks follow.

The choice belongs to the measure and applies in every facet. If the chart has several value axes, **Apply to all axes** sets the others too, and measures you add later. The same measure placed twice always starts in the same way. Measures combined in Measure Values share one axis and one setting.

A narrow axis far from zero writes its tick labels out ("3,960" instead of "4K"), so neighbouring ticks stay different.

---

## Axis Range (Bar, Line and Scatter Charts)

The axis of a measure normally takes its range from the data. You can fix its minimum, its maximum or both, for example to show a score on 0 to 100 or to give two sheets the same axis:

1. Click the numbers of the axis. A small dialog opens.
2. Enter **Min**, **Max** or both, and press Enter. An empty field means automatic: that end keeps following the data and the **Axis start** below. For a measure shown as a percentage, enter 50 for 50%.

With a mouse you can also **drag an end of the axis**. The number you grab follows the pointer: pull it towards the other end to show a larger range, or outwards to show a smaller one. The values snap to round numbers, and Escape cancels.

A small pin marks each fixed end. **Reset to automatic** in the dialog removes both.

- **It belongs to the measure.** The range applies in every facet, also with independent axes. Several measures on an axis each have their own; measures combined in Measure Values share one. It is saved with the sheet.
- **Values outside the range are cut off** at the edge of the chart. The data, totals and tooltips do not change. Bars on an axis without zero get the same zigzag as with **Fit to data**.
- **Stacked bars, areas and filled lines always include zero.** A minimum above zero has no effect on them.
- **A range that leaves nothing to show is not applied**, for example a maximum below all values while the minimum is automatic. The dialog says so. It also tells you when all values lie outside the range and the chart is therefore empty, which can happen after you split the measure by another field.
- **Zooming still works.** The fixed range is what the chart returns to when you reset the zoom. While the axis is zoomed, its ends cannot be dragged.
- 100% bars and areas and lines indexed to 100 have no range, as their axis does not show the measure's own values. For indexed lines you can still choose the axis start. Dates and categories have none either.

On a [dashboard](../advanced/dashboards.md) the range and its pins are shown, but the range, the start and the stacking cannot be changed.

---

## Chart Type Override

See [Chart Types](chart-types.md) for how to choose a specific chart type.
