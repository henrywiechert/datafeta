// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { createContext, useReducer, ReactNode, useRef, useCallback, useMemo, useState } from 'react';
import { Field, FilterConfig, VisualizationStateSnapshot } from '../../types';
import { getTimeoutForOperation } from '../../config/loadingConfig';
import { VisualizationState, VisualizationAction, LoadingOperationType, ChartTypeParams } from './types';
import { initialState } from './initialState';
import { visualizationReducer } from './reducers';
import { PERSISTED_STATE_KEYS } from './persistedKeys';
import { createLoadingStore, dispatchLoading, LoadingStoreContext } from './loadingStore';
import type { LoadingAction } from './reducers/loadingReducer';
import { DistributionVariant, LineVariant } from '../../types';
import type { LegacyLineVariant } from '../../types/field';
import { migrateLineVariant, migrateOverrideLineVariants, SavedAreaChart } from '../../utils/migrateLineVariant';
import { createMeasureGroup, migrateLegacyMeasureGroup } from '../../utils/syntheticFields';
import { resetBus } from '../../services/resetBus';

/**
 * Legacy flat chart-type param fields persisted in older sheet snapshots, before
 * they were grouped under `chartTypeParams`. Read for backward-compatible load.
 *
 * Exported for direct testing of the migration helper.
 */
export interface LegacyChartTypeParamFields extends Omit<SavedAreaChart, 'lineColorMode'> {
  chartTypeParams?: Partial<Omit<ChartTypeParams, 'line'>> & {
    line?: Omit<ChartTypeParams['line'], 'variant'> & { variant: LineVariant | LegacyLineVariant };
  };
  lineVariant?: LineVariant | LegacyLineVariant;
  areaFillOpacity?: number;
  distributionVariant?: DistributionVariant;
  tablePage?: number;
}

/**
 * Resolve `chartTypeParams` from an incoming snapshot, supporting both the new
 * grouped shape and the legacy flat fields, falling back to defaults. New
 * sheets carry a full `chartTypeParams`; older sheets carry flat fields.
 *
 * Exported so the migration contract can be exercised directly by tests
 * without rendering the provider.
 */
export function resolveChartTypeParams(
  base: ChartTypeParams,
  source: LegacyChartTypeParamFields | undefined,
): ChartTypeParams {
  const grouped = source?.chartTypeParams;
  return {
    density: grouped?.density ?? base.density,
    line: {
      variant: migrateLineVariant(
        grouped?.line?.variant ?? source?.lineVariant,
        { ...source, lineColorMode: grouped?.line?.colorMode },
      ) ?? base.line.variant,
      areaFillOpacity:
        grouped?.line?.areaFillOpacity ?? source?.areaFillOpacity ?? base.line.areaFillOpacity,
      colorMode: grouped?.line?.colorMode ?? base.line.colorMode ?? 'alongPath',
      seriesLabels: grouped?.line?.seriesLabels ?? base.line.seriesLabels ?? 'off',
    },
    stack: { percent: grouped?.stack?.percent ?? base.stack.percent },
    distribution: {
      variant: grouped?.distribution?.variant ?? source?.distributionVariant ?? base.distribution.variant,
    },
    table: {
      page: grouped?.table?.page ?? source?.tablePage ?? base.table.page,
    },
    // Older sheets may carry `map.extentMode` or `map.regionField`, which are ignored.
    map: {
      binning: grouped?.map?.binning === 'points' ? 'points' : base.map.binning,
      binWidth: typeof grouped?.map?.binWidth === 'number' && grouped.map.binWidth > 0
        ? grouped.map.binWidth
        : base.map.binWidth,
      basemap: grouped?.map?.basemap === 'outlines' ? 'outlines' : base.map.basemap,
      regionLevel: grouped?.map?.regionLevel === 'countries' || grouped?.map?.regionLevel === 'admin1' || grouped?.map?.regionLevel === 'custom'
        ? grouped.map.regionLevel
        : base.map.regionLevel,
      shapeSetId: typeof grouped?.map?.shapeSetId === 'string' && grouped.map.shapeSetId !== ''
        ? grouped.map.shapeSetId
        : base.map.shapeSetId,
    },
  };
}

