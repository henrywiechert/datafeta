# Dashboards

A dashboard shows several sheets at once, each in a tile of its own. The tiles are live: you can point at the charts, filter them from the details of a mark or from the legend, and zoom them, as on a sheet.

New to this? [Sheets and dashboards](../sheets-dashboards/index.md) shows it in short clips.

---

## The buttons on a tile

| Button | What it does |
|---|---|
| **Undo**, **Redo** | Take back or repeat changes made on this tile |
| **Reset zoom** | Show the whole chart again |
| **Enter fullscreen** | Show only this tile; the same button brings the dashboard back |
| **Open in editor** (pencil) | Open the sheet to change its chart |
| **⋮** | Change the sheet, split the tile, or remove it |

---

## Where a tile lands

Drag a tile by its title. A blue area shows where it will land:

| Drop it on | Result |
|---|---|
| The side of another tile | It takes half of that tile's space, on that side |
| The middle of another tile | The two tiles swap places |
| The outer edge of the dashboard | It spans the full width or height |

The place the tile leaves closes first. If the other tile grows by that, the tile lands on more space than the blue area shows.

Press **Esc** while you drag to leave everything as it was.

---

## Filters

- **Filters of a sheet** also apply on the dashboard, but you change them on the sheet.
- **Global filters** can have a tile of their own. An empty tile offers **Global filters** as long as the dashboard has no such tile. It shows every [global filter](../filtering/global-filters.md), and changes apply at once.
- **Filters from a chart or its legend** become filters of that sheet. The other tiles do not follow. To filter all sheets, and with them all tiles, hold **Ctrl** (**⌘** on a Mac) while you click a filter button in the details, or **Shift** when you let go of a zoom drag.

---

## Good to know

- Each sheet can be on a dashboard once, and on several dashboards. To show a chart twice, duplicate its sheet.
- Changes to the layout cannot be undone. A tile forgets its undo steps when you leave the dashboard. It can also forget them when the layout changes: when a tile is moved, split or removed.
- If you delete a sheet, its tile becomes empty. If you delete a dashboard, its sheets stay.
- Rename or delete a dashboard like a sheet: right-click its tab, or click **⋮** beside the tabs.
- Dashboards are saved together with the sheets, in [snapshots](../saving-sharing/snapshots.md) and [files](../saving-sharing/export-import.md).
- The range, start and stacking of an axis can only be changed on the sheet.
- Categories on an axis and facet headers can only be selected on the sheet, so filtering by them needs the sheet, too.
