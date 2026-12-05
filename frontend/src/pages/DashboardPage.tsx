// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useMemo, useRef } from 'react';
import { Box } from '@mui/material';
import AppBrandHeader from '../components/AppBrandHeader';
import DashboardLayout from '../components/Dashboard/DashboardLayout';
import { SHELL_GUTTER_PX } from '../components/Layout/layoutTokens';
import { useConnection } from '../contexts/ConnectionContext';
import { useDataSource } from '../contexts/DataSourceContext';
import { useSheetContext } from '../contexts/SheetContext';
import { useMetadataOperations } from '../hooks/useMetadataOperations';
import { useFilterMetadata } from '../hooks/useFilterMetadata';
import { dispatchToSessionStore } from '../hooks/useFilterStoreDispatch';
import { useRelevantValueLists } from '../hooks/useRelevantValueLists';
import { T } from '../theme/tokens';
import { Dashboard, Field, FilterConfig } from '../types';
import { hasGlobalFilterPanel } from '../utils/dashboardLayout';

interface DashboardPageProps {
  dashboard: Dashboard;
  fileMenu?: React.ReactNode;
}

const NO_FIELDS: Field[] = [];
const NO_CONFIGURATIONS: Record<string, FilterConfig> = {};

/**
 * The metadata hook also dispatches into a sheet's reducer: field validation
 * and query triggers. A dashboard has no sheet of its own, and each tile runs
 * its own first query, so those actions are dropped here.
 */
const ignoreSheetAction = () => {};

/**
 * Loads the table's columns into the data source when a dashboard is the
 * first page shown (a loaded file or a shared link), which the editor would
 * otherwise do. Tiles wait for the columns before their first query.
 */
function useDashboardMetadata() {
  const { connectionDetails, updateConnectionDatabase } = useConnection();
  const { state } = useSheetContext();
  const {
    dataSource,
    setSelectedDatabase,
    setSelectedTable,
    setAvailableFields,
    setDatabases,
    setTables,
    setTablesForDatabase,
    setIsLoadingMetadata,
    setMetadataError,
    setSuggestedJoinableTables,
    setSuggestedUnionableTables,
    setVirtualTable,
    setUnionTables,
  } = useDataSource();

  useMetadataOperations({
    connectionDetails,
    dataSource,
    dataSourceSetters: {
      setSelectedDatabase,
      setSelectedTable,
      setAvailableFields,
      setDatabases,
      setTables,
      setTablesForDatabase,
      setUnionTables,
      setIsLoadingMetadata,
      setMetadataError,
      setSuggestedJoinableTables,
      setSuggestedUnionableTables,
      setVirtualTable,
    },
    xAxisFields: NO_FIELDS,
    yAxisFields: NO_FIELDS,
    virtualColumns: dataSource.virtualColumns,
    dispatch: ignoreSheetAction,
    sheets: state.sheets,
    sessionFilterFields: dataSource.sessionFilterFields,
    onUpdateConnectionDatabase: updateConnectionDatabase,
  });
}

/**
 * Loads the value lists and ranges of the global filters while the dashboard
 * has its filter panel, which the editor would otherwise do, and keeps
 * Relevant lists in step with the other global filters. Only the per-field
 * writes of global filters land; sheet actions are dropped.
 */
function useDashboardFilterMetadata(hasPanel: boolean) {
  const { connectionDetails } = useConnection();
  const dataSourceContext = useDataSource();
  const { dataSource, setSessionFilterConfiguration } = dataSourceContext;

  const contextRef = useRef(dataSourceContext);
  contextRef.current = dataSourceContext;
  const dispatch = useCallback((action: any) => {
    dispatchToSessionStore(contextRef.current, action);
  }, []);

  const filterFields = hasPanel ? dataSource.sessionFilterFields : NO_FIELDS;
  const sessionFilterIds = useMemo(() => new Set(filterFields.map((field) => field.id)), [filterFields]);

  const { refetchFilterValues } = useFilterMetadata({
    filterFields,
    filterMetadata: dataSource.sessionFilterMetadata,
    filterConfigurations: dataSource.sessionFilterConfigurations,
    virtualColumns: dataSource.virtualColumns,
    virtualTable: dataSource.virtualTable || undefined,
    selectedTable: dataSource.selectedTable,
    selectedDatabase: dataSource.selectedDatabase,
    unionTables: dataSource.unionTables,
    connectionDetails,
    dispatch,
  });

  useRelevantValueLists({
    filterFields,
    sheetConfigurations: NO_CONFIGURATIONS,
    sessionConfigurations: dataSource.sessionFilterConfigurations,
    sessionFilterIds,
    updateFilterConfig: setSessionFilterConfiguration,
    refetchFilterValues,
  });
}

/** A dashboard: several sheets live in resizable tiles, and a global filter panel. */
const DashboardPage = ({ dashboard, fileMenu }: DashboardPageProps) => {
  useDashboardMetadata();
  useDashboardFilterMetadata(hasGlobalFilterPanel(dashboard.root));

  return (
    <Box
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxSizing: 'border-box',
        backgroundColor: T.surfaceShell,
        p: `${SHELL_GUTTER_PX}px`,
        gap: `${SHELL_GUTTER_PX}px`,
      }}
    >
      <Box sx={{ width: 300, maxWidth: '100%', flexShrink: 0 }}>
        <AppBrandHeader fileMenu={fileMenu} />
      </Box>
      <DashboardLayout dashboard={dashboard} />
    </Box>
  );
};

export default DashboardPage;
