// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useMemo, useRef } from 'react';
import { Typography } from '@mui/material';
import styles from './Dashboard.module.css';
import ShownFilters from '../Visualization/Filters/ShownFilters';
import { DEFAULT_LEGEND_WIDTH_PX } from '../Visualization/ChartArea/chartColumnLayout';
import { FilterControlsApi, FilterControlsProvider } from '../../contexts/FilterControlsContext';
import { useDataSource } from '../../contexts/DataSourceContext';
import { FilterConfig } from '../../types';
import { isSameFilterConfig } from '../../utils/filterApplyPending';
import { buildEffectiveFilterState } from '../../utils/scopedFilters';

/** Cards keep the legend's width and wrap; a panel narrower than one card gets one column. */
const CARD_GRID = {
  gridTemplateColumns: `repeat(auto-fill, minmax(min(${DEFAULT_LEGEND_WIDTH_PX}px, 100%), 1fr))`,
};

/**
 * The body of a dashboard's filter panel: a card for every global filter, the
 * same cards a sheet shows next to its chart, without a hide button. Editing a
 * card writes the global filter's draft and then applies that one filter, so
 * other pending drafts stay pending. Tiles notice the applied change
 * themselves (`useSessionFilterRefresh`). Value lists are loaded by
 * `DashboardPage`.
 */
const DashboardFilterPanel: React.FC = () => {
  const dataSourceContext = useDataSource();
  const { dataSource, setSessionFilterConfiguration } = dataSourceContext;
  const { sessionFilterFields, sessionFilterConfigurations, sessionFilterMetadata } = dataSource;

  const contextRef = useRef(dataSourceContext);
  contextRef.current = dataSourceContext;

  const effective = useMemo(() => buildEffectiveFilterState({
    sheetFields: [],
    sessionFields: sessionFilterFields,
    sheetConfigurations: {},
    sessionConfigurations: sessionFilterConfigurations,
    sheetMetadata: {},
    sessionMetadata: sessionFilterMetadata,
    shownFilterIds: sessionFilterFields.map((field) => field.id),
  }), [sessionFilterFields, sessionFilterConfigurations, sessionFilterMetadata]);

  // Called from the card's timer, so it reads the latest applied state.
  const applyFilterConfig = useCallback((fieldId: string, config: FilterConfig) => {
    const { dataSource: current, setAndApplySessionFilterConfiguration } = contextRef.current;
    const applied = current.sessionAppliedFilterConfigurations[fieldId];
    if (isSameFilterConfig({ ...config, scope: 'session' }, applied)) return;
    setAndApplySessionFilterConfiguration(fieldId, config);
  }, []);

  const api = useMemo<FilterControlsApi>(() => ({
    effective,
    updateFilterConfig: setSessionFilterConfiguration,
    applyFilterConfig,
  }), [effective, setSessionFilterConfiguration, applyFilterConfig]);

  if (sessionFilterFields.length === 0) {
    return (
      <div className={styles.picker}>
        <Typography variant="body2" color="text.secondary">
          No global filters yet. Make a filter global with the globe icon in a sheet&apos;s Filters panel.
        </Typography>
      </div>
    );
  }

  return (
    <div className={styles.filterPanel} style={CARD_GRID}>
      <FilterControlsProvider value={api}>
        <ShownFilters />
      </FilterControlsProvider>
    </div>
  );
};

export default DashboardFilterPanel;
