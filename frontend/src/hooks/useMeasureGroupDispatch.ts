// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useRef } from 'react';
import { useVisualizationContext } from '../contexts/VisualizationContext';
import { measureGroupReducer } from '../contexts/VisualizationContext/reducers/measureGroupReducer';
import type { VisualizationAction } from '../contexts/VisualizationContext/types';
import { useRecordUndoPoint } from './useRecordUndoPoint';

/**
 * Applies one user edit of the measure group as a single undo step. An edit the
 * reducer rejects (e.g. an exact duplicate) records no undo point.
 *
 * The returned callback is stable: state is read from a ref at call time.
 */
export function useMeasureGroupDispatch(): (actions: VisualizationAction[]) => void {
  const { state, dispatch } = useVisualizationContext();
  const recordUndoPoint = useRecordUndoPoint();
  const stateRef = useRef(state);
  stateRef.current = state;

  return useCallback((actions) => {
    const next = actions.reduce((s, action) => measureGroupReducer(s, action) ?? s, stateRef.current);
    if (next === stateRef.current) return;
    recordUndoPoint();
    actions.forEach((action) => dispatch(action));
  }, [dispatch, recordUndoPoint]);
}
