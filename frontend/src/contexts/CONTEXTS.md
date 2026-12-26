# Frontend Contexts Architecture

This document provides a high-level overview of the React contexts used in Data Slicer, their responsibilities, and how they interact.

## Context Hierarchy

```
index.tsx
│
├── AppConfigProvider                   ← App-wide configuration
│   │
│   └── DataSourceProvider              ← Session-scoped metadata and table selection
│       │
│       └── ConnectionProvider          ← Database connection state
│           │                             (depends on DataSourceContext;
│           │                              signals query-state reset via resetBus)
│           │
│           └── App.tsx
│               │
│               └── SheetProvider       ← Multi-sheet workspace management
│                   │
│                   ├── VisualizationPage.tsx          (while a sheet is shown)
│                   │   │
│                   │   └── VisualizationProvider key={activeSheet.id} sheetId={activeSheet.id}
│                   │       │             ← Per-sheet chart configuration
│                   │       │                (remounts on sheet switch)
│                   │       └── UndoRedoProvider
│                   │
│                   └── DashboardPage.tsx              (while a dashboard is shown)
│                       │
│                       └── one SheetView per tile     ← see "Sheet views" below
```

`VisualizationProvider` now exists at a single level: the keyed provider inside
`VisualizationPage.tsx`, which is the per-sheet state boundary for axes, filters,
encodings, query results, and rendering state. The former root provider was
removed once connection-reset was decoupled: `ConnectionProvider` no longer
dispatches into visualization state directly — it emits `'connection:reset'` on
`services/resetBus.ts`, which the active per-sheet provider subscribes to.

## Context Overview

| Context | Scope | Persistence | Purpose |
|---------|-------|-------------|---------|
| `SheetContext` | App-wide | localStorage | Workspace tabs: sheets and dashboards |
| `ConnectionContext` | App-wide | None | Database connection lifecycle |
| `DataSourceContext` | App-wide | None | DB/table selection, available fields |
| `VisualizationContext` | Per-sheet | Via SheetContext | Chart axes, filters, encodings, query/render state |
| `UndoRedoContext` | Per-sheet | Memory only | Action history for undo/redo |
| `FilterControlsContext` | Per-sheet; per dashboard filter panel | None (view over the filter stores) | Filter state and operations for filter controls rendered outside the Properties panel |

---

## Detailed Descriptions

### 1. SheetContext
**File:** `SheetContext.tsx`

Manages multiple visualization "sheets" (like Excel worksheets):
- Create, rename, duplicate, delete sheets
- Switch active sheet
- Persist sheets to localStorage
- Each sheet stores its own `VisualizationStateSnapshot`

**Key pattern:** When switching sheets, `VisualizationProvider` remounts with `key={activeSheet.id}`, restoring that sheet's state.

```typescript
interface Sheet {
  id: string;
  name: string;
  visualizationState: VisualizationStateSnapshot;  // Axes, filters, colors, etc.
  createdAt: number;
  lastModified: number;
}
```

**Dashboards** live next to the sheets in the same state and storage entry:
`dashboards`, `activeDashboardId` and `nextDashboardNumber`. While
`activeDashboardId` is set, `App.tsx` shows `DashboardPage` instead of the
active sheet's editor; selecting or adding a sheet clears it. A dashboard's
layout is a split tree of tiles (`types/dashboard.ts`). It changes only through
`updateDashboardLayout(id, op)`, which the reducer applies to the latest tree
(`applyLayoutOp` in `utils/dashboardLayout.ts`), so several changes made before
a re-render all land. Removing a sheet empties its tiles; loading sheets or
dashboards sanitizes the layouts against the loaded sheets. See
`components/Dashboard/Dashboard.md`.

---

### 2. ConnectionContext
**File:** `ConnectionContext.tsx`

Manages backend connection lifecycle:
- Connect to ClickHouse, CSV, or Kaggle data sources
- Track connection status, loading, errors
- Store connection details (host, port, type)
- On connect/disconnect: resets shared metadata and clears query state

**Current dependency:** Uses `useDataSource().resetMetadata()` to clear shared
metadata on connection changes, and emits `'connection:reset'` on
`services/resetBus.ts` to clear query state in the active per-sheet
`VisualizationProvider`. No outer/legacy `VisualizationProvider` is needed
above `ConnectionProvider`.

---

### 3. DataSourceContext
**Directory:** `DataSourceContext/`

Manages data source selection (shared across all sheets):
- Selected database and table
- Available databases, tables, fields
- Multi-table support: JOIN mode and UNION mode
- Virtual table definitions
- Tables cache for cross-database operations
- Session-scoped filters; Hive partition loading; field aliases

