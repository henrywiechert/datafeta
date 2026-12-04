// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box } from '@mui/material';
import AppBrandHeader from '../components/AppBrandHeader';
import DashboardLayout from '../components/Dashboard/DashboardLayout';
import { SHELL_GUTTER_PX } from '../components/Layout/layoutTokens';
import { useConnection } from '../contexts/ConnectionContext';
import { useDataSource } from '../contexts/DataSourceContext';
import { useSheetContext } from '../contexts/SheetContext';
import { useMetadataOperations } from '../hooks/useMetadataOperations';
import { T } from '../theme/tokens';
import { Dashboard, Field } from '../types';

interface DashboardPageProps {
  dashboard: Dashboard;
  fileMenu?: React.ReactNode;
}

const NO_FIELDS: Field[] = [];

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

/** A dashboard: several sheets live in resizable tiles. */
const DashboardPage = ({ dashboard, fileMenu }: DashboardPageProps) => {
  useDashboardMetadata();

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
