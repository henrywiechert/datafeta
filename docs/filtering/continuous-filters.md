# Continuous Filters

Continuous filters let you restrict a numeric measure or a numeric dimension to a specific range.

---

## Adding a continuous filter

Drag any **Measure** or continuous numeric field onto the **Filters** drop zone.  
A range slider opens showing the minimum and maximum values found in the data.

A measure with a [table calculation](../building-charts/field-types.md#table-calculations) can't be filtered by its result, because filters run before the calculation. Its filter card says so and has no effect on the chart. To filter the value before the calculation, set **Table Calculation → None** in the menu of the filter chip.

The data table shows single rows. A filter on an aggregated value, such as `revenue(sum)`, selects groups of rows, so it does not apply there. The table says so while such a filter is set.

The same holds for a sheet without any measure, such as a scatter chart of single rows or a list of categories: a [global filter](global-filters.md) on an aggregated value has no effect there.

---

## Setting a range

- Drag the **left handle** to set the minimum value.
- Drag the **right handle** to set the maximum value.
- Or type exact numbers directly into the **min / max input boxes** below the slider.

Click **Apply** to run the query with the new range applied.

---

## Full range (no filter)

Set the slider back to the full min–max extent to effectively remove the range restriction without deleting the filter card.

---

## Keeping empty (NULL) values

By default, a range only lets through rows that have a value in it: as soon as a minimum or maximum is set, rows where the field is empty (NULL) are filtered out.

Tick **Keep NULL** below the min / max inputs to let those rows through as well. This is useful with stacked or joined tables, where rows coming from a table that does not have the field are empty in that column and would otherwise disappear. The filter pill then reads `[min - max] + NULL`.

!!! note
    If the same field is also placed on an axis as a continuous dimension, rows without a value still cannot be drawn on that axis and are left out of the chart.

---

## Stacked tables: choosing which tables a filter applies to

On stacked (union) tables, a continuous filter only constrains the tables that have the field; the others keep all their rows. Some tables, however, carry a column without real values in it — ClickHouse columns are usually not nullable, so a column that does not apply to a table is often filled with a placeholder such as `0`. A range filter on that column would then remove every row of such a table, and **Keep NULL** does not help because the values are not empty.

In the **Filters** panel, the expanded filter shows a small **Tables: all** button next to **Keep NULL**. Click it to open the list of stacked tables, and untick the tables the filter should not touch: they keep all their rows, whatever the column holds. At least one table stays ticked; ticking all of them again applies the filter to every table that has the field. While the list is closed, the button shows how many tables the filter applies to (e.g. **Tables: 2 of 4**). Tables are matched by name, so the choice also covers a table of the same name stacked from another database.

!!! example "RNTI filter on scheduling tables only"
    `dlFdSchedData`, `ulFdSchedData`, `dlLoadControlData` and `ulLoadControlData` are stacked. All of them have an `rnti` column, but the load-control tables hold `0` in every row. Filter `rnti` to the wanted range, click **Tables: all** and untick `dlLoadControlData` and `ulLoadControlData`. The scheduling tables are filtered by RNTI; the load-control tables keep all their rows.

---

## Quick filter from a chart tooltip

Click a mark to pin its tooltip. Each row that shows a continuous number gets three buttons next to its value:

| Button | Keeps |
|---|---|
| **≤** | values up to and including the hovered value |
| **=** | exactly the hovered value |
| **≥** | the hovered value and above |

The click adds a range filter for that field, or changes the one already there. **≤** only moves the maximum and **≥** only moves the minimum, so **≥** on one mark followed by **≤** on another narrows the filter to the range between them. **Keep NULL** and the table choice stay as they were.

On a measure such as `revenue(sum)` the filter applies to the aggregated value, as if the measure had been dropped onto the **Filters** drop zone.

Hold **Cmd** (Mac) or **Ctrl** (Windows, Linux) while clicking to make it a [global filter](global-filters.md) that applies to all sheets.

Datetime fields, table calculations and Measure Values rows have no buttons.

---

## Removing a continuous filter

Click the **×** on the filter pill in the filter bar.
