# Multi-Sheet Workspaces

Sheets let you maintain multiple independent visualizations in a single session, all connected to the same data source.

New to this? [Sheets and dashboards](../sheets-dashboards/index.md) shows it in short clips.

---

## Working with sheets

The sheets are tabs at the bottom of the window.

| To | Do this |
|---|---|
| Add a sheet | Click **+** beside the tabs and choose **New sheet** |
| Open a sheet | Click its tab |
| Rename, duplicate or delete it | Right-click its tab. For the open sheet, you can also click **⋮** beside the tabs |
| Change the order | Drag the tabs |

- A new sheet starts empty. A duplicate starts as an identical copy, with its filters, and opens at once.
- A sheet is deleted without asking, and you cannot undo it. The last sheet cannot be deleted.
- To see several sheets at the same time, put them on a [dashboard](dashboards.md).

---

## What sheets share

Changing fields, filters or properties on one sheet does not affect the others. These are the same on all sheets:

- the data source with its tables, joins and unions
- [virtual columns](virtual-columns.md)
- [global filters](../filtering/global-filters.md)

---

## Undo / Redo per sheet

Each sheet maintains its own independent undo/redo history. Undo on Sheet 2 will not affect the state of Sheet 1.

| Action | macOS | Windows / Linux |
|---|---|---|
| Undo | `Cmd+Z` | `Ctrl+Z` |
| Redo | `Cmd+Shift+Z` | `Ctrl+Shift+Z` |