**Structure:**
```
DataSourceContext/
├── index.ts                  # Re-exports
├── types.ts                  # DataSourceState, DataSourceAction union
├── reducer.ts                # Single reducer with slice sections
├── DataSourceProvider.tsx    # Provider; useReducer + useCallback setters
├── useDataSource.ts          # Facade hook (preserves legacy API)
└── hooks.ts                  # Focused slice hooks (prefer in new code):
                              #   useDataSourceMetadata
                              #   useDataSourceMultiTable
                              #   useDataSourceSessionFilters
                              #   useDataSourceHivePartitions
```

**Note:** The measure group is per-sheet state in VisualizationContext
(`state.measureGroup`); synthetic MeasureNames/MeasureValues fields are generated
whenever the schema has any measure, independent of group membership.

**Key insight:** Data source is shared because all sheets query the same connected database. Only the visualization configuration varies per sheet. The reducer-backed setters are referentially stable, so the memoized context value only changes when state changes.

---

### 4. VisualizationContext
**Directory:** `VisualizationContext/`

The largest and most complex context. Manages per-sheet chart configuration:
- **Axes:** X/Y axis fields
- **Filters:** Filter fields and configurations
- **Encodings:** Color, size, label, tooltip fields
- **Loading:** Query/rendering/metadata operation states
- **Virtual columns:** Computed column definitions
- **Field overrides:** Per-field chart type and styling

**Structure:**
```
VisualizationContext/
├── index.ts                 # Re-exports
├── types.ts                 # State and action types
├── initialState.ts          # Default state factory
├── useVisualizationContext.ts  # Main hook
├── VisualizationProvider.tsx   # Provider with reducer
└── reducers/
    ├── axisReducer.ts       # X/Y axis field actions
    ├── filterReducer.ts     # Filter configuration
    ├── encodingReducer.ts   # Color, size, label, tooltip
    ├── loadingReducer.ts    # Operation progress tracking
    ├── overridesReducer.ts  # Per-field overrides
    ├── virtualColumnReducer.ts  # Computed columns
    └── undoRedoReducer.ts   # State reset from undo
```

**Key pattern:** Uses `useReducer` with combined reducers for organized state management.

**Bound sheet:** The provider takes a `sheetId` prop and exposes it in the
context value. Code inside a live sheet reaches its stored `Sheet` through
`useBoundSheet()` (`hooks/useBoundSheet.ts`), which returns that sheet and
`updateState` / `updatePanelLayout` bound to the id. It never goes through
`activeSheet`, so two live providers would each write their own sheet. A
provider without `sheetId` is detached: `sheet` is undefined and the updaters
write nothing. Only tests render it that way. `activeSheet` stays for code
where "active" means the selected tab (tab bar, sheet menu, export, choosing
which sheet to mount, undo/redo).

**Sheet views:** Besides the editor's keyed provider, a sheet can be shown
outside the editor by `SheetView`
(`components/Visualization/SheetView/SheetView.tsx`). Each view mounts its own
tree, so several can be live at once:

```
SheetView sheetId
└── UndoRedoProvider sheetId        ← the view's own undo stack
    └── VisualizationProvider key={sheetId} sheetId={sheetId}
        └── useSheetStateSync + useInitialQuery + useChartPipeline({ forceRemote: true })
```

While a sheet is live (in the editor or in a view), its provider's reducer is
the authoritative copy of the sheet. `useSheetStateSync` writes it into the
stored snapshot, overwriting the snapshot's copy, so anything outside that
changes the sheet has to dispatch into the live provider as well (as
`useGlobalFilters` does for the editor). A sheet must not be live in two
providers at the same time.

A view takes an optional `header` render prop, rendered inside its providers.
It receives the view's controls (undo and redo on the view's own stack, and
reset zoom), which is how a dashboard tile's header reaches them. The view's
undo history ends when the view unmounts.

A view re-queries when an applied global filter that its sheet does not
disable changes (`useSessionFilterRefresh`), for example from a dashboard's
filter panel. The editor does not need this: it moves `queryVersion` itself
when it applies a filter.

---

### 5. UndoRedoContext
**File:** `UndoRedoContext.tsx`

Provides undo/redo functionality for visualization state:
- Maintains undo stack (max 50 entries)
- Maintains redo stack (cleared on new actions)
- Uses `isPerformingUndoRedo` flag to prevent recursive recording
- Deep-clones state to avoid reference issues

**Integration:** `useUndoRedo` hook used in `VisualizationPage` to record state changes.

---

### 6. FilterControlsContext
**File:** `FilterControlsContext.tsx`

Carries what a filter control needs when it is rendered outside the Properties
panel: the merged sheet + session filter state (`EffectiveFilterState`) and the
operations to edit, apply and hide one filter. It holds no state of its own.
`VisualizationPage` builds the value from `useFilterController` and
`useVisualizationState`.

The consumer is `ShownFilters`, the filter cards a sheet shows next to its chart
(see `components/Visualization/Filters/Filters.md`). They read the context
instead of taking props through `ChartPanel` and `ChartArea`, so a draft edit
re-renders the cards and not the chart area.

