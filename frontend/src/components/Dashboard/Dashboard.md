# Dashboard

A dashboard shows several sheets side by side, each live in its own resizable
tile. Dashboards are tabs in the bottom bar, after the sheets; the "+" button
offers "New sheet" and "New dashboard". The plan and its decisions are in
`doc/plans/dashboard.md` (repository root).

## Files

| File | Role |
|---|---|
| `types/dashboard.ts` | `Dashboard`, the split-tree nodes and `DashboardLayoutOp` |
| `utils/dashboardLayout.ts` | Pure tree operations: split, remove, set a tile's sheet, set sizes, sanitize a loaded layout |
| `contexts/SheetContext.tsx` | Stores the dashboards next to the sheets; `updateDashboardLayout(id, op)` |
| `pages/DashboardPage.tsx` | The page: brand header with the file menu, metadata loading, the layout |
| `DashboardLayout.tsx` | Renders the tree as nested `react-resizable-panels` groups with `SplitHandle`s |
| `DashboardTile.tsx` | One tile: a `SheetView` with a header, or the sheet picker of an empty tile |

## Data model

```typescript
interface Dashboard { id; name; root: DashboardNode; createdAt; lastModified }

type DashboardNode =
  | { type: 'tile'; id; sheetId: string | null }          // null: empty tile
  | { type: 'split'; id; orientation; children; sizes };  // sizes: % per child
```

`horizontal` puts a split's children side by side, `vertical` stacks them.
Splitting a tile adds an empty tile after it; when the tile's split already
runs that way the new tile joins it, so the tree stays flat. Removing a tile
lets its siblings share its space, a split left with one child is replaced by
it, and removing the last tile leaves one empty tile.

Layout changes go through `updateDashboardLayout(id, op)`. The reducer applies
the operation to the latest tree, so several changes made before a re-render
(for example several groups saving their sizes after a window resize) all land.

Dashboards are saved wherever sheets are: browser storage
(`data-slicer-sheets` holds `{ sheets, dashboards }`), exported files and
server snapshots (`SavedConfiguration.dashboards` and `activeDashboardId`,
configuration version 1.1.0). A file saved while a dashboard was open opens on
it. Older files have no dashboards and load as before.

## Rules

- **A sheet appears at most once per dashboard.** While a tile is mounted, its
  view's reducer is the authoritative copy of the sheet (see `CONTEXTS.md`,
  "Sheet views"), so two tiles of one sheet would overwrite each other. The
  pickers offer only sheets not yet on the dashboard, `applyLayoutOp` refuses a
  repeated sheet, and `sanitizeLayout` empties repeated or unknown sheets when
  a layout is loaded. Several dashboards may show the same sheet: only one tab
  is mounted at a time.
- **A tile is a live view of its sheet.** A legend or tooltip filter action and
  a brush zoom on a tile change the sheet itself. The sheet's own filters
  always apply, shown or not.
- **Tiles always query the backend** (`SheetView` sets `forceRemote`), because
  the browser-side caches are not safe with several live sheets.
- **Pan and zoom of the viewport belong to the tile** and are not saved.
- **The tile header** has Undo and Redo (of the tile's own changes), Reset zoom
  and Open in editor, plus a menu: change sheet, split right, split below,
  remove. The view passes its controls to the header through its `header`
  render prop. There is no keyboard undo on a dashboard, and layout changes are
  not undoable.
- **Metadata.** The editor normally loads the table's columns. `DashboardPage`
  runs `useMetadataOperations` itself, with no axis fields and a dispatch that
  drops sheet actions, so a dashboard opened first still gets the columns its
  tiles wait for.

## Known limits

- A tile remounts, and so queries again and loses its undo history and
  viewport, when splitting or removing a neighbour moves it to another level
  of the tree, and whenever the dashboard tab is shown again.
- Shown-filter panels are not there yet (stage 6b). Changing a global filter
  elsewhere reaches a tile only when the dashboard is shown again.
