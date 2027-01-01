# Building Your First Chart

After connecting to a data source, click **Go to Visualization** in the message that appears, or a sheet tab at the bottom. A sample dataset takes you there by itself. This workspace is where you build and explore charts.

---

## Workspace layout

```
┌──────────────┬──────────────┬──────────────────────────────┐
│              │  Filters     │  [ X axis drop zone ]        │
│   Fields     │  ──────────  │  [ Y axis drop zone ]        │
│   Panel      │  Overrides   │  ────────────────────        │
│              │  ──────────  │                              │
│              │  Overlays    │       Chart Area             │
│              │  ──────────  │                              │
│              │  Measure     │                              │
│              │  Group       │                              │
└──────────────┴──────────────┴──────────────────────────────┘
```

- **Fields panel** (left) — all columns from your data, grouped as Dimensions and Measures, and your virtual columns; above them, the **Data Source** card holds the database/table selector and the join controls
- **Middle panel** — stacked vertically from top to bottom:
    - **Filters** — drag fields here to filter; configure values and click Apply
    - **Field Overrides** — per-field chart type, color, and label settings
    - **Overlays** — additions such as a regression or reference lines; shown only when the chart can have them
    - **Measure Group** — the measures that share one axis, see [Measure Groups](../building-charts/measure-groups.md)
- **Chart panel** (right) — at the top, two stacked drop zones:
    - **X axis drop zone** — drag a Dimension or Measure here for the horizontal axis
    - **Y axis drop zone** — drag a Dimension or Measure here for the vertical axis
    - Below the drop zones, the rendered chart fills the remaining space

All three panels are resizable by dragging the dividers, and each can be collapsed to give the chart more space.

To collapse a panel, double-click its divider — or press `Ctrl+B` for the Fields panel and `Ctrl+J` for the middle panel (`Cmd+B` and `Cmd+J` on macOS). A collapsed panel leaves a narrow labelled rail behind; click the rail (or its `>` arrow) to bring the panel back. Dividers can also be resized from the keyboard: focus one with `Tab`, then use the arrow keys, or `Home` / `End` to jump to the smallest and largest allowed size. Panel sizes and collapsed state are remembered per sheet.

---

## Step-by-step: your first bar chart

### 1. Add a field to the X axis

Drag any field from **Dimensions** in the Fields panel and drop it on the **X axis** drop zone at the top of the chart area. [Field basics](../field-basics/index.md) explains what Dimensions and Measures are.

### 2. Add a field to the Y axis

Drag a field from **Measures** and drop it on the **Y axis** drop zone. DataSlicer automatically runs the query and displays a bar chart.

<video src="../assets/snippets/first-bar-chart.webm" poster="../assets/snippets/first-bar-chart.png" controls loop muted playsinline width="100%"></video>

### 3. Add colour

Open **Field Overrides** and drag a Dimension onto **Color**. The bars are now split and colored by that dimension.

<video src="../assets/snippets/color-by-dimension.webm" poster="../assets/snippets/color-by-dimension.png" controls loop muted playsinline width="100%"></video>

### 4. Filter the data

Drag any field from the Fields panel onto the **Filters** drop zone at the top of the middle panel. A filter card appears — check or uncheck values (for text fields) or set a range (for numeric/date fields). Click **Apply** to refresh the chart.

<video src="../assets/snippets/filter-values.webm" poster="../assets/snippets/filter-values.png" controls loop muted playsinline width="100%"></video>

### 5. Look closer

Click a bar to keep its details open. Charts with a number or time axis also zoom and move, see [Chart Controls](../reference/keyboard-shortcuts.md). In the app, the same list is under **?** → **Chart controls**.

### 6. Save

Choose **File → Save** at the top left to store the current configuration as a snapshot. [More about saving and sharing](../saving-sharing/index.md)

---

The next steps, each with a clip: [Build a chart](../building-charts/index.md).

---

## Tips

- **Auto chart selection** — DataSlicer picks the best chart type for your field combination. You can [change the chart type](../building-charts/index.md#change-the-chart-type) in **Field Overrides**.
- **Swap axes** — Use **Swap X/Y Axes** (⇄) in the toolbar below the chart to flip the orientation.
- **Undo / Redo** — Press `Cmd+Z` / `Cmd+Shift+Z` (macOS) or `Ctrl+Z` / `Ctrl+Shift+Z` (Windows, Linux) to undo or redo changes.
