// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useRef } from 'react';
import { useDataSource } from '../contexts/DataSourceContext';
import { useVisualizationContext } from '../contexts/VisualizationContext';
import { removeDisabledFilterConfigurations } from '../utils/effectiveFilters';
import { filtersToHashKey } from '../utils/sheetConfigHash';

/**
 * Re-queries a sheet view when an applied global filter that its sheet uses
 * changes, for example from a dashboard's filter panel.
 *
 * The chart pipeline already queries with the applied global filters, but a
 * query runs only when the sheet's `queryVersion` moves. The editor moves it
 * itself when it applies a filter (`useFilterController`), so only views
 * outside the editor use this hook. Mounting, draft edits, metadata and
 * filters disabled on the sheet do not trigger it.
 */
export function useSessionFilterRefresh(): void {
  const { dataSource } = useDataSource();
  const { state, dispatch } = useVisualizationContext();

  const key = useMemo(
    () => filtersToHashKey(
      removeDisabledFilterConfigurations(dataSource.sessionAppliedFilterConfigurations, state.disabledFilterIds),
    ),
    [dataSource.sessionAppliedFilterConfigurations, state.disabledFilterIds],
  );

  const lastKeyRef = useRef(key);
  useEffect(() => {
    if (lastKeyRef.current === key) return;
    lastKeyRef.current = key;
    dispatch({ type: 'FORCE_QUERY_REFRESH' });
  }, [key, dispatch]);
}
