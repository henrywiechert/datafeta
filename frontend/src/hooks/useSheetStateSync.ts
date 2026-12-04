// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef } from 'react';
import { useVisualizationContext } from '../contexts/VisualizationContext';
import { SHEET_SNAPSHOT_KEYS } from '../contexts/VisualizationContext/persistedKeys';
import { buildSheetSnapshot } from '../contexts/VisualizationContext/sheetSnapshot';
import { VisualizationStateSnapshot } from '../types';
import { useBoundSheet } from './useBoundSheet';

/**
 * Sync visualization state changes back to this provider's sheet.
 * Debounced so a burst of reducer ticks (typing in a filter, dragging
 * a chip) becomes a single SheetContext update — otherwise every tick
 * rebuilds state.sheets and re-renders every useSheetContext consumer.
 * Flushed on unmount so a sheet switch never loses pending edits.
 *
 * `sessionFilterIds` are the global filters, which a sheet does not store.
 */
export function useSheetStateSync(sessionFilterIds: Set<string>): void {
    const { state } = useVisualizationContext();
    const { updateState: updateSheetState } = useBoundSheet();

    const isTestEnv = process.env.NODE_ENV === 'test';
    const pendingSnapshotRef = useRef<Partial<VisualizationStateSnapshot> | null>(null);
    const sheetSnapshotDeps = [
        ...SHEET_SNAPSHOT_KEYS.map((key) => state[key]),
        sessionFilterIds,
        updateSheetState,
        isTestEnv,
    ];
    useEffect(() => {
        const snapshot = buildSheetSnapshot(state, sessionFilterIds);
        pendingSnapshotRef.current = snapshot;
        if (isTestEnv) {
            updateSheetState(snapshot);
            pendingSnapshotRef.current = null;
            return;
        }
        const timer = window.setTimeout(() => {
            if (pendingSnapshotRef.current) {
                updateSheetState(pendingSnapshotRef.current);
                pendingSnapshotRef.current = null;
            }
        }, 300);
        return () => {
            window.clearTimeout(timer);
            if (pendingSnapshotRef.current) {
                updateSheetState(pendingSnapshotRef.current);
                pendingSnapshotRef.current = null;
            }
        };
    // REASON: deps are derived from SHEET_SNAPSHOT_KEYS so every persisted key
    // triggers a sync without listing it here; `state` itself changes on every
    // reducer tick and is read only through those keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, sheetSnapshotDeps);
}