// Context interface
export interface VisualizationContextType {
  /** The sheet this provider reads from and writes to; undefined when detached. */
  sheetId: string | undefined;
  state: VisualizationState;
  dispatch: React.Dispatch<VisualizationAction>;
  /** `onCancel` stops the work itself (e.g. aborts its request) when the user cancels. */
  startOperation: (operationType: LoadingOperationType, canCancel?: boolean, onCancel?: () => void) => void;
  completeOperation: (operationType: LoadingOperationType) => void;
  showOperationModal: (operationType: LoadingOperationType, canCancel?: boolean) => void;
  cancelOperation: () => void;
  timeoutRefs: React.MutableRefObject<{ [key: string]: NodeJS.Timeout | null }>;
  getUndoableSnapshot: () => VisualizationStateSnapshot;
}

// Create context
export const VisualizationContext = createContext<VisualizationContextType | undefined>(undefined);

// Provider component props
interface VisualizationProviderProps {
  children: ReactNode;
  /** Sheet whose stored state and panel layout this provider writes. Without it, nothing is written. */
  sheetId?: string;
  initialState?: Partial<VisualizationState>;
}

function normalizeFilterConfigKeys(
  filterFields: Field[] | undefined,
  filterConfigurations: Record<string, FilterConfig> | undefined
): Record<string, FilterConfig> {
  if (!filterFields || filterFields.length === 0) return filterConfigurations || {};
  if (!filterConfigurations) return {};

  const byId = new Map(filterFields.map((f) => [f.id, f]));
  const byColumn = new Map(filterFields.map((f) => [f.columnName, f]));

  const normalized: Record<string, FilterConfig> = {};

  for (const [key, cfg] of Object.entries(filterConfigurations)) {
    // Already keyed by fieldId and consistent
    const direct = byId.get(key) ?? byId.get(cfg.fieldId);
    if (direct) {
      // Measure filters use an aggregation alias as columnName (e.g. "AVG(col)"), not the raw
      // field columnName — preserve it so the HAVING clause can match the correct measure alias.
      const columnName = cfg.type === 'measure' ? cfg.columnName : direct.columnName;
      normalized[direct.id] = { ...cfg, fieldId: direct.id, columnName };
      continue;
    }

    // Legacy / mixed cases: keyed by columnName, or config.fieldId stored as columnName
    const byCol =
      byColumn.get(key) ??
      byColumn.get(cfg.columnName) ??
      byColumn.get(cfg.fieldId);

    if (byCol) {
      const columnName = cfg.type === 'measure' ? cfg.columnName : byCol.columnName;
      normalized[byCol.id] = { ...cfg, fieldId: byCol.id, columnName };
      continue;
    }

    // Fallback: keep entry as-is (still useful for query builder which uses Object.values)
    normalized[key] = cfg;
  }

  return normalized;
}

