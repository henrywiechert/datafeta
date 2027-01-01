# Virtual Columns & Calculated Fields

Virtual columns let you create new fields derived from your existing data — without modifying the source. They appear in the Fields panel alongside regular columns and can be used in charts and filters just like any other field.

New to this? [Calculate new columns](../calculated-columns/index.md) shows it in short clips.

---

## Opening the Virtual Column Manager

**Virtual Columns** at the top of the Fields panel lists the columns already defined. Click **+** next to it to add one.

---

## SQL Expressions

An expression can use this part of SQL:

| | |
|---|---|
| **Arithmetic** | `+`, `-`, `*`, `/`, `%` and parentheses |
| **Numbers** | `ROUND(x, 2)`, `FLOOR(x)`, `CEIL(x)`, `ABS(x)`, `INT(x)` |
| **Text** | `a || b` or `CONCAT(a, ' ', b)`, `UPPER(a)`, `LOWER(a)`, `LENGTH(a)`, `SUBSTRING(a, 1, 3)`, `SPLIT(a, '-', 1)` |
| **Empty values** | `COALESCE(a, 'unknown')` puts a value of your own in their place, `NULLIF(x, 0)` makes a value empty. The value must suit the column: text for text, a number for numbers |
| **Groups** | `CASE WHEN … THEN … ELSE … END`, also one inside another |
| **Conditions** | `=`, `!=`, `<>`, `<`, `<=`, `>`, `>=`, `IN (…)`, `LIKE '…%'`, `BETWEEN … AND …`, `IS NULL`, joined with `AND`, `OR`, `NOT` |

Examples, each for a column of its own:

```sql
(revenue - cost) / revenue * 100
```

```sql
CONCAT(first_name, ' ', last_name)
```

```sql
CASE
  WHEN age < 18 THEN 'Under 18'
  WHEN age < 35 THEN '18–34'
  WHEN age < 55 THEN '35–54'
  ELSE '55+'
END
```

```sql
CASE WHEN country IN ('DE', 'AT') AND age >= 18 THEN 'yes' ELSE 'no' END
```

- **Column names** with spaces or special characters need double quotes: `"Body mass (g)" / 1000`. **Insert column** in the dialog adds them where they are needed. Text goes in single quotes.
- **A name in double quotes that is no column** counts as text if it has no space. A misspelt `"Bill-length"` is therefore not reported as missing.
- **Not supported:** comments, other functions, and other virtual columns.

Give the column a **name** and click **Create**. DataSlicer first checks the expression with the database. If something is wrong, the message appears below the expression, and nothing is saved.

The check looks at the types, not at every value. An expression that puts text where the column holds numbers, such as `COALESCE(cost, 'unknown')`, can pass it and fail in the chart. **Query** then turns red.

The column gets the **type** of its result. Choose another one under **Type** if you need it. Columns from before this check keep counting as text until you open and save them once.

The column appears in the Fields panel, marked with **ƒ**, as a discrete Dimension.

To use a number as a Measure, right-click it and choose **Measure**. It is counted at first. To change that, choose for example **sum** or **avg** under **Aggregation**. A column that you made **Continuous** before is summed up at once.

---

## Numeric Binning

Binning groups a continuous numeric field into discrete buckets. This is useful for histograms and heatmaps.

1. Right-click a numeric field in the Fields panel and choose **Create Bins...**.
2. Choose the **width** of the bins with the slider, or type any other width. The preview shows how many rows fall into each bin. DataSlicer suggests a width that suits the data.
3. Click **Create**. The bins appear in the Fields panel as a discrete Dimension, for example `revenue_bin`. Each value is the start of its bin: with a width of 10, the bin `20` holds the values from 20 up to, but not including, 30.

For a histogram, place the bins on X and a Measure with the aggregation **count** on Y.

- Bins are made of a column of the table. A virtual column has no **Create Bins...**.
- The axis, the tooltip and the facet headers show bins as ranges, for example `20–30`. If the axis has no room for them, it shows where each bin starts.
- Bins without rows keep their place, so gaps in the data stay visible. If one far outlier would add too many empty bins, they are left out, and a note in the chart says how many.
- To make the bars touch, set the **Size** to its maximum.
- Bars sorted by value or by hand are an ordinary bar chart, without the empty bins.
- The preview includes joined and stacked tables, but no filters.
- To change the width later, click the bins under **Virtual Columns**. The change applies to all sheets that use them.

---

## Date / Time Binning

Group a DateTime field by a calendar unit. This needs no virtual column.

1. Right-click the date field and open **Timeline Parts** or **Distinct Parts**.
2. Choose a unit, such as **Year**, **Month**, **Week**, **Weekday**, **Day** or **Hour**.
3. Drag the field to an axis.

**Timeline Parts** keep the order in time: January 2024 and January 2025 are two values. **Distinct Parts** put the same part of all dates together: there is one January.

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
