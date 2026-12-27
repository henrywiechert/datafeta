# Hooks Module

Custom React hooks for state management, data operations, and UI interactions.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                        VisualizationPage                            │
│  ┌─────────────────────┐      ┌──────────────────────────────────┐ │
│  │ useVisualizationState│      │        useDragDrop               │ │
│  │   (facade hook)     │      │   (drag/drop with undo/redo)     │ │
│  └──────────┬──────────┘      └──────────────────────────────────┘ │
│             │                                                       │
│  ┌──────────┴──────────────────────────────────────┐               │
│  │  Composed Hooks:                                 │               │
│  │  ├─ useFieldOperations   (field CRUD)           │               │
│  │  ├─ useVirtualColumns    (computed columns)     │               │
│  │  ├─ useMetadataOperations (API metadata)        │               │
│  │  └─ useFilterMetadata    (filter values/ranges) │               │
│  └─────────────────────────────────────────────────┘               │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Hook Inventory

### Core State Management

| Hook | Purpose | Used By |
|------|---------|---------|
| `useVisualizationState` | Facade composing field, metadata, and filter hooks | `VisualizationPage` |
| `useSheetStateSync` | Debounced sync of the provider's state into its stored sheet (flushed on unmount and through `services/sheetSyncBus`) | `useVisualizationState`, `SheetView` |
| `useInitialQuery` | One `FORCE_QUERY_REFRESH` per mount for a sheet restored with axis fields, once table, fields and connection are there | `useMetadataOperations`, `SheetView` |
| `useBoundSheet` | The provider's stored sheet and updaters bound to its `sheetId` | `useSheetStateSync`, `ChartArea`, `useChartPipeline`, `useQueryExecution`, `VisualizationPage` |
| `useDragDrop` | Drag-drop operations with undo/redo integration | `VisualizationPage` |
| `useUndoRedo` | Re-export of `UndoRedoContext` hook | Multiple components |

### Field Operations

| Hook | Purpose | Used By |
|------|---------|---------|
| `useFieldOperations` | Field CRUD (add, remove, update, reorder) | `useVisualizationState` |
| `useVirtualColumns` | Virtual column field generation | `useVisualizationState` |
| `useShowAsHistogram` | Puts bins of a field on X and its count on Y | `VisualizationPage` |
| `useFieldsPanelDrag` | Fields panel drop-to-remove handling | `FieldsPanel` |

### Data & Metadata

| Hook | Purpose | Used By |
|------|---------|---------|
| `useMetadataOperations` | Database/table/column API calls | `useVisualizationState`, `DashboardPage` |
| `useFilterMetadata` | Filter values (discrete) and ranges (continuous) | `useVisualizationState`, `DashboardPage` |
| `useSessionFilterRefresh` | Re-query a sheet view when an applied global filter it uses changes | `SheetView` |
| `useConnectionForm` | Connection form state (ClickHouse, CSV, Kaggle) | `DataSourceSelectionPage` |

### UI Helpers

| Hook | Purpose | Used By |
|------|---------|---------|
| `useChartTooltip` | Custom tooltip show/hide/position | `ObservablePlot` |
| `useRenderingCoordinator` | Track multi-plot rendering completion | `ChartArea` |

---

## Key Hooks Explained

### `useVisualizationState`

**Facade hook** that composes multiple specialized hooks into a single API surface.

```typescript
const {
  // Metadata
  databases, tables, selectedDatabase, selectedTable,
  availableFields, isLoadingMetadata, metadataError,
  
  // Virtual columns
  virtualColumns, handleAddVirtualColumn, handleUpdateVirtualColumn,
  
  // Field operations
  handleFieldUpdate, handleDatabaseSelect, handleTableSelect,
  
  // Filter support
  refetchFilterValues,
} = useVisualizationState();
```

**Design note:** Does NOT expose `handleRemoveFromAxis`, `handleReorderFields` - use `useDragDrop` instead for undo/redo support.

---

### `useDragDrop`

Handles all drag-and-drop operations with **undo/redo integration**.

