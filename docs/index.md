# DataFeta User Manual

**DataFeta** is an interactive web-based tool for exploring and visualizing data — without writing any code or SQL. Connect to your data, drag fields onto a chart, and instantly see the results.

---

## What you can do with DataFeta

- **Connect to data** from CSV, Parquet, JSON/NDJSON/JSONL and Excel files, ClickHouse databases, or Kaggle datasets
- **Build charts** by drag-and-drop — bar, line, scatter, heatmap, timeline, and more
- **Filter and slice** your data interactively with checkboxes, sliders, and date pickers
- **Facet** charts into small multiples to compare groups side by side
- **Create computed fields** using SQL expressions and date binning
- **Save and share** your visualizations as snapshots

---

## Large datasets

<video src="assets/snippets/large-dataset.webm" poster="assets/snippets/large-dataset.png" controls loop muted playsinline width="100%"></video>

Explore hundreds of millions of rows in seconds. The clip shows 440 million New York taxi trips in a ClickHouse database: distance against fare, then one chart for each rate. The flat fare to JFK Airport stands out as a straight line. The clip runs in real time, with the database on the same computer.

- **The database does the work.** It reads every row, and your browser receives only what the chart needs. How long that takes depends on your database server.
- **Scatter plots show a sample.** Rows with the same position become one point. If more than 50,000 points are left, the chart draws a random selection of them, and the **S** next to the number of rows lights up. [More about scatter plots](building-charts/chart-types.md#scatter-plot)
- **Use ClickHouse for tables of this size.** An uploaded file can have at most 1 GB. [Connect to ClickHouse](getting-started/connecting-data.md#clickhouse)

*Data: [TLC Trip Record Data](https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page), NYC Taxi & Limousine Commission, without trips that have implausible distances or fares.*

---

## Quick Start

1. Open DataFeta in your browser.
2. On the **Data Sources** page, choose a data source and configure it (e.g. upload a CSV file). To look around first, open a [sample dataset](getting-started/connecting-data.md#sample-datasets) and skip to step 4.
3. Click **Connect**, then **Go to Visualization** in the message that appears.
4. Drag a field from the **Fields** panel onto the **X axis** or **Y axis** drop zones.
5. DataFeta automatically selects an appropriate chart type and runs the query.
6. Continue adding fields to color, size, filters, or as facets.
7. Choose **File → Save** to store the current view as a snapshot.

---

## Navigation

| Section | What you'll find |
|---|---|
| [Getting Started](getting-started/connecting-data.md) | How to connect to your data, [what fields are](field-basics/index.md), and how to build your first chart |
| [Building Charts](building-charts/index.md) | Build a chart step by step, with a clip for each; chart types, customization, faceting |
| [Filtering](filtering/index.md) | Filter by values, dates or from the chart, with a clip for each |
| [Advanced](calculated-columns/index.md) | [Calculating new columns](calculated-columns/index.md) and [combining tables](combining-tables/index.md) with clips |
| [Sheets & Dashboards](sheets-dashboards/index.md) | Keep several charts, filter them together and show them side by side, with a clip for each step |
| [Saving & Sharing](saving-sharing/index.md) | Save your work, open it again and share it, with clips; snapshots, files and links in detail |
| [Reference](reference/keyboard-shortcuts.md) | Keyboard shortcuts, connector details |

## Architecture diagrams

- [Backend architecture overview](reference/backend-architecture-overview.html)
- [Backend data source + plugin architecture](reference/backend-data-source-architecture.html)