export function VisualizationProvider({ children, sheetId, initialState: initialStateProp }: VisualizationProviderProps) {
  // Merge the default initial state with any provided initial state
  const mergedInitialState = React.useMemo(() => {
    const merged = {
      ...initialState,
      ...initialStateProp,
      optimizationSettings: {
        ...initialState.optimizationSettings,
        ...(initialStateProp?.optimizationSettings || {}),
      },
    };

    // Normalize saved filter config maps (some older snapshots were keyed by columnName instead of fieldId).
    // The query layer uses Object.values(filterConfigurations) so charts can still render correctly,
    // but the UI expects filterConfigurations[field.id].
    const legacySource = initialStateProp as
      | (Partial<VisualizationState> & { measureGroupFields?: Field[] })
      | undefined;
    return {
      ...merged,
      // Migrate legacy flat measureGroupFields into the MeasureGroup entity,
      // keeping field ids so per-member overrides survive.
      measureGroup:
        legacySource?.measureGroup
        ?? (legacySource?.measureGroupFields?.length
          ? migrateLegacyMeasureGroup(legacySource.measureGroupFields)
          : createMeasureGroup()),
      // Migrate legacy flat chart-type params (lineVariant, distributionVariant, …)
      // into the grouped chartTypeParams container, filling defaults.
      chartTypeParams: resolveChartTypeParams(
        initialState.chartTypeParams,
        initialStateProp as LegacyChartTypeParamFields | undefined,
      ),
      fieldOverrides: migrateOverrideLineVariants(merged.fieldOverrides, {
        ...merged,
        lineColorMode: merged.chartTypeParams?.line?.colorMode,
      }),
      filterConfigurations: normalizeFilterConfigKeys(merged.filterFields, merged.filterConfigurations),
      appliedFilterConfigurations: normalizeFilterConfigKeys(merged.filterFields, merged.appliedFilterConfigurations),
      // Sheets from before the setting keep the colors they had.
      categoryColorOrder:
        initialStateProp && !('categoryColorOrder' in initialStateProp)
          ? 'stable' as const
          : merged.categoryColorOrder,
      // Older sheets had no showChartCaption flag and always showed the title.
      showChartCaption:
        initialStateProp && !('showChartCaption' in initialStateProp)
          ? true
          : (merged.showChartCaption ?? false),
    };
  }, [initialStateProp]);

  const [state, dispatch] = useReducer(visualizationReducer, mergedInitialState);
  // Loading state lives outside `state` so its transitions don't re-render
  // every context consumer (see loadingStore).
  const [loadingStore] = useState(createLoadingStore);
  const timeoutRefs = useRef<{ [key: string]: NodeJS.Timeout | null }>({});
  const cancelHandlersRef = useRef<Partial<Record<LoadingOperationType, () => void>>>({});

  // Start an operation with timeout handling
  const startOperation = useCallback((
    operationType: LoadingOperationType,
    canCancel: boolean = true,
    onCancel?: () => void,
  ) => {
    cancelHandlersRef.current[operationType] = onCancel;

    // Clear any existing timeout for this operation
    if (timeoutRefs.current[operationType]) {
      clearTimeout(timeoutRefs.current[operationType]!);
    }

    const now = Date.now();
    const actions: LoadingAction[] = [
      { type: 'SET_LOADING_START_TIME', payload: now },
      { type: 'SET_OPERATION_START_TIME', payload: { op: operationType, time: now } },
      { type: 'ADD_ACTIVE_OPERATION', payload: operationType },
    ];
    
    switch (operationType) {
      case 'query':
        actions.push({ type: 'SET_LOADING_QUERY', payload: true });
        break;
      case 'rendering':
        actions.push({ type: 'SET_LOADING_RENDERING', payload: true });
        break;
      case 'metadata':
        // Note: Metadata loading state is now managed by DataSourceContext
        // The 'metadata' operation type is kept for modal/timeout handling
        break;
    }
    dispatchLoading(loadingStore, ...actions);

    // Set timeout to show modal
    const timeoutMs = getTimeoutForOperation(operationType);
    
    if (process.env.NODE_ENV === 'development') {
      console.log(`[VisualizationContext] startOperation(${operationType}): will show modal after ${timeoutMs}ms`);
    }
    
    timeoutRefs.current[operationType] = setTimeout(() => {
      if (process.env.NODE_ENV === 'development') {
        console.log(`[VisualizationContext] Modal timeout fired for ${operationType} after ${timeoutMs}ms`);
      }
      dispatchLoading(
        loadingStore,
        { type: 'ENSURE_PRIMARY_OPERATION', payload: operationType },
        { type: 'REQUEST_SHOW_MODAL', payload: { operationType, canCancel } },
      );
    }, timeoutMs);
  }, [loadingStore]);

  // Show a started operation's modal now instead of after its timeout. The
  // timeout can't fire while synchronous work blocks the main thread, so a
  // caller about to block (e.g. drawing a huge chart) shows the modal up front.
  const showOperationModal = useCallback((operationType: LoadingOperationType, canCancel: boolean = true) => {
    if (timeoutRefs.current[operationType]) {
      clearTimeout(timeoutRefs.current[operationType]!);
      timeoutRefs.current[operationType] = null;
    }
    dispatchLoading(
      loadingStore,
      { type: 'ENSURE_PRIMARY_OPERATION', payload: operationType },
      { type: 'REQUEST_SHOW_MODAL', payload: { operationType, canCancel } },
    );
  }, [loadingStore]);

  // Complete an operation
  const completeOperation = useCallback((operationType: LoadingOperationType) => {
    if (process.env.NODE_ENV === 'development') {
      console.log(`[VisualizationContext] completeOperation(${operationType})`);
    }
    
    delete cancelHandlersRef.current[operationType];

    // Clear only the specific timeout
    if (timeoutRefs.current[operationType]) {
      clearTimeout(timeoutRefs.current[operationType]!);
      timeoutRefs.current[operationType] = null;
      if (process.env.NODE_ENV === 'development') {
        console.log(`[VisualizationContext] Cleared timeout for ${operationType}`);
      }
    }

    dispatchLoading(
      loadingStore,
      { type: 'REMOVE_ACTIVE_OPERATION', payload: operationType },
      { type: 'COMPLETE_SPECIFIC_OPERATION', payload: operationType },
    );
  }, [loadingStore]);

  // Cancel an operation
  const cancelOperation = useCallback(() => {
    console.log('❌ Operation cancelled');

    // Stop the running work, not only its loading state.
    const cancelHandlers = Object.values(cancelHandlersRef.current);
    cancelHandlersRef.current = {};
    cancelHandlers.forEach((cancel) => cancel?.());

    // Clear all timeouts
    Object.values(timeoutRefs.current).forEach(timeout => {
      if (timeout) clearTimeout(timeout);
    });
    timeoutRefs.current = {};

    dispatchLoading(loadingStore, { type: 'CANCEL_OPERATION' });
  }, [loadingStore]);

  // Cleanup timeouts on unmount
  React.useEffect(() => {
    return () => {
      Object.values(timeoutRefs.current).forEach(timeout => {
        if (timeout) clearTimeout(timeout);
      });
    };
  }, []);

  // Listen for global connection reset events (ConnectionContext lives above
  // the per-sheet VisualizationProvider, so it can't dispatch directly).
  React.useEffect(() => {
    return resetBus.subscribe('connection:reset', () => {
      dispatch({ type: 'RESET_QUERY_STATE' });
    });
  }, []);

  // Get undoable state snapshot. Both the captured keys and the restore logic
  // (undoRedoReducer) are driven by PERSISTED_STATE_KEYS, so adding a persisted
  // setting only requires updating that single list.
  //
  // The getter is only called imperatively from event handlers, so it reads state
  // through a ref and keeps a stable identity. It is a dependency of nearly every
  // action callback, and re-creating it on each state change invalidated memoized
  // chart props — a draft filter edit would then redraw the whole plot.
  const stateRef = useRef(state);
  stateRef.current = state;
  const getUndoableSnapshot = useCallback(
    (): VisualizationStateSnapshot =>
      Object.fromEntries(
        PERSISTED_STATE_KEYS.map((key) => [key, stateRef.current[key]]),
      ) as unknown as VisualizationStateSnapshot,
    [],
  );

  return (
    <VisualizationContext.Provider value={useMemo(() => ({
      sheetId,
      state, 
      dispatch, 
      startOperation, 
      completeOperation, 
      showOperationModal,
      cancelOperation, 
      timeoutRefs,
      getUndoableSnapshot
    }), [sheetId, state, startOperation, completeOperation, showOperationModal, cancelOperation, getUndoableSnapshot])}>
      <LoadingStoreContext.Provider value={loadingStore}>
        {children}
      </LoadingStoreContext.Provider>
    </VisualizationContext.Provider>
  );
}