```typescript
const {
  handleAxisDrop,           // Drop onto X/Y axis
  handleRemoveFromAxis,     // Remove field (with undo)
  handleRemoveMultipleFromAxis, // Batch remove
  handleReorderFields,      // Reorder within axis
  handleMoveFieldBetweenAxes,   // X↔Y transfer
  handleFilterDrop,         // Drop onto filter zone
  handleTableColumnsDrop,   // Drop onto table columns
  handleRemoveFromShelf,    // Remove the field of a single-field shelf
  // ... other removal handlers (encoding drops live in useShelfActions)
} = useDragDrop(availableFields);
```

**Key behavior:** Every operation calls `recordUndoPoint()` before modifying state.

---

### `useShelfActions`

Global encoding-shelf assignments (color, size, shape, labels, tooltip, background,
measure group). Single source of truth shared by the Properties drop zones
(`FieldOverridesPanel`, `MeasureGroupsPanel`) and the tablet tap-to-assign menu, so both
input paths produce the same state (undo point, per-field override clearing, color
scheme switching). Callers pass an already-resolved field; callbacks are stable.

`setField(shelf, field)` covers every single-field shelf of the registry
`SINGLE_FIELD_SHELVES` (`types/shelves.ts`), which also feeds `DragSource`,
`FieldAssignShelf`, the tap-to-assign menu, `useAssignToShelf` and
`useDragDrop().handleRemoveFromShelf`. A new single-field shelf is registered there.

Every user edit of the measure group (add, update, remove, rename, clear) goes through
`useMeasureGroupDispatch`, which applies it as one undo step.

---

### `useAssignToShelf`

Tablet tap-to-assign. Maps a shelf choice from the field menu to the same handlers a
desktop drop reaches: `useDragDrop` for axes, filters and table columns; drop-zone field
resolution plus `useShelfActions` for encoding shelves.

---

### `useTabletUi`

Returns `{ isTablet, isPortrait }` from one module-level `matchMedia` store and owns the
`data-ui="tablet"` attribute on the document root. Safe to call from any number of
components. `TABLET_TOUCH_TARGET_PX` is the JS view of the `--df-touch-target` token,
used for layout math (virtual list row height). Tablet CSS reads the token under
`[data-ui="tablet"]`.

---

### `useRecordUndoPoint`

Pushes the current visualisation state onto the undo stack. Call it *before* dispatching a
state change, so undo returns to the pre-change state.

```typescript
const recordUndoPoint = useRecordUndoPoint();

const handleSwapAxis = useCallback(() => {
  recordUndoPoint();
  dispatch({ type: 'SWAP_AXIS_FIELDS' });
}, [recordUndoPoint, dispatch]);
```

It reads `getUndoableSnapshot` (VisualizationContext) and `recordAction` (UndoRedoContext)
itself, so action hooks no longer take them as props. Both halves are stable, which makes
the returned callback stable — it can sit in a dependency array without invalidating
memoized callbacks whenever state changes. That property matters: an unstable snapshot
getter once rebuilt the chart grid on every draft filter edit, redrawing the whole plot.

The raw `getUndoableSnapshot` is still used directly by undo/redo itself, which captures
the current state to push onto the opposite stack rather than recording a new undo point.

---

### `useFieldOperations`

Lower-level field operations **without** undo/redo.

Used internally by `useVisualizationState`. Employs **refs for stable callbacks** to prevent unnecessary re-renders:

```typescript
// Refs keep callbacks stable even when state changes
const xAxisFieldsRef = useRef(xAxisFields);
useEffect(() => { xAxisFieldsRef.current = xAxisFields; }, [xAxisFields]);

// Callbacks read from refs at execution time
const handleRemoveFromAxis = useCallback((fieldId: string) => {
  const currentXFields = xAxisFieldsRef.current; // Fresh value
  // ...
}, [dispatch]); // Stable dependency array
```

---

### `useMetadataOperations`

Handles all metadata API calls and **auto-fetching effects**:

- `fetchDatabases()` - List available databases
- `fetchTables(db)` - List tables in database  
- `fetchColumns()` - Get column schema
- `fetchSuggestedJoins()` - Find joinable tables
- `fetchMergedColumns()` - Get merged schema for JOINs/UNIONs

**Auto-fetch effects:**
1. Connection change → fetch databases (ClickHouse) or tables (CSV/Kaggle)
2. Database selected → fetch tables
3. Table selected → fetch columns
4. Joined tables change → fetch merged columns

