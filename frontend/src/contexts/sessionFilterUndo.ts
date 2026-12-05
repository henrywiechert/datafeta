// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Undo for one session (global) filter.
 *
 * Sheet undo snapshots never include session filters — those are shared, and
 * storing them on the sheet would bring them back as a local filter. A tooltip
 * click that writes a global filter instead hangs a one-field delta on that
 * undo entry. Undo restores just that field; other global filters stay.
 */
import { useMemo, useRef } from 'react';
import { useDataSourceSessionFilters } from './DataSourceContext';
import type { Field, FilterConfig, VisualizationStateSnapshot } from '../types';

export interface SessionFilterUndo {
  fieldId: string;
  /** Null when this click created the filter, so undo removes it. */
  field: Field | null;
  config: FilterConfig | null;
}

export type UndoableState = VisualizationStateSnapshot & {
  sessionFilterUndo?: SessionFilterUndo;
};

export interface SessionFilterUndoApi {
  capture: (fieldId: string) => SessionFilterUndo;
  apply: (entry: SessionFilterUndo) => void;
}

export function captureSessionFilterUndo(
  fieldId: string,
  fields: Field[],
  appliedConfigurations: Record<string, FilterConfig>,
  draftConfigurations: Record<string, FilterConfig> = {},
): SessionFilterUndo {
  const field = fields.find((candidate) => candidate.id === fieldId) ?? null;
  const config = appliedConfigurations[fieldId] ?? draftConfigurations[fieldId] ?? null;
  return {
    fieldId,
    field: field ? { ...field } : null,
    config: config ? { ...config } : null,
  };
}

export function applySessionFilterUndo(
  entry: SessionFilterUndo,
  api: {
    addSessionFilterField: (field: Field) => void;
    removeSessionFilterField: (fieldId: string) => void;
    setAndApplySessionFilterConfiguration: (fieldId: string, config: FilterConfig) => void;
    sessionFilterFields: Field[];
  },
): void {
  if (!entry.field || !entry.config) {
    api.removeSessionFilterField(entry.fieldId);
    return;
  }
  const exists = api.sessionFilterFields.some((field) => field.id === entry.fieldId);
  if (!exists) api.addSessionFilterField(entry.field);
  api.setAndApplySessionFilterConfiguration(entry.fieldId, entry.config);
}

/** Sheet half of an undo entry. The session delta is not a sheet field. */
export function sheetStateFromUndo(entry: UndoableState): VisualizationStateSnapshot {
  const { sessionFilterUndo: _session, ...sheet } = entry;
  return sheet;
}

interface StackMove {
  pop: () => UndoableState | null;
  push: (state: UndoableState) => void;
  getUndoableSnapshot: () => VisualizationStateSnapshot;
  dispatch: (action: { type: 'RESTORE_UNDOABLE_STATE'; payload: VisualizationStateSnapshot }) => void;
  bandThicknessScale: number;
  sessionFilterUndo?: SessionFilterUndoApi;
}

/**
 * Pop one undo or redo entry, restore its sheet state, and if it carried a
 * session-filter delta, restore that field and hang the state being left on
 * the entry pushed the other way.
 */
export function moveUndoStack(args: StackMove): void {
  const previous = args.pop();
  if (!previous) return;

  const currentSheet = args.getUndoableSnapshot();
  const undone = previous.sessionFilterUndo;
  const returnEntry: UndoableState = undone && args.sessionFilterUndo
    ? { ...currentSheet, sessionFilterUndo: args.sessionFilterUndo.capture(undone.fieldId) }
    : currentSheet;
  if (undone && args.sessionFilterUndo) args.sessionFilterUndo.apply(undone);

  const sheet = sheetStateFromUndo(previous);
  args.dispatch({
    type: 'RESTORE_UNDOABLE_STATE',
    payload: {
      ...sheet,
      fieldOverrides: sheet.fieldOverrides || {},
      bandThicknessScale: sheet.bandThicknessScale ?? args.bandThicknessScale,
    },
  });
  args.push(returnEntry);
}

/** Stable capture/apply against the current session filter store. */
export function useSessionFilterUndoApi(): SessionFilterUndoApi {
  const {
    sessionFilterFields,
    sessionFilterConfigurations,
    sessionAppliedFilterConfigurations,
    addSessionFilterField,
    removeSessionFilterField,
    setAndApplySessionFilterConfiguration,
  } = useDataSourceSessionFilters();

  const current = useRef({
    sessionFilterFields,
    sessionFilterConfigurations,
    sessionAppliedFilterConfigurations,
    addSessionFilterField,
    removeSessionFilterField,
    setAndApplySessionFilterConfiguration,
  });
  current.current = {
    sessionFilterFields,
    sessionFilterConfigurations,
    sessionAppliedFilterConfigurations,
    addSessionFilterField,
    removeSessionFilterField,
    setAndApplySessionFilterConfiguration,
  };

  return useMemo(() => ({
    capture: (fieldId: string) => {
      const store = current.current;
      return captureSessionFilterUndo(
        fieldId,
        store.sessionFilterFields,
        store.sessionAppliedFilterConfigurations,
        store.sessionFilterConfigurations,
      );
    },
    apply: (entry: SessionFilterUndo) => {
      const store = current.current;
      applySessionFilterUndo(entry, store);
    },
  }), []);
}
