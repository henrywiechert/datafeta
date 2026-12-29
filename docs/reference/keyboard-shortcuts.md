# Chart Controls & Keyboard Shortcuts

The app shows a short version of this page: click **?** at the top left, then **Chart controls**.

## Zoom and move

These work on charts with a number or time axis: scatter plots, lines, areas, Gantt charts and maps.
Bars, heatmaps and other charts without such an axis only support *Zoom to a range*.

| Action | macOS | Windows / Linux |
|---|---|---|
| **Zoom** around the pointer | `⌘` or `⌥` + scroll | `Alt` + scroll |
| **Zoom one axis** | the same with the pointer over the axis | the same with the pointer over the axis |
| **Move**, once zoomed in | drag | drag |
| **Back to the full view** | double-click | double-click |
| **Zoom to a range** | `⌘` + drag | `Ctrl` + drag |
| **Zoom to an area** (maps, scatter plots) | `⌘` + drag | `Ctrl` + drag |
| **Zoom in / out** | `W` / `S` | `W` / `S` |
| **Move left / right**, once zoomed in | `A` / `D` | `A` / `D` |
| **Reset** | `R` | `R` |
| **Measure a time span** (Gantt charts) | `⌥` + drag | `Alt` + drag |

- The letter keys work while the pointer is over the chart.
- **Zoom to a range** adds a filter, so the chart loads the rows in that range again. Hold `Shift` when you
  let go of the mouse button to apply the filter to all sheets. The other zooms only change the view.
- On the axis of a **Measure**, the filter compares the aggregated values, as the axis shows them: the
  points in the range stay. Such a filter belongs to its sheet, also with `Shift`. The value axis of
  bars, a stacked axis and an axis with several measures (Measure Values) do not zoom this way.
- **Zoom to an area:** on a map, and on a scatter plot with a number or time axis in both directions, the
  drag draws a rectangle and filters both directions in one step. A drag along a border of the chart
  selects one direction, as on other charts: along the top or bottom a range of X, along the left or
  right a range of Y. The preview shows which of the two you get. `Shift` works here too. With facets,
  both axes must be shared between them.
- A **map** without facets zooms by scrolling alone, see [Map](../building-charts/chart-types.md#map).
- With **facets**, an axis zooms only while it is shared between the facets. The link buttons (X and Y) in the
  toolbar switch that.

## Select, filter and highlight

| Click | What happens | Right-click |
|---|---|---|
| a **point, bar or other mark** | its details stay open, with buttons that filter by its values | |
| a **legend entry** | highlights it in the chart | keep only or exclude it, change its color |
| a **category** or **facet header** | selects it | keep only or exclude it, sort, label style |
| a **field** | selects it | bins, rename and more |
| a **facet** | | **Zoom facet** enlarges it |

`Ctrl` / `⌘` + click adds to a selection. On categories, facet headers and fields, `Shift` + click selects a range.
Drag categories or facet headers to reorder them, and selected fields to place them together.

## On a tablet

- **Place a field:** tap it and choose where it goes. Double-tap it for its menu.
- **Details of a point:** tap it.
- **Categories and facet headers:** tap them; the actions appear beside them.
- **Enlarge a facet:** double-tap it.

---

## Keyboard shortcuts

| Action | macOS | Windows / Linux |
|---|---|---|
| **Undo** | `Cmd+Z` | `Ctrl+Z` |
| **Redo** | `Cmd+Shift+Z` | `Ctrl+Shift+Z` |
| **Save snapshot** | `Cmd+S` | `Ctrl+S` |
| **Toggle left panel** | `Cmd+B` | `Ctrl+B` |
| **Toggle middle panel** | `Cmd+J` | `Ctrl+J` |

---

## Tips

- Undo/Redo history is **per sheet** — undoing on one sheet does not affect another.
- The undo stack is preserved as long as your browser session is active. Refreshing the page clears the history (but your last saved snapshot is unaffected).
- **Save** updates the snapshot you currently have open, in place. If no snapshot is open it asks for a name. See [Snapshots](../saving-sharing/snapshots.md#saving-a-snapshot).
- Save is not available when the server is deployed with read-only snapshot storage.