It also runs `useInitialQuery`, the first query of a sheet restored from its
snapshot. `SheetView` runs the same hook without the metadata fetching.

`DashboardPage` runs this hook too, with no axis fields and a dispatch that
drops the sheet actions, so a dashboard opened first (from a loaded file or a
shared link) still loads the table's columns that its tiles wait for.

While a dashboard has its global filter panel, `DashboardPage` also runs
`useFilterMetadata` and `useRelevantValueLists` for the global filters. Their
dispatch is `dispatchToSessionStore` (from `useFilterStoreDispatch.ts`) alone:
the per-field writes land in the session store and every sheet action is
dropped.

---

### `useFilterMetadata`

Manages filter metadata (distinct values, ranges) per filter field.

**Smart fetching:**
- Discrete fields with ≤`DISCRETE_FULL_LIST_MAX` (20000) values → fetch all
- Discrete fields with more → fetch 100 random samples + show warning
- Continuous/datetime fields → fetch min/max range

**Supports:**
- Regex filtering for large discrete fields
- Virtual columns (expression-based)
- Virtual tables (JOINs/UNIONs)
- Per-field abort controllers for cancellation

---

### `useRenderingCoordinator`

Coordinates multi-plot rendering for faceted charts:

```typescript
const coordinator = useRenderingCoordinator();

// Before rendering
coordinator.startRenderingBatch(plotIds, onAllRendered, timeout);

// Each plot calls when done
coordinator.markPlotRendered(plotId);

// When all plots complete, onAllRendered fires
```

Used to keep loading modal visible until all facet cells finish rendering.

---

### `useConnectionForm`

Manages connection form state via `useReducer`:

```typescript
const {
  connectionType,           // 'clickhouse' | 'csv' | 'kaggle'
  csvState,                 // CSV-specific form state
  clickHouseState,          // ClickHouse-specific form state
  kaggleState,              // Kaggle-specific form state
  updateCsvState,           // Partial updates
  validateForm,             // Returns { isValid, errorMessage }
  buildConnectionDetails,   // Build ConnectionDetails object
  searchKaggleDatasets,     // Kaggle API integration
  // ...
} = useConnectionForm();
```

---

## Performance Patterns

### Refs for Stable Callbacks

Both `useFieldOperations` and `useDragDrop` use refs to avoid callback recreation:

```typescript
// ❌ Bad: Callback recreated every time xAxisFields changes
const handleRemove = useCallback((id) => {
  dispatch({ payload: xAxisFields.filter(f => f.id !== id) });
}, [xAxisFields, dispatch]);

// ✅ Good: Callback stable, reads fresh value from ref
const xAxisFieldsRef = useRef(xAxisFields);
useEffect(() => { xAxisFieldsRef.current = xAxisFields; }, [xAxisFields]);

const handleRemove = useCallback((id) => {
  dispatch({ payload: xAxisFieldsRef.current.filter(f => f.id !== id) });
}, [dispatch]);
```

### Abort Controllers

`useFilterMetadata` uses per-field abort controllers:

```typescript
const abortControllers = useRef<Map<string, AbortController>>(new Map());

// Cancel previous fetch for this field
abortControllers.current.get(fieldId)?.abort();

// Start new fetch with fresh controller
const controller = new AbortController();
abortControllers.current.set(fieldId, controller);
await apiService.getDistinctValues(..., controller.signal);
```

---

## External Connections

| Hook | Contexts Used | APIs Called |
|------|---------------|-------------|
| `useVisualizationState` | Connection, Visualization, Sheet, DataSource | - |
| `useDragDrop` | Visualization, DataSource | - |
| `useMetadataOperations` | - | `listDatabases`, `listTables`, `listColumns`, `getMergedColumns` |
| `useFilterMetadata` | - | `getDistinctValues`, `getFieldRange`, `getDateTimeRange` |
| `useConnectionForm` | - | `searchKaggleDatasets`, `listKaggleFiles` |

---

## Importing Hooks

All hooks are exported from `index.ts` for convenient imports:

```typescript
// Individual import
import { useVisualizationState } from './hooks/useVisualizationState';

// Barrel import (preferred)
import { useVisualizationState, useDragDrop, useMetadata } from './hooks';
```
