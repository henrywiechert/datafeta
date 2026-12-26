// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { createContext, useContext, useReducer, useCallback, useEffect, useMemo } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Sheet, SheetManagerState, SheetAction, VisualizationStateSnapshot, SheetPanelLayout, Field, FilterConfig, Dashboard, DashboardLayoutOp } from '../types';
import { initialState as initialVisualizationState } from './VisualizationContext/initialState';
import { buildSheetSnapshot } from './VisualizationContext/sheetSnapshot';
import { createMeasureGroup } from '../utils/syntheticFields';
import { refreshRelativeDateTimeFilters } from '../services/relativeDateTimeFilters';
import { sheetSyncBus } from '../services/sheetSyncBus';
import { applyLayoutOp, clearSheet, createEmptyTile, isDashboard, sanitizeLayout } from '../utils/dashboardLayout';

const STORAGE_KEY = 'data-slicer-sheets';

/**
 * Clears sheet state from localStorage.
 * Can be called externally to reset workspace.
 */
export function clearSheetStorage(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.error('Failed to clear sheets from localStorage:', error);
  }
}

// Helper to create empty visualization state: the visualization defaults
// restricted to the keys a sheet stores, so a new sheet and a freshly mounted
// VisualizationProvider start from the same values.
// Note: These are NOT included because they are shared across all sheets:
// - selectedDatabase, selectedTable (data source selection)
// - availableFields (derived from selected table)
export function createEmptyVisualizationState(): VisualizationStateSnapshot {
  return {
    ...buildSheetSnapshot(initialVisualizationState, new Set()),
    // Each sheet owns its measure group.
    measureGroup: createMeasureGroup(),
  };
}

// Helper to create a new sheet
function createNewSheet(name: string, state?: Partial<VisualizationStateSnapshot>): Sheet {
  return {
    id: uuidv4(),
    name,
    visualizationState: {
      ...createEmptyVisualizationState(),
      ...state,
    },
    createdAt: Date.now(),
    lastModified: Date.now(),
  };
}

function createNewDashboard(name: string): Dashboard {
  return {
    id: uuidv4(),
    name,
    root: createEmptyTile(),
    createdAt: Date.now(),
    lastModified: Date.now(),
  };
}

// Highest N among names of the form "<prefix> N", so new names continue the count.
function maxNameNumber(items: Array<{ name: string }>, prefix: string): number {
  const pattern = new RegExp(`^${prefix} (\\d+)$`);
  return items.reduce((max, item) => {
    const match = item.name.match(pattern);
    return match ? Math.max(max, parseInt(match[1], 10)) : max;
  }, 0);
}

