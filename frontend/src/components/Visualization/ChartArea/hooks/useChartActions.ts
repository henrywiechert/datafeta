// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useChartActions – toolbar and keyboard-driven actions that mutate
 * visualisation state (undo / redo, axis swap, domain toggles, refresh, reset,
 * optimization settings, band thickness, chart caption).
 */

import { useCallback } from 'react';
import { moveUndoStack, type SessionFilterUndoApi } from '../../../../contexts/sessionFilterUndo';
import { columnCacheManager } from '../../../../services/columnCacheManager';
import { filterTierManager } from '../../../../services/filterTierManager';
import { clearMapRegionLayerCache } from './useMapRegionLayer';
import { useRecordUndoPoint } from '../../../../hooks/useRecordUndoPoint';
import { QueryOptimizationSettings } from '../../../../types';

interface UseChartActionsProps {
  dispatch: (action: any) => void;
  /** Only for undo/redo, which capture the current state to push onto the other stack. */
  getUndoableSnapshot: () => any;
  undo: () => any;
  completeUndo: (state: any) => void;
  redo: () => any;
  completeRedo: (state: any) => void;
  resetWorkspace: () => void;
  clearSessionFilters: () => void;
  bandThicknessScale: number;
  selectedTable: string | null;
  selectedDatabase: string | null;
  /** Restores the one global filter hung on an undo entry. Absent in tests. */
  sessionFilterUndo?: SessionFilterUndoApi;
}

export function useChartActions({
  dispatch,
  getUndoableSnapshot,
  undo,
  completeUndo,
  redo,
  completeRedo,
  resetWorkspace,
  clearSessionFilters,
  bandThicknessScale,
  selectedTable,
  selectedDatabase,
  sessionFilterUndo,
}: UseChartActionsProps) {
  const recordUndoPoint = useRecordUndoPoint();

  const handleResetWorkspace = useCallback(() => {
    dispatch({ type: 'CLEAR_MEASURE_GROUP' });
    clearSessionFilters();
    resetWorkspace();
  }, [dispatch, clearSessionFilters, resetWorkspace]);

  const handleSwapAxis = useCallback(() => {
    recordUndoPoint();
    dispatch({ type: 'SWAP_AXIS_FIELDS' });
  }, [recordUndoPoint, dispatch]);

  const handleUndo = useCallback(() => {
    moveUndoStack({
      pop: undo,
      push: completeUndo,
      getUndoableSnapshot,
      dispatch,
      bandThicknessScale,
      sessionFilterUndo,
    });
  }, [undo, completeUndo, dispatch, getUndoableSnapshot, bandThicknessScale, sessionFilterUndo]);

  const handleRedo = useCallback(() => {
    moveUndoStack({
      pop: redo,
      push: completeRedo,
      getUndoableSnapshot,
      dispatch,
      bandThicknessScale,
      sessionFilterUndo,
    });
  }, [redo, completeRedo, dispatch, getUndoableSnapshot, bandThicknessScale, sessionFilterUndo]);

  const handleIndependentXAxisToggle = useCallback(
    (independent: boolean) => {
      recordUndoPoint();
      dispatch({ type: 'SET_INDEPENDENT_DOMAIN', payload: { axis: 'x', independent } });
    },
    [dispatch, recordUndoPoint],
  );

  const handleIndependentYAxisToggle = useCallback(
    (independent: boolean) => {
      recordUndoPoint();
      dispatch({ type: 'SET_INDEPENDENT_DOMAIN', payload: { axis: 'y', independent } });
    },
    [dispatch, recordUndoPoint],
  );

  const handleForceRefresh = useCallback(async () => {
    if (!selectedTable) return;
    await columnCacheManager.invalidateForTable(selectedTable, selectedDatabase || undefined);
    filterTierManager.resetBaseFilterState(selectedTable, selectedDatabase || undefined);
    clearMapRegionLayerCache();
    dispatch({ type: 'FORCE_QUERY_REFRESH' });
  }, [dispatch, selectedDatabase, selectedTable]);

  // Optimization settings are applied immediately without an undo point:
  // they are a performance hint, not user-authored chart configuration.
  const handleUpdateOptimizationSettings = useCallback(
    (settings: QueryOptimizationSettings) => {
      dispatch({ type: 'SET_QUERY_OPTIMIZATION_SETTINGS', payload: settings });
      dispatch({ type: 'FORCE_QUERY_REFRESH' });
    },
    [dispatch],
  );

  const handleBandThicknessScaleChange = useCallback(
    (scale: number) => {
      recordUndoPoint();
      dispatch({ type: 'SET_BAND_THICKNESS_SCALE', payload: scale });
    },
    [recordUndoPoint, dispatch],
  );

  const handleToggleChartCaption = useCallback(
    (show: boolean) => {
      recordUndoPoint();
      dispatch({ type: 'SET_SHOW_CHART_CAPTION', payload: show });
    },
    [recordUndoPoint, dispatch],
  );

  return {
    handleResetWorkspace,
    handleSwapAxis,
    handleUndo,
    handleRedo,
    handleIndependentXAxisToggle,
    handleIndependentYAxisToggle,
    handleForceRefresh,
    handleUpdateOptimizationSettings,
    handleBandThicknessScaleChange,
    handleToggleChartCaption,
  };
}
