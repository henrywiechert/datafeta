// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useMemo } from 'react';
import { useVisualizationContext } from '../contexts/VisualizationContext';
import { useSheetContext } from '../contexts/SheetContext';
import type { Sheet, SheetPanelLayout, VisualizationStateSnapshot } from '../types';

export interface BoundSheet {
  sheetId: string | undefined;
  sheet: Sheet | undefined;
  updateState: (state: Partial<VisualizationStateSnapshot>) => void;
  updatePanelLayout: (layout: Partial<SheetPanelLayout>) => void;
}

/**
 * The stored sheet of the enclosing `VisualizationProvider`, addressed by the
 * provider's `sheetId` rather than by the active tab, so several live sheets
 * each read and write their own. Under a detached provider (no `sheetId`)
 * `sheet` is undefined and the updaters write nothing.
 *
 * The updaters are stable for the provider's lifetime.
 */
export function useBoundSheet(): BoundSheet {
  const { sheetId } = useVisualizationContext();
  const { state, updateSheetState, updateSheetPanelLayout } = useSheetContext();

  const sheet = useMemo(
    () => (sheetId ? state.sheets.find((s) => s.id === sheetId) : undefined),
    [sheetId, state.sheets],
  );

  const updateState = useCallback((stateUpdate: Partial<VisualizationStateSnapshot>) => {
    if (sheetId) updateSheetState(sheetId, stateUpdate);
  }, [sheetId, updateSheetState]);

  const updatePanelLayout = useCallback((layout: Partial<SheetPanelLayout>) => {
    if (sheetId) updateSheetPanelLayout(sheetId, layout);
  }, [sheetId, updateSheetPanelLayout]);

  return { sheetId, sheet, updateState, updatePanelLayout };
}