A dashboard's global filter panel (`DashboardFilterPanel`) is a second
provider: it builds the value from the session store alone, shows every global
filter and leaves out `toggleFilterShown`, so its cards have no hide button.

`useFilterControls()` returns `null` when no provider is mounted.

---

## Multi-Field Selection (Zustand Store)

Field selection for drag operations is managed by a Zustand store (`stores/selectionStore.ts`), not a React context:
- Track selected fields with their source (axis, filter, available)
- Support Shift+click range selection
- Support Ctrl/Cmd+click toggle selection
- Escape key clears selection
- Granular subscriptions for performance

---

## Interaction Patterns

### Connection → Visualization
When connection changes, `ConnectionContext` resets shared data source metadata
and dispatches to `VisualizationContext` to clear query results:
```
connect() / disconnect()
    ↓
resetMetadata()
dispatch({ type: 'RESET_QUERY_STATE' })
```

### Sheet ↔ Visualization
Sheet switching triggers `VisualizationProvider` remount:
```
SheetContext.setActiveSheet(newId)
    ↓
VisualizationPage re-renders with key={activeSheet.id}
    ↓
VisualizationProvider remounts, initializes from activeSheet.visualizationState
```

### Visualization → Sheet (Sync)
State changes sync back to sheet storage via the `useSheetStateSync` hook:
```
VisualizationContext state changes
    ↓
useSheetStateSync detects change, waits for 300 ms without another
    ↓
useBoundSheet().updateState({ ...snapshot })
    → SheetContext.updateSheetState(sheetId, snapshot)
    ↓
Persisted to localStorage
```
The sync is debounced and flushed on unmount. The flush writes to the
provider's own `sheetId`, so on a sheet switch it lands in the sheet being left
regardless of render order.

Until the sync runs, `state.sheets` is behind the live sheet by a whole burst
of edits. Code that reads or copies a stored sheet right after an edit calls
`sheetSyncBus.flush()` (`services/sheetSyncBus.ts`) first. The `SheetContext`
actions that duplicate a sheet or can remount a live one do this themselves,
and so does `captureConfiguration` in `App.tsx` for every save. A new action
of that kind needs the same call.

### UndoRedo ↔ Visualization
```
User action (e.g., add field)
    ↓
recordUndoPoint()  ← Save before change
    ↓
VisualizationContext dispatch
    ↓
User presses Ctrl+Z
    ↓
undo() → returns previous state
    ↓
VisualizationContext dispatch({ type: 'RESTORE_STATE', payload: previousState })
    ↓
completeUndo(currentState) ← Move to redo stack
```

`useRecordUndoPoint` is the single bridge between the two contexts: it reads
`getUndoableSnapshot` from VisualizationContext and `recordAction` from UndoRedoContext, so
action hooks depend on one stable callback instead of threading both through props. Only
undo/redo touch `getUndoableSnapshot` directly, to capture `currentState` for the opposite
stack.

---

## Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│                           App Level                                  │
│  ┌─────────────┐    ┌──────────────┐    ┌─────────────────────────┐ │
│  │SheetContext │    │ConnectionCtx │    │   selectionStore        │ │
│  │(worksheets) │    │(db connect)  │    │   (Zustand)             │ │
│  └──────┬──────┘    └──────┬───────┘    └─────────────────────────┘ │
│         │                  │                                         │
│         │    Resets metadata and query state on connect/disconnect   │
│         │                  │                                         │
│         ▼                  ▼                                         │
│  ┌─────────────────────────────────────────┐                        │
│  │          DataSourceContext               │  Shared across sheets │
│  │  (databases, tables, fields, JOIN/UNION) │                        │
│  └─────────────────────────────────────────┘                        │
└─────────────────────────────────────────────────────────────────────┘
                              │
                              │ Remounts on sheet switch
                              ▼
┌─────────────────────────────────────────────────────────────────────┐
│                         Per-Sheet Level                              │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │                  VisualizationContext                          │  │
│  │  (axes, filters, encodings, loading, virtual columns)         │  │
│  └───────────────────────────────────────────────────────────────┘  │
│         │                                                             │
│         ▼                                                             │
│  ┌─────────────┐                                                      │
│  │UndoRedoCtx  │                                                      │
│  │(history)    │                                                      │
│  └─────────────┘                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Key Design Decisions

1. **Shared Data Source:** `DataSourceContext` is app-level because all sheets query the same database. Changing the table affects all sheets.

2. **Per-Sheet Visualization:** Each sheet has independent axes, filters, colors. Implemented via `key={sheetId}` remounting.

3. **Zustand for Selection:** High-frequency updates (field selection during drag) moved to Zustand for granular subscriptions and better performance.

4. **Reducer Pattern:** `VisualizationContext` uses `useReducer` with split reducers for maintainability.

5. **Undo Without Context Coupling:** `UndoRedoContext` stores full state snapshots, independent of action types.
