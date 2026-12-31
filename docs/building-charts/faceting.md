# Faceting (Small Multiples)

Faceting splits your chart into a grid of smaller charts, one per value of a dimension. This lets you compare patterns across groups without overlapping all the data into one chart.

---

## Creating a facet grid

Faceting comes from the axis shelves. A discrete field placed in front of the chart's own fields
on an axis splits the chart:

- **Column facets**: a discrete Dimension at the start of the **X** shelf gives one sub-chart per
  value, side by side, with the values as column headers.
- **Row facets**: a discrete Dimension at the start of the **Y** shelf gives one sub-chart per
  value, stacked.
- Use both together to create a full facet **grid** (M×N layout).

Discrete fields always come before continuous ones on a shelf, so on a scatter plot (continuous
fields on both axes) you can drop the facet field anywhere on the shelf. On a bar chart, the order
of the discrete fields decides the nesting. Drop the facet field at the *start* of the shelf so
that it becomes the outer level.

Each facet column of a bar chart (each facet row for horizontal bars) shows only the categories
that have data in it, so facets with fewer categories take less space. The same applies to
[distribution charts](chart-types.md#distribution-charts). The value axis stays shared.

A facet or a category whose values are all empty (NULL) is not drawn at all. Zero counts as a
value, and a sum or an average over no values is zero, so with those the facet stays. In a table
every combination is listed, also the one where all fields are empty.

<video src="../assets/snippets/faceted-bar-chart.webm" poster="../assets/snippets/faceted-bar-chart.png" controls loop muted playsinline width="100%"></video>

The same works for scatter plots. Here `Island` on X splits the scatter plot of all penguins
into one panel per island:

<video src="../assets/snippets/scatter-faceted.webm" poster="../assets/snippets/scatter-faceted.png" controls loop muted playsinline width="100%"></video>

Colouring by another discrete Dimension adds a third grouping. Adelie penguins live on all
three islands, the other two species on one island each:

<video src="../assets/snippets/scatter-faceted-colored.webm" poster="../assets/snippets/scatter-faceted-colored.png" controls loop muted playsinline width="100%"></video>

DataSlicer renders all charts with shared axis scales so values are directly comparable across panels.

---

## Facet headers

Each sub-chart has a label at the top (column facet) or left (row facet) showing the facet value. For long text values the labels are truncated — hover to see the full value.

Click a header to select it; Ctrl/Cmd + click and Shift + click select several. A right-click opens a menu to keep only or
exclude the selected values, to sort the facets, and to change the style of the labels. On a tablet, tap the headers; the
actions appear next to them. With the mouse, drag a header to move the facet, in nested headers within its group. The
same value then moves in all groups. See [Order of categories](chart-customization.md#order-of-categories).

### Lines between facets

Click the field names above or beside the headers and set a **Border width** from None to 4 px. With nested headers
every level has its own width: a line between two facets takes the width of the outermost level that changes there, so
with Region and Country the Region width separates the regions and the Country width the countries within one.
**Graded** makes outer levels thicker in one click. The width of a single level is also in **Label style…**, in the
right-click menu of its headers. Columns and rows have their own widths, and they apply to tables too.

---

## Scrolling large facet grids

If the number of facet values exceeds the screen area, the chart becomes scrollable. The axis labels and facet headers remain fixed while the chart content scrolls. Use the facet count control to limit how many values are shown.

---

## Background colors by facet

You can highlight specific facet rows or columns by dragging a Dimension onto the **Background** drop zone. Each value gets a distinct background colour, making it easy to identify groups at a glance.

In a [table](chart-types.md#table) the same drop zone fills the cells, and also accepts a Measure.

---

## Shared vs. independent scales

By default all sub-charts share the same axis domain so they are directly comparable. This is usually what you want. If values vary enormously across facets, you can explore per-facet dynamic scaling by removing the measure from the shared axis.
