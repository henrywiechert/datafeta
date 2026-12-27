# Virtual Columns & Calculated Fields

Virtual columns let you create new fields derived from your existing data — without modifying the source. They appear in the Fields panel alongside regular columns and can be used in charts and filters just like any other field.

---

## Opening the Virtual Column Manager

**Virtual Columns** at the top of the Fields panel lists the columns already defined. Click **+** next to it to add one.

---

## SQL Expressions

You can write any SQL expression supported by your data source.

Examples:

```sql
-- Profit margin as a percentage
revenue / NULLIF(cost, 0) * 100

-- Full name concatenated
first_name || ' ' || last_name

-- Bucketed age groups
CASE
  WHEN age < 18  THEN 'Under 18'
  WHEN age < 35  THEN '18–34'
  WHEN age < 55  THEN '35–54'
  ELSE '55+'
END
```

Give the column a **name** and click **Save**. The column immediately appears in the Fields panel as a Dimension or Measure (detected automatically from the expression return type).

---

## Numeric Binning

Binning groups a continuous numeric field into discrete buckets. This is useful for histograms and heatmaps.

1. Right-click a numeric field in the Fields panel and choose **Create Bins...**.
2. Choose the **width** of the bins with the slider, or type any other width. The preview shows how many rows fall into each bin. DataSlicer suggests a width that suits the data.
3. Click **Create**. The bins appear in the Fields panel as a discrete Dimension, for example `revenue_bin`. Each value is the start of its bin: with a width of 10, the bin `20` holds the values from 20 up to, but not including, 30.

For a histogram, right-click the numeric field and choose **Show as histogram**. It creates bins with the suggested width and places them on X and the count of the field on Y.

- The fields that were on X and Y are replaced; filters, color and the other settings stay. **Undo** brings the previous chart back. The bins stay in the Fields panel.
- If the field already has bins, they are used with their width.
- You can also build it by hand: place the bins on X and a Measure with the aggregation **count** on Y.

Good to know:

- The axis, the tooltip and the facet headers show bins as ranges, for example `20–30`. If the axis has no room for them, it shows where each bin starts.
- Bins without rows keep their place, so gaps in the data stay visible. If one far outlier would add too many empty bins, they are left out, and a note in the chart says how many.
- To make the bars touch, set the **Size** to its maximum.
- Bars sorted by value or by hand are an ordinary bar chart, without the empty bins.
- The preview includes joined and stacked tables, but no filters.
- To change the width later, click the bins under **Virtual Columns**. The change applies to all sheets that use them.

---

## Date / Time Binning

Group a DateTime field by a calendar unit.

1. Select a Date field and choose **Bin by**.
2. Available units: **Year**, **Quarter**, **Month**, **Week**, **Day**, **Hour**.
3. The binned field acts as a Dimension — drag it to the X axis for time-series charts with consistent spacing.

---

## Field Aliases

To rename a field for display purposes without creating a full virtual column:

1. Right-click a field in the Fields panel.
2. Choose **Rename**.
3. Enter the display name.

The alias is saved with your snapshot configuration and does not affect the underlying data.

---

## Editing and deleting virtual columns

Click a column under **Virtual Columns** to edit it, or click the **×** that appears next to it to remove it.