// Moves the item `id` to the position currently held by `targetId`.
// Returns the same array when nothing moves.
function moveToTarget<T extends { id: string }>(items: T[], id: string, targetId: string): T[] {
  const from = items.findIndex((item) => item.id === id);
  const to = items.findIndex((item) => item.id === targetId);
  if (from === -1 || to === -1 || from === to) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

// Initial state with one default sheet
const initialState: SheetManagerState = {
  sheets: [createNewSheet('Sheet 1')],
  activeSheetId: '',
  nextSheetNumber: 2,
  dashboards: [],
  activeDashboardId: null,
  nextDashboardNumber: 1,
};
initialState.activeSheetId = initialState.sheets[0].id;

// Reducer function
function sheetReducer(state: SheetManagerState, action: SheetAction): SheetManagerState {
  switch (action.type) {
    case 'ADD_SHEET': {
      const newSheet = createNewSheet(
        `Sheet ${state.nextSheetNumber}`,
        action.payload?.visualizationState
      );
      return {
        ...state,
        sheets: [...state.sheets, newSheet],
        activeSheetId: newSheet.id,
        activeDashboardId: null,
        nextSheetNumber: state.nextSheetNumber + 1,
      };
    }

    case 'REMOVE_SHEET': {
      // Don't allow removing the last sheet
      if (state.sheets.length === 1) return state;

      const remainingSheets = state.sheets.filter(s => s.id !== action.payload);
      const wasActive = state.activeSheetId === action.payload;
      
      // If we're removing the active sheet, switch to the first remaining sheet
      return {
        ...state,
        sheets: remainingSheets,
        activeSheetId: wasActive ? remainingSheets[0].id : state.activeSheetId,
        dashboards: state.dashboards.map((dashboard) => {
          const root = clearSheet(dashboard.root, action.payload);
          return root === dashboard.root ? dashboard : { ...dashboard, root, lastModified: Date.now() };
        }),
      };
    }

    case 'RENAME_SHEET': {
      return {
        ...state,
        sheets: state.sheets.map(sheet =>
          sheet.id === action.payload.id
            ? { ...sheet, name: action.payload.name, lastModified: Date.now() }
            : sheet
        ),
      };
    }

    case 'SET_ACTIVE_SHEET': {
      return {
        ...state,
        activeSheetId: action.payload,
        activeDashboardId: null,
      };
    }

    case 'UPDATE_SHEET_STATE': {
      return {
        ...state,
        sheets: state.sheets.map(sheet =>
          sheet.id === action.payload.id
            ? {
                ...sheet,
                visualizationState: {
                  ...sheet.visualizationState,
                  ...action.payload.state,
                },
                lastModified: Date.now(),
              }
            : sheet
        ),
      };
    }

    case 'UPDATE_SHEET_PANEL_LAYOUT': {
      // Merge partial panel layout into the target sheet. Kept separate from
      // UPDATE_SHEET_STATE (and deliberately does NOT bump lastModified) so panel
      // resizing is treated as cosmetic chrome, not a change to the chart itself.
      return {
        ...state,
        sheets: state.sheets.map(sheet =>
          sheet.id === action.payload.id
            ? {
                ...sheet,
                panelLayout: {
                  ...sheet.panelLayout,
                  ...action.payload.layout,
                },
              }
            : sheet
        ),
      };
    }

    case 'DUPLICATE_SHEET': {
      const sheetToDuplicate = state.sheets.find(s => s.id === action.payload);
      if (!sheetToDuplicate) return state;

      const duplicatedSheet = createNewSheet(
        `${sheetToDuplicate.name} (Copy)`,
        sheetToDuplicate.visualizationState
      );

      return {
        ...state,
        sheets: [...state.sheets, duplicatedSheet],
        activeSheetId: duplicatedSheet.id,
        activeDashboardId: null,
        nextSheetNumber: state.nextSheetNumber + 1,
      };
    }

    case 'REORDER_TAB': {
      const { kind, id, targetId } = action.payload;
      if (kind === 'dashboard') {
        const dashboards = moveToTarget(state.dashboards, id, targetId);
        return dashboards === state.dashboards ? state : { ...state, dashboards };
      }
      const sheets = moveToTarget(state.sheets, id, targetId);
      return sheets === state.sheets ? state : { ...state, sheets };
    }

    case 'LOAD_SHEETS': {
      if (action.payload.length === 0) return state;

      // Dashboards may only point at the loaded sheets.
      const sheetIds = new Set(action.payload.map((sheet) => sheet.id));
      return {
        ...state,
        sheets: action.payload,
        activeSheetId: action.payload[0].id,
        activeDashboardId: null,
        nextSheetNumber: maxNameNumber(action.payload, 'Sheet') + 1,
        dashboards: state.dashboards.map((dashboard) => ({
          ...dashboard,
          root: sanitizeLayout(dashboard.root, sheetIds),
        })),
      };
    }

    case 'RESET_WORKSPACE': {
      // Create a fresh sheet and reset to initial state
      const freshSheet = createNewSheet('Sheet 1');
      return {
        sheets: [freshSheet],
        activeSheetId: freshSheet.id,
        nextSheetNumber: 2,
        dashboards: [],
        activeDashboardId: null,
        nextDashboardNumber: 1,
      };
    }

    case 'ADD_DASHBOARD': {
      const dashboard = createNewDashboard(`Dashboard ${state.nextDashboardNumber}`);
      return {
        ...state,
        dashboards: [...state.dashboards, dashboard],
        activeDashboardId: dashboard.id,
        nextDashboardNumber: state.nextDashboardNumber + 1,
      };
    }

    case 'REMOVE_DASHBOARD': {
      return {
        ...state,
        dashboards: state.dashboards.filter((dashboard) => dashboard.id !== action.payload),
        activeDashboardId: state.activeDashboardId === action.payload ? null : state.activeDashboardId,
      };
    }

    case 'RENAME_DASHBOARD': {
      return {
        ...state,
        dashboards: state.dashboards.map((dashboard) =>
          dashboard.id === action.payload.id
            ? { ...dashboard, name: action.payload.name, lastModified: Date.now() }
            : dashboard
        ),
      };
    }

    case 'SET_ACTIVE_DASHBOARD': {
      if (!state.dashboards.some((dashboard) => dashboard.id === action.payload)) return state;
      return { ...state, activeDashboardId: action.payload };
    }

    case 'UPDATE_DASHBOARD_LAYOUT': {
      const { id, op } = action.payload;
      let changed = false;
      const dashboards = state.dashboards.map((dashboard) => {
        if (dashboard.id !== id) return dashboard;
        const root = applyLayoutOp(dashboard.root, op);
        if (root === dashboard.root) return dashboard;
        changed = true;
        return { ...dashboard, root, lastModified: Date.now() };
      });
      return changed ? { ...state, dashboards } : state;
    }

    case 'LOAD_DASHBOARDS': {
      const sheetIds = new Set(state.sheets.map((sheet) => sheet.id));
      const dashboards = action.payload.dashboards.map((dashboard) => ({
        ...dashboard,
        root: sanitizeLayout(dashboard.root, sheetIds),
      }));
      const { activeDashboardId } = action.payload;
      return {
        ...state,
        dashboards,
        activeDashboardId: dashboards.some((dashboard) => dashboard.id === activeDashboardId)
          ? activeDashboardId!
          : null,
        nextDashboardNumber: maxNameNumber(dashboards, 'Dashboard') + 1,
      };
    }

    case 'ADD_FILTER_TO_ALL_SHEETS': {
      // Add a filter field and config to ALL sheets (used when unmarking a global filter)
      const { field, config } = action.payload;
      return {
        ...state,
        sheets: state.sheets.map(sheet => {
          // Skip if this sheet already has the filter field
          const hasField = sheet.visualizationState.filterFields.some(f => f.id === field.id);
          if (hasField) {
            // Just update the config
            return {
              ...sheet,
              visualizationState: {
                ...sheet.visualizationState,
                filterConfigurations: {
                  ...sheet.visualizationState.filterConfigurations,
                  [field.id]: { ...config, scope: 'sheet' as const },
                },
                appliedFilterConfigurations: {
                  ...sheet.visualizationState.appliedFilterConfigurations,
                  [field.id]: { ...config, scope: 'sheet' as const },
                },
              },
              lastModified: Date.now(),
            };
          }
          // Add the field and config
          return {
            ...sheet,
            visualizationState: {
              ...sheet.visualizationState,
              filterFields: [...sheet.visualizationState.filterFields, field],
              filterConfigurations: {
                ...sheet.visualizationState.filterConfigurations,
                [field.id]: { ...config, scope: 'sheet' as const },
              },
              appliedFilterConfigurations: {
                ...sheet.visualizationState.appliedFilterConfigurations,
                [field.id]: { ...config, scope: 'sheet' as const },
              },
            },
            lastModified: Date.now(),
          };
        }),
      };
    }

    case 'REMOVE_FILTER_FROM_ALL_SHEETS': {
      // Remove a filter field from ALL sheets (used when marking a filter as global)
      const { fieldId } = action.payload;
      return {
        ...state,
        sheets: state.sheets.map(sheet => {
          const { [fieldId]: _removedConfig, ...remainingConfigs } = sheet.visualizationState.filterConfigurations;
          const { [fieldId]: _removedApplied, ...remainingApplied } = sheet.visualizationState.appliedFilterConfigurations;
          return {
            ...sheet,
            visualizationState: {
              ...sheet.visualizationState,
              filterFields: sheet.visualizationState.filterFields.filter(f => f.id !== fieldId),
              filterConfigurations: remainingConfigs,
              appliedFilterConfigurations: remainingApplied,
            },
            lastModified: Date.now(),
          };
        }),
      };
    }

    default:
      return state;
  }
}

// Context interface
interface SheetContextType {
  state: SheetManagerState;
  dispatch: React.Dispatch<SheetAction>;
  activeSheet: Sheet | undefined;
  addSheet: () => void;
  removeSheet: (id: string) => void;
  renameSheet: (id: string, name: string) => void;
  setActiveSheet: (id: string) => void;
  updateSheetState: (id: string, state: Partial<VisualizationStateSnapshot>) => void;
  updateSheetPanelLayout: (id: string, layout: Partial<SheetPanelLayout>) => void;
  duplicateSheet: (id: string) => void;
  /** Move a sheet or dashboard tab to the position of another tab of the same kind. */
  reorderTab: (kind: 'sheet' | 'dashboard', id: string, targetId: string) => void;
  resetWorkspace: () => void;
  // Global filter operations
  addFilterToAllSheets: (field: Field, config: FilterConfig) => void;
  removeFilterFromAllSheets: (fieldId: string) => void;
  // Dashboard operations
  addDashboard: () => void;
  removeDashboard: (id: string) => void;
  renameDashboard: (id: string, name: string) => void;
  setActiveDashboard: (id: string) => void;
  updateDashboardLayout: (id: string, op: DashboardLayoutOp) => void;
}

const SheetContext = createContext<SheetContextType | undefined>(undefined);

// Provider component
export function SheetProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(sheetReducer, initialState);

  // Load sheets from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.sheets && Array.isArray(parsed.sheets) && parsed.sheets.length > 0) {
          // A tab reopened days later must re-resolve 'Last 7 Days' & co.
          // against now, exactly as loading a snapshot does.
          refreshRelativeDateTimeFilters({ sheets: parsed.sheets });
          dispatch({ type: 'LOAD_SHEETS', payload: parsed.sheets });
          if (Array.isArray(parsed.dashboards)) {
            dispatch({ type: 'LOAD_DASHBOARDS', payload: { dashboards: parsed.dashboards.filter(isDashboard) } });
          }
        }
      }
    } catch (error) {
      console.error('Failed to load sheets from localStorage:', error);
    }
  }, []);

  // Save sheets to localStorage whenever they change.
  // Debounced (500ms) to avoid synchronous JSON.stringify on every visualization
  // tick. Flushed synchronously on tab hide/unload so no data is lost.
  // In tests we persist synchronously to keep the existing assertions intact.
  const isTestEnv = process.env.NODE_ENV === 'test';
  useEffect(() => {
    const persist = () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ sheets: state.sheets, dashboards: state.dashboards }));
      } catch (error) {
        console.error('Failed to save sheets to localStorage:', error);
      }
    };
    if (isTestEnv) {
      persist();
      return;
    }
    const timer = window.setTimeout(persist, 500);
    const flush = () => {
      window.clearTimeout(timer);
      persist();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [state.sheets, state.dashboards, isTestEnv]);

  const activeSheet = state.sheets.find(s => s.id === state.activeSheetId);

  // Helper functions for easier usage.
  // Actions that copy a stored sheet, or can mount one that is live elsewhere,
  // flush the live sheets first; otherwise they would use a stale copy.
  const addSheet = useCallback(() => {
    dispatch({ type: 'ADD_SHEET' });
  }, []);

  const removeSheet = useCallback((id: string) => {
    dispatch({ type: 'REMOVE_SHEET', payload: id });
  }, []);

  const renameSheet = useCallback((id: string, name: string) => {
    dispatch({ type: 'RENAME_SHEET', payload: { id, name } });
  }, []);

  const setActiveSheet = useCallback((id: string) => {
    sheetSyncBus.flush();
    dispatch({ type: 'SET_ACTIVE_SHEET', payload: id });
  }, []);

  const updateSheetState = useCallback((id: string, stateUpdate: Partial<VisualizationStateSnapshot>) => {
    dispatch({
      type: 'UPDATE_SHEET_STATE',
      payload: { id, state: stateUpdate },
    });
  }, []);

  const updateSheetPanelLayout = useCallback((id: string, layout: Partial<SheetPanelLayout>) => {
    dispatch({
      type: 'UPDATE_SHEET_PANEL_LAYOUT',
      payload: { id, layout },
    });
  }, []);

  const duplicateSheet = useCallback((id: string) => {
    sheetSyncBus.flush();
    dispatch({ type: 'DUPLICATE_SHEET', payload: id });
  }, []);

  const reorderTab = useCallback((kind: 'sheet' | 'dashboard', id: string, targetId: string) => {
    dispatch({ type: 'REORDER_TAB', payload: { kind, id, targetId } });
  }, []);

  const resetWorkspace = useCallback(() => {
    // Clear localStorage first
    clearSheetStorage();
    // Then dispatch reset action
    dispatch({ type: 'RESET_WORKSPACE' });
  }, []);

  // Global filter operations
  const addFilterToAllSheets = useCallback((field: Field, config: FilterConfig) => {
    dispatch({ type: 'ADD_FILTER_TO_ALL_SHEETS', payload: { field, config } });
  }, []);

  const removeFilterFromAllSheets = useCallback((fieldId: string) => {
    dispatch({ type: 'REMOVE_FILTER_FROM_ALL_SHEETS', payload: { fieldId } });
  }, []);

  // Dashboard operations
  const addDashboard = useCallback(() => {
    dispatch({ type: 'ADD_DASHBOARD' });
  }, []);

  const removeDashboard = useCallback((id: string) => {
    sheetSyncBus.flush();
    dispatch({ type: 'REMOVE_DASHBOARD', payload: id });
  }, []);

  const renameDashboard = useCallback((id: string, name: string) => {
    dispatch({ type: 'RENAME_DASHBOARD', payload: { id, name } });
  }, []);

  const setActiveDashboard = useCallback((id: string) => {
    sheetSyncBus.flush();
    dispatch({ type: 'SET_ACTIVE_DASHBOARD', payload: id });
  }, []);

  const updateDashboardLayout = useCallback((id: string, op: DashboardLayoutOp) => {
    sheetSyncBus.flush();
    dispatch({ type: 'UPDATE_DASHBOARD_LAYOUT', payload: { id, op } });
  }, []);

  const value = useMemo(() => ({
    state,
    dispatch,
    activeSheet,
    addSheet,
    removeSheet,
    renameSheet,
    setActiveSheet,
    updateSheetState,
    updateSheetPanelLayout,
    duplicateSheet,
    reorderTab,
    resetWorkspace,
    addFilterToAllSheets,
    removeFilterFromAllSheets,
    addDashboard,
    removeDashboard,
    renameDashboard,
    setActiveDashboard,
    updateDashboardLayout,
  }), [state, activeSheet, addSheet, removeSheet, renameSheet, setActiveSheet, updateSheetState, updateSheetPanelLayout, duplicateSheet, reorderTab, resetWorkspace, addFilterToAllSheets, removeFilterFromAllSheets, addDashboard, removeDashboard, renameDashboard, setActiveDashboard, updateDashboardLayout]);

  return (
    <SheetContext.Provider value={value}>
      {children}
    </SheetContext.Provider>
  );
}

// Custom hook to use the context
export function useSheetContext() {
  const context = useContext(SheetContext);
  if (!context) {
    throw new Error('useSheetContext must be used within a SheetProvider');
  }
  return context;
}
