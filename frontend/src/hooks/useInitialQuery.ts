// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef } from 'react';
import { Field } from '../types';

interface UseInitialQueryParams {
    xAxisFields: Field[];
    yAxisFields: Field[];
    selectedTable: string;
    availableFieldCount: number;
    isConnected: boolean;
    dispatch: React.Dispatch<any>;
}

/**
 * Runs the first query of a sheet restored from its snapshot.
 *
 * When VisualizationProvider mounts with initialState containing axis fields,
 * and metadata is already loaded (e.g., user connected on DataSourcePage first),
 * we need to force a query refresh since fetchColumns won't be called again.
 *
 * Key insight: We only want to trigger this for snapshot-loaded fields, not when
 * user adds fields interactively. We detect this by checking if fields were present
 * on the FIRST render of this hook instance.
 */
export function useInitialQuery({
    xAxisFields,
    yAxisFields,
    selectedTable,
    availableFieldCount,
    isConnected,
    dispatch,
}: UseInitialQueryParams): void {
    const initialAxisFieldsRef = useRef<{ x: number; y: number } | null>(null);
    const hasTriggeredInitialQueryRef = useRef(false);

    // Capture initial field counts on first render only
    if (initialAxisFieldsRef.current === null) {
        initialAxisFieldsRef.current = {
            x: xAxisFields.length,
            y: yAxisFields.length
        };
    }

    useEffect(() => {
        // Only trigger once per mount
        if (hasTriggeredInitialQueryRef.current) return;

        // Only trigger if fields were present on initial render (snapshot load)
        const hadInitialFields = initialAxisFieldsRef.current &&
            (initialAxisFieldsRef.current.x > 0 || initialAxisFieldsRef.current.y > 0);
        if (!hadInitialFields) return;

        // Check conditions for snapshot-loaded state
        const hasMetadata = selectedTable && availableFieldCount > 0;

        if (hasMetadata && isConnected) {
            hasTriggeredInitialQueryRef.current = true;
            dispatch({ type: 'FORCE_QUERY_REFRESH' });
        }
    }, [selectedTable, availableFieldCount, isConnected, dispatch]);
}
