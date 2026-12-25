# Measure Groups (Multiple Metrics)

A Measure Group draws **several measures in the same chart, on one value axis**. Each measure can have its own mark, size and colour.

---

## When to use a Measure Group

Use it to compare measures that share a unit and an X axis, for example `revenue` and `cost` over time, or a `target` line on top of `revenue` bars.

Measures with very different value ranges are better placed on the axis one by one: each then gets its own pane with its own axis.

---

## Building one

1. Drag **MeasureValues** from the Measures list to the Y (or X) axis.
2. Drag **MeasureNames** to **Color**, so the measures can be told apart and get a legend.

The **Measure Group** section in the Properties panel lists the measures of the group. An empty group is filled with all measures; drag measures in or remove them to change it. The same measure can be in the group several times with different aggregations.

---

## Settings for the group and for single measures

With MeasureValues on an axis, **Field Overrides** has these rows:

| Row | Applies to |
|---|---|
| **ALL** | The whole sheet |
| **Measure Group** | All measures of the group |
| One indented row per measure | Only this measure |

A measure's own setting wins over the group's, and the group's wins over the sheet's. The reset button of a row removes its settings.

The group and its measures offer these settings:

| Setting | Notes |
|---|---|
| **Chart type** | Line, area, points, ticks or bars |
| **Line style and fill** | For lines |
| **Value axis** | Group only: all measures share one axis |
| **Color** | Single measures only, while Color is empty or holds MeasureNames |
| **Size** | Line width, point radius or bar width, depending on the chart type |
| **Labels** | On, off, and font size. **On** also works while labels are off for the sheet |

Fields for Color, Size or Label can only be set for the whole sheet, in the **ALL** row.

To fix the minimum or maximum of the shared axis, click its numbers. See [Axis Range](chart-customization.md#axis-range-bar-line-and-scatter-charts).

Measures with the same settings are drawn together, so bars still stack. Lines, ticks and points are drawn in front of bars.

---

## Example: bars with a target line

1. Drag `month` to X, **MeasureValues** to Y and **MeasureNames** to Color. The chart shows stacked bars.
2. In the Measure Group section, keep `revenue`, `cost` and `target`.
3. In Field Overrides, open the `target` row and choose **Line**.

Result: `revenue` and `cost` as stacked bars with `target` as a line on the same axis.

---

## Example: lines with circles (Tableau's dual axis)

Placing **MeasureValues** twice on the same axis draws the measures twice in one pane, on the same scale. In Tableau this is a dual axis with synchronized axes.

1. Drag a continuous date to X, **MeasureValues** to Y and **MeasureNames** to Color. The chart shows lines.
2. Drag **MeasureValues** to Y a second time. Nothing changes yet, because both are drawn as lines. Field Overrides now has a second row, **Measure Group (2)**.
3. Open that row and choose **Scatter**. Set the size of the circles there as well.

To write the values into the circles, choose **Labels → On** in the same row and make the circles larger. The labels move into the circles as soon as all of them fit; until then they stand above. Values of 100 and more lose their decimals if that makes them fit; the tooltip shows the exact value.

The rows of the single measures belong to the first MeasureValues. Only their colours also apply to the second.
