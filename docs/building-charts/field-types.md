# Field Types & the Fields Panel

The **Fields panel** on the left lists every column available in your connected data. Fields are automatically classified along two independent axes: **Dimension vs. Measure** and **Discrete vs. Continuous**.

Text and dates start as discrete Dimensions, numbers as continuous Measures. One exception: a whole-number column
that holds at most 20 different values, each several times, starts as a discrete Dimension, because such a column is
usually a category (a year, a rating, a status code). DataSlicer checks this on the first 100,000 rows of the table.
Right-click a field to change what it is.

New to these terms? [Field basics](../field-basics/index.md) explains them in two short clips.

---

## Discrete vs. Continuous

This is the most fundamental property of a field — it determines how the chart encodes the field visually and what kind of axis or legend is produced.

| | Discrete | Continuous |
|---|---|---|
| **Values** | Finite, named categories | Numbers or a numeric range |
| **Axis type** | Categorical (one position per value) | Numeric / scaled |
| **Color legend** | Distinct colour per value | Colour gradient |
| **Chip colour in panel** | Blue | Green |

**Discrete** fields produce categorical groupings — the chart shows one band or position per distinct value.  
**Continuous** fields produce a numeric scale — the chart maps values to positions or sizes on a linear axis.

---

## Dimensions

Dimensions are fields used for **grouping, slicing, and labelling** — they are never aggregated.

They appear in the **Dimensions** section of the Fields panel.

### Discrete dimensions
Text and low-cardinality fields: `country`, `product_name`, `status`, `category`.  
Used to create categorical axes, split colour legends, and facet groups.

### Continuous dimensions
Date/time fields and numeric IDs: `order_date`, `timestamp`, `user_id`.  
Used when you want values placed on a true continuous scale — e.g. a timeline where the spacing between dates reflects elapsed time.

> **Note:** Date fields default to discrete mode (one tick per distinct date). Switch a date field to *continuous / timeline* mode in the field menu when you want proportional time-axis spacing.

Drag Dimensions to:

- **X axis** or **Y axis** — to group or scale the chart by that field. A further discrete field on an axis gives a separate sub-chart per value, see [Faceting](faceting.md)
- **Color** — discrete → one colour per value; continuous → colour gradient
- **Filters** — checkbox list (discrete) or date range picker (continuous)

---

## Measures

Measures are **numeric fields that must be aggregated** before they can be plotted (sum, average, median, min, max, count, …).

They appear in the **Measures** section of the Fields panel.

### Continuous measures
The common case: `revenue`, `temperature`, `duration_ms`, `price`.  
Values are placed on a linear scale; every standard aggregation applies.

### Discrete measures
Count-like or integer-range fields: star ratings, boolean flags, small enumerations.  
Treated categorically even though the underlying data type is numeric.

### Median

**Median** is the middle value of each group — the 50th percentile — and unlike the average it is barely moved by a few extreme values. Reach for it when a handful of outliers would otherwise drag the average away from what a typical row looks like.

It is offered on numeric measures only, and is computed the same way as the centre line of a box plot, so the two always agree on the same data. Non-finite values (NaN, infinity), which can appear in imported CSV data, are left out of the calculation.

!!! note
    Median is not available on stacked (union) tables. Each table is summarised separately there, and a median of per-table medians is not the median of the combined data.

### Latest / Earliest value

Besides the standard aggregations (sum, average, median, min, max, count, …), a measure can use **Latest value** or **Earliest value**: the value of the field at the row where a chosen datetime column is largest or smallest within each group. This is the natural "closing value per bucket" for gauge-like columns — e.g. the closing weight of a hive per day, rather than its sum or average.

Right-click a measure chip and choose **Latest value (by …)** / **Earliest value (by …)**. If the table has a single datetime column it is used automatically; otherwise pick the ordering column from the submenu.

!!! note
    Latest/Earliest value is not yet available on stacked (union) tables.

Drag Measures to:

- **X axis** or **Y axis** — to compute an aggregate for each group
- **Size** — to scale mark size by a number or a date (later dates are larger)
- **Color** — applies a gradient colour scale
- **Tooltip** — to show a value on hover without plotting it

### Table calculations

A measure on an axis can carry a **table calculation** — a second computation applied *after* aggregation:

- **Difference** — the change relative to the previous bucket. Useful for cumulative columns (e.g. an ever-increasing `weight` gauge): bucket the time axis by day or week and the chart shows the *increase per day/week*. The first bucket of each series is empty (there is no previous value).
- **% Difference** — the change relative to the previous bucket, in percent of that bucket's value. Empty for the first bucket of each series and when the previous value is 0.
- **Running Sum** — the cumulative total up to and including each bucket.
- **First Only** — keeps the value of the first bucket of each series and leaves every later bucket empty. Useful when rows keep being updated after they were created and only the original value matters. Combine it with **Earliest value (by …)** so the first bucket shows the very first row rather than, say, a sum of that bucket.

- **Rank** — the position of each value, `1` for the largest. Equal values share a rank, and the next rank is skipped (1, 2, 2, 4). If the chart has an ordering dimension such as a day, the values of **each day** are ranked against each other; otherwise all values in the chart are. In line and scatter charts, rank 1 is at the top.
- **% of Total** — the share of each value in the total, in percent. The total is that of **each day** if the chart has an ordering dimension, otherwise that of the whole chart, facets included. It adds up the values the chart shows. Negative values count by their size, as in 100 % charts: 60, 20 and −20 become 60 %, 20 % and −20 %.

Right-click a measure chip on an axis and choose **Table Calculation**. All calculations except **Rank** and **% of Total** require an ordering dimension on the shelf — typically a datetime field with a timeline bucket (day, week, month, …); any other dimensions (colour, facets) each get their own independent series. The ordering dimension may also live on the **Tooltip** shelf — handy for measure-vs-measure scatter plots where the time bucket defines the grain but is not plotted. If the ordering dimension is later removed, the calculation is ignored until one is added again.

!!! example "Daily weight increase vs. temperature"
    To plot the *per-day increase of a hive's closing weight* against the *daily maximum temperature* as a scatter chart:

    1. Drag `timestamp` to **Tooltip** and set it to **Day** (timeline) — this defines the per-day grain.
    2. Drag `hive_weight` to **X**, choose **Latest value (by timestamp)**, then **Table Calculation → Difference**.
    3. Drag `temperature` to **Y**, choose **max**.

    Each point is one day; hovering shows the date.

!!! example "How the ranking of products changes from month to month"
    1. Drag `order_date` to **X** and set it to **Month** (timeline).
    2. Drag `sales` to **Y**, then choose **Table Calculation → Rank**.
    3. Drag `product` to **Color**.

    Each line shows a product's place in every month, with the best at the top.

!!! example "Size of each database on the day it first appeared"
    A table has one row per change of a database, with `modification_time`, `size` and `database_name`. To show only each database's initial size:

    1. Drag `modification_time` to **X** and set it to **Day** (timeline).
    2. Drag `size` to **X**, choose **Earliest value (by modification_time)**, then **Table Calculation → First Only**.
    3. Drag `database_name` to **Y**.

    Each database shows a bar only on its first day; later days are empty.

**Zooming:** a zoom brush (Ctrl/Cmd + drag) on the axis of a table calculation only zooms the view: it adds no filter and does not run a new query, so the calculated values stay as they are. A rectangle on a scatter plot does the same for both axes. Use the zoom reset button to return. This works on line, area and scatter charts; on other chart types the brush does nothing on that axis.

!!! note
    Gaps in the time series are not filled in: if a bucket has no data, **Difference** compares against the last bucket that *does* have data.

---

## Axis ordering rule

On each axis, **discrete fields always come before continuous fields**. DataSlicer enforces this automatically when you drag multiple fields onto the same axis. The discrete fields define the categorical grouping; the continuous field provides the scale within each group.

---

## Field chip appearance

Field chips in the panel are colour-coded:

| Chip colour | Classification |
|---|---|
| Blue background | Discrete (dimension or measure) |
| Green background | Continuous (dimension or measure) |

The symbol `ƒ` on a chip indicates a **virtual / calculated column**.

---

## Long field names

A name that does not fit the panel is cut at its end. If your names share a long prefix, click the **→|** button in the **Dimensions** or **Measures** headline to cut the start instead, so the end stays visible. The button switches both lists, and the choice is remembered. Hover over a shortened name to see it in full.

---

## Renaming fields

Right-click a field in the Fields panel and choose **Rename** to give it a display alias. The original column name in the data is not changed.

---

## Drag-and-drop rules

- You can drag a field to **multiple drop zones** (e.g. a Dimension on both X axis and Color).
- Drag an item already on a drop zone to **reorder** it (for multi-field axes).
- Click **×** on a chip in a drop zone to remove it.
- Hold `Shift` while clicking to select multiple fields, then drag them all at once.
