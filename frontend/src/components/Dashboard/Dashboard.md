# Dashboard

A dashboard shows several sheets side by side, each live in its own resizable
tile. Dashboards are tabs in the bottom bar, after the sheets; the "+" button
offers "New sheet" and "New dashboard". The plan and its decisions are in
`doc/plans/dashboard.md` (repository root).

## Files

| File | Role |
|---|---|
| `types/dashboard.ts` | `Dashboard`, the split-tree nodes, `DashboardLayoutOp` and `DashboardDropSide` |
| `utils/dashboardLayout.ts` | Pure tree operations: split, remove, move, swap, set a tile's sheet, make the filter panel, set sizes, sanitize a loaded layout |
| `contexts/SheetContext.tsx` | Stores the dashboards next to the sheets; `updateDashboardLayout(id, op)` |
| `pages/DashboardPage.tsx` | The page: brand header with the file menu, metadata and filter value loading, the layout |
| `DashboardLayout.tsx` | Renders the tree as nested `react-resizable-panels` groups with `SplitHandle`s, and the feedback while a tile is dragged |
| `useTileDrag.ts` | The drag that moves a tile: drop zones, outer bands, the landing area |
| `DashboardTile.tsx` | One tile with its header: a `SheetView`, the filter panel, or the picker of an empty tile |
| `DashboardFilterPanel.tsx` | The filter panel's body: a card for every global filter |
| `hooks/useSessionFilterRefresh.ts` | Lets a tile re-query when an applied global filter it uses changes |

## Data model

```typescript
interface Dashboard { id; name; root: DashboardNode; createdAt; lastModified }

type DashboardNode =
  | { type: 'tile'; id; sheetId: string | null; globalFilters?: true } // null: empty tile, or the filter panel
  | { type: 'split'; id; orientation; children; sizes };               // sizes: % per child
```

`horizontal` puts a split's children side by side, `vertical` stacks them.
Splitting a tile adds an empty tile after it; when the tile's split already
runs that way the new tile joins it, so the tree stays flat. Removing a tile
lets its siblings share its space, a split left with one child is replaced by
it, and removing the last tile leaves one empty tile. Moving a tile is both:
it is taken out (as when removed) and put beside the target with the same rule
as a split, taking half of the target's space and keeping its id. A move along
an outer edge puts it beside the whole layout. A swap (`swapTiles`) exchanges
what two tiles show and leaves the tree as it is.

Layout changes go through `updateDashboardLayout(id, op)`. The reducer applies
the operation to the latest tree, so several changes made before a re-render
(for example several groups saving their sizes after a window resize) all land.

Dashboards are saved wherever sheets are: browser storage
(`data-slicer-sheets` holds `{ sheets, dashboards }`), exported files and
server snapshots (`SavedConfiguration.dashboards` and `activeDashboardId`,
configuration version 1.1.0; the filter panel since 1.2.0). A file saved while
a dashboard was open opens on it. Older files have no dashboards and load as
before. The filter panel is a flag on a tile rather than its own node type, so
a 1.1.0 build still loads a 1.2.0 file and shows the panel as an empty tile.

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
  always apply, shown or not; their cards stay in the sheet editor.
- **One global filter panel per dashboard.** An empty tile offers "Global
  filters" while the dashboard has no panel; `applyLayoutOp` refuses a second
  one and `sanitizeLayout` empties later ones. The panel shows a card for every
  global filter, the same cards a sheet shows next to its chart, without a hide
  button. A card applies at once (after the card's quiet time) and only its own
  filter, so drafts pending in a sheet's Properties panel stay pending. Panel
  edits are not undoable, like global filter changes in the editor. The panel
  offers no sheets: remove it to put a sheet there.
- **Tiles follow the global filters.** A tile re-queries when an applied global
  filter changes, unless its sheet disables that filter
  (`useSessionFilterRefresh` in `SheetView`). Draft edits and value lists do
  not trigger it.
- **Tiles always query the backend** (`SheetView` sets `forceRemote`), because
  the browser-side caches are not safe with several live sheets.
- **Pan and zoom of the viewport belong to the tile** and are not saved.
- **The tile header** has Undo and Redo (of the tile's own changes), Reset zoom,
  Fullscreen and Open in editor, plus a menu: change sheet, split right, split
  below, remove. Fullscreen covers the view with its header; while it is on,
  the tile cannot be dragged and the menu is hidden, because the drag feedback
  and the menu render on `document.body`, which is not painted then. The view passes its controls to the header through its `header`
  render prop. There is no keyboard undo on a dashboard, and layout changes are
  not undoable.
- **Moving tiles.** The header is also the drag handle (`useTileDrag`, pointer
  events, so touch works too); a press on one of its buttons does not drag,
  and the drag starts after 5 px. Over another tile, the outer 30 % on each
  side drops the tile beside it on that side and the middle swaps the two;
  16 px bands along the dashboard's outer edges make it span the full width or
  height. A layer over the page shows where the tile would land and dims the
  dragged tile. Escape, or a release over no target, changes nothing. Moves
  are applied as the layout op `move`; dropping a tile where it already is
  changes nothing. There is no keyboard way to move a tile.
- **Metadata.** The editor normally loads the table's columns. `DashboardPage`
  runs `useMetadataOperations` itself, with no axis fields and a dispatch that
  drops sheet actions, so a dashboard opened first still gets the columns its
  tiles wait for. While it has the filter panel, it also loads the global
  filters' value lists and ranges (`useFilterMetadata`, with Relevant lists
  kept in step by `useRelevantValueLists`), writing only into the session
  store.

## Known limits

- A tile remounts, and so queries again and loses its undo history and
  viewport, when splitting or removing a neighbour moves it to another level
  of the tree, when it is moved or swapped, when a move puts its split into a
  new one (each split's panel group is keyed by the split's id), and whenever
  the dashboard tab is shown again.
- A card shows the global filter's draft, like a sheet's cards. A draft left
  pending in a sheet's Properties panel therefore shows in the panel although
  the tiles use the applied value.
