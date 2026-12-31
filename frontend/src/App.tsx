// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { lazy, Suspense, useState, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Tabs, Tab, Box, IconButton, Tooltip, Menu, MenuItem, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Button, Typography, Snackbar, Alert, type Theme } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import ShareIcon from '@mui/icons-material/Share';
import SpaceDashboardIcon from '@mui/icons-material/SpaceDashboard';
import { SheetProvider, useSheetContext } from './contexts/SheetContext';
import { useDataSource } from './contexts/DataSourceContext';
import { useConnection } from './contexts/ConnectionContext';
import { useDataSourceVersionSync } from './hooks/useDataSourceVersionSync';
import { useSheetManagement } from './hooks/useSheetManagement';
import { sheetRenderCacheStore } from './stores';
import SaveLoadMenu from './components/SaveLoadMenu';
import ThemeModeToggle from './theme/ThemeModeToggle';
import ConnectionRestoreDialog, { ClickHouseOverrides, ConnectionRestoreOptions } from './components/ConnectionRestoreDialog';
import SnapshotGalleryDialog from './components/SnapshotGalleryDialog';
import SnapshotSaveAsDialog from './components/SnapshotSaveAsDialog';
import ShareSnapshotDialog from './components/ShareSnapshotDialog';
import { 
  exportConfiguration, 
  saveConfigFile, 
  validateConfiguration,
  withShapeSets,
  reconstructConnectionDetails,
  describeInfluxRestoreChange,
} from './services/configurationService';
import { apiService } from './apiService';
import { SavedConfiguration, SavedConnectionMetadata, SnapshotMetadata } from './types';
import { useCurrentSnapshot, CurrentSnapshotIdentity } from './hooks/useCurrentSnapshot';
import { useOpenSampleDataset } from './hooks/useOpenSampleDataset';
import { joinsApplyToUnion, rewriteUnionTablesForDatabase } from './utils/schemaValidation';
import { resolveSnapshotDatabaseOverride } from './utils/snapshotDatabaseOverride';
import { schemaCheckBus } from './services/schemaCheckBus';
import { sheetSyncBus } from './services/sheetSyncBus';
import { useAppConfig } from './contexts/AppConfigContext';
import { useTabletUi } from './hooks/useTabletUi';
import TabletRotateOverlay from './components/TabletRotateOverlay';
import HelpPanel from './components/HelpPanel';
import './App.css';

const DataSourceSelectionPage = lazy(() => import('./pages/DataSourceSelectionPage'));
const VisualizationPage = lazy(() => import('./pages/VisualizationPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));

function AppContent() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { appConfig, isLoading: isAppConfigLoading } = useAppConfig();
  const { isPortrait } = useTabletUi();
  const isDataSourcePage = location.pathname === '/';
  const isVisualizationPage = location.pathname.startsWith('/visualize');
  
  const {
    state,
    setActiveSheet,
    addSheet,
    renameSheet,
    duplicateSheet,
    removeSheet,
    reorderTab,
    resetWorkspace,
    addDashboard,
    renameDashboard,
    removeDashboard,
    setActiveDashboard,
    dispatch: sheetDispatch,
  } = useSheetContext();
  const {
    dataSource,
    setSelectedDatabase,
    setSelectedTable,
    setDatabases,
    setTables,
    setAvailableFields,
    setUnionTables,
    setVirtualTable,
    setJoinedTables,
    setVirtualColumns,
    setVirtualColumnFieldPreferences,
    setFieldAlias,
    setCustomRelationships,
    loadHivePartition,
    restoreSessionFilters,
  } = useDataSource();
  const { connectionDetails, connect, connectDemoDataset, disconnect, isConnected } = useConnection();
  
  // Track data source version for sheet render cache invalidation
  // When any of these change, all sheet caches become invalid
  // Note: measureGroupFields is now per-sheet, so it doesn't invalidate other sheets' caches
  useDataSourceVersionSync({
    selectedDatabase: dataSource.selectedDatabase,
    selectedTable: dataSource.selectedTable,
    virtualColumnsLength: dataSource.virtualColumns?.length ?? 0,
    joinedTablesLength: dataSource.joinedTables?.length ?? 0,
    unionTablesLength: dataSource.unionTables?.length ?? 0,
  });
  
  // Invalidate all sheet caches on disconnect
  useEffect(() => {
    if (!isConnected) {
      sheetRenderCacheStore.invalidateAll();
    }
  }, [isConnected]);
  
  // --- Sheet management extracted to a dedicated hook ---
  const sheetManagement = useSheetManagement({
    addSheet,
    renameSheet,
    duplicateSheet,
    removeSheet,
    setActiveSheet,
    reorderTab,
    sheets: state.sheets,
    addDashboard,
    renameDashboard,
    removeDashboard,
    setActiveDashboard,
    dashboards: state.dashboards,
    navigate,
    isVisualizationPage,
  });

  // Destructure sheet management for use in JSX
  const {
    contextMenu,
    openSheetMenu,
    closeContextMenu: handleCloseContextMenu,
    renameDialog,
    newName,
    setNewName,
    closeRenameDialog,
    handleTabChange,
    handleAddSheet,
    handleAddDashboard,
    handleContextMenu,
    handleRenameClick,
    handleRenameConfirm,
    handleDuplicateClick,
    handleDeleteClick,
    getTabDragProps,
    getTabDragState,
  } = sheetManagement;
  
  // State for configuration restore
  const [pendingConfig, setPendingConfig] = useState<SavedConfiguration | null>(null);
  const [showConnectionRestore, setShowConnectionRestore] = useState(false);
  const [connectionMetadata, setConnectionMetadata] = useState<SavedConnectionMetadata | null>(null);
  const [databaseOverride, setDatabaseOverride] = useState<string | null>(null);
  
  // State for snapshot gallery
  const [showSnapshotGallery, setShowSnapshotGallery] = useState(false);
  const [showSaveAs, setShowSaveAs] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [addMenuAnchor, setAddMenuAnchor] = useState<HTMLElement | null>(null);

  // Identity of the snapshot open in the workspace, so "Save" can update it in
  // place instead of making the user re-pick it in the gallery.
  const currentSnapshot = useCurrentSnapshot();
  const { clear: clearCurrentSnapshot } = currentSnapshot;

  // Transient Save feedback (there is no app-wide toast host).
  const [saveStatus, setSaveStatus] = useState<{ severity: 'success' | 'error'; message: string } | null>(null);

  // Load snapshot from URL parameter on mount
  const snapshotLoadedRef = React.useRef(false);
  useEffect(() => {
    if (isAppConfigLoading) return;
    const snapshotId = searchParams.get('snapshot');
    if (snapshotId && !appConfig.snapshots.enabled) {
      setSearchParams({});
      return;
    }
    if (snapshotId && !snapshotLoadedRef.current) {
      snapshotLoadedRef.current = true;
      const databaseParam = searchParams.get('database');
      console.log('Loading snapshot from URL:', snapshotId);
      
      // Load the snapshot asynchronously
      (async () => {
        try {
          const snapshot = await apiService.loadSnapshot(snapshotId);
          if (snapshot.configuration) {
            const overrideResult = resolveSnapshotDatabaseOverride(
              snapshot.configuration,
              databaseParam,
            );
            if (!overrideResult.applied && overrideResult.reason) {
              alert(overrideResult.reason);
            }
            handleLoadConfiguration(snapshot.configuration, {
              databaseOverride: overrideResult.applied ? overrideResult.database : undefined,
              snapshotIdentity: {
                id: snapshot.id,
                name: snapshot.name,
                folder: snapshot.folder ?? '',
              },
            });
          }
        } catch (err) {
          console.error('Failed to load snapshot from URL:', err);
          alert('Failed to load shared configuration: ' + (err instanceof Error ? err.message : 'Snapshot not found'));
          // Clear the invalid snapshot parameter
          setSearchParams({});
        }
      })();
    }
  // REASON: snapshot URL is read once when config finishes loading; setSearchParams and handleLoadConfiguration are stable enough that re-running on their identity would re-trigger the dialog.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAppConfigLoading, appConfig.snapshots.enabled]);

  // Open a sample dataset from the URL (?demo=<id>) on mount; a snapshot link wins.
  const openSampleDataset = useOpenSampleDataset(
    (config, options) => handleLoadConfiguration(config, options),
  );
  const sampleOpenedRef = React.useRef(false);
  useEffect(() => {
    const sampleId = searchParams.get('demo');
    if (isAppConfigLoading || !sampleId || searchParams.get('snapshot') || sampleOpenedRef.current) return;
    sampleOpenedRef.current = true;
    // Replaced, so that Back does not return to a link that is already used up.
    setSearchParams({}, { replace: true });
    openSampleDataset(sampleId).catch((err) => {
      console.error('Failed to open sample dataset from URL:', err);
      alert('Failed to open the sample dataset: ' + (err instanceof Error ? err.message : 'Unknown error'));
    });
  // REASON: as for the snapshot above, the URL is read once when the config has loaded.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAppConfigLoading]);

  // Warn before an accidental page reload would lose work: either unsaved edits
  // to the open configuration, or an active connection that would be dropped.
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (currentSnapshot.isDirty || isConnected) {
        // Standard way to trigger the browser's "Leave site?" dialog
        e.preventDefault();
        // Chrome requires returnValue to be set (even if empty string)
        e.returnValue = '';
        // Some older browsers use the return value as the message
        return currentSnapshot.isDirty
          ? 'You have unsaved changes to this configuration. Are you sure you want to leave?'
          : 'You have an active connection. Are you sure you want to leave?';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isConnected, currentSnapshot.isDirty]);

  // Reset workspace on page load if not connected
  // This prevents stale visualization state from persisting after page reload
  const initialLoadRef = React.useRef(true);
  useEffect(() => {
    if (initialLoadRef.current) {
      initialLoadRef.current = false;
      // On initial load, if not connected, reset the workspace to clear stale state
      if (!isConnected) {
        resetWorkspace();
        clearCurrentSnapshot();
      }
    }
  }, [isConnected, resetWorkspace, clearCurrentSnapshot]);

  // Helper to get current configuration
  const getCurrentConfiguration = (): SavedConfiguration => {
    // Build hive partition info if connected to a hive_parquet source
    const hivePartitionInfo = connectionDetails?.type === 'hive_parquet' ? {
      loadedPartitions: Array.from(dataSource.loadedPartitions),
      primaryPartition: dataSource.selectedTable,
      unionPartitions: dataSource.unionTables.map(t => t.table_name),
    } : undefined;

    return exportConfiguration(
      state.sheets,
      state.activeSheetId,
      state.nextSheetNumber,
      connectionDetails,
      dataSource.selectedDatabase,
      dataSource.selectedTable,
      dataSource.unionTables,
      dataSource.virtualTable?.joined_tables,
      dataSource.virtualColumns,
      dataSource.virtualColumnFieldPreferences,
      dataSource.fieldDisplayAliases,
      hivePartitionInfo,
      dataSource.sessionFilterFields,
      dataSource.sessionAppliedFilterConfigurations,
      dataSource.customRelationships,
      state.dashboards,
      state.activeDashboardId,
    );
  };

  // getCurrentConfiguration closes over this render's state, so deferred
  // callers (timeouts, event listeners) must go through a ref or they would
  // read a stale configuration.
  const getConfigRef = React.useRef(getCurrentConfiguration);
  useEffect(() => {
    getConfigRef.current = getCurrentConfiguration;
  });

  // The configuration including edits the live sheets have not synced yet.
  // flushSync also runs the effect above, so the ref is current afterwards.
  const captureConfiguration = (): SavedConfiguration => {
    flushSync(() => sheetSyncBus.flush());
    return getConfigRef.current();
  };

  // Re-check for unsaved edits whenever anything the configuration captures
  // changes. A burst of sheet edits reaches state.sheets once, 300ms after the
  // last one (useSheetStateSync), so this is event-driven rather than polling.
  useEffect(() => {
    currentSnapshot.recomputeDirty(getConfigRef.current());
  // REASON: deps mirror the values getCurrentConfiguration reads; the function
  // itself is recreated every render and would make this run continuously.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state.sheets,
    state.activeSheetId,
    state.nextSheetNumber,
    state.dashboards,
    state.activeDashboardId,
    connectionDetails,
    dataSource.selectedDatabase,
    dataSource.selectedTable,
    dataSource.unionTables,
    dataSource.virtualTable,
    dataSource.virtualColumns,
    dataSource.virtualColumnFieldPreferences,
    dataSource.fieldDisplayAliases,
    dataSource.loadedPartitions,
    dataSource.sessionFilterFields,
    dataSource.sessionAppliedFilterConfigurations,
    dataSource.customRelationships,
    currentSnapshot.recomputeDirty,
  ]);

  // Save/Load Configuration Handlers
  const handleSaveConfiguration = async () => {
    try {
      // Note: measureGroupFields is now per-sheet (stored in each sheet's visualizationState)
      // so it's automatically saved via state.sheets
      const config = captureConfiguration();
      await saveConfigFile(withShapeSets(config));
    } catch (error) {
      console.error('Failed to save configuration:', error);
      alert('Failed to save configuration: ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  };

  // Update the open snapshot in place. With nothing open there is no name to
  // save under, so fall through to Save As rather than inventing one.
  const handleSaveSnapshot = async () => {
    if (!currentSnapshot.current) {
      setShowSaveAs(true);
      return;
    }
    try {
      await saveSnapshotInPlace();
    } catch (error) {
      console.error('Failed to save snapshot:', error);
      setSaveStatus({
        severity: 'error',
        message: 'Failed to save: ' + (error instanceof Error ? error.message : 'Unknown error'),
      });
    }
  };

  // Throws on failure so callers with their own error UI (the Share dialog) can show it.
  const saveSnapshotInPlace = async () => {
    if (!currentSnapshot.current) throw new Error('No snapshot is open');
    // Saved with its own map shapes; the unsaved-changes baseline stays without them.
    const config = captureConfiguration();
    const meta = await apiService.overwriteSnapshot(currentSnapshot.current.id, withShapeSets(config));
    currentSnapshot.adopt(meta);
    currentSnapshot.markSaved(config);
    setSaveStatus({ severity: 'success', message: `Saved "${meta.name}"` });
  };

  // Always creates a new snapshot, then continues working against that one.
  const handleSaveAs = async (name: string, folder: string) => {
    const config = captureConfiguration();
    const meta = await apiService.saveSnapshot(name, withShapeSets(config), folder || undefined);
    currentSnapshot.adopt(meta);
    currentSnapshot.markSaved(config);
    setSearchParams({ snapshot: meta.id });
    setSaveStatus({ severity: 'success', message: `Saved "${meta.name}"` });
  };

  const canSaveToServer = appConfig.snapshots.enabled && appConfig.snapshots.writable;
  const canShare = appConfig.snapshots.enabled && !appConfig.isDemoMode;
  // Carry a ?database= override into the share link only while the URL still
  // belongs to the open snapshot — Save As replaces the URL and drops it.
  const shareDatabaseOverride =
    currentSnapshot.current && searchParams.get('snapshot') === currentSnapshot.current.id
      ? searchParams.get('database')
      : null;

  // Ctrl/Cmd+S saves the open configuration. Registered here rather than
  // alongside the undo/redo shortcuts in VisualizationPage because the save
  // handlers live in this component and there is no context bridge between them.
  const handleSaveRef = React.useRef(handleSaveSnapshot);
  useEffect(() => {
    handleSaveRef.current = handleSaveSnapshot;
  });
  useEffect(() => {
    if (!canSaveToServer) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const modifierKey = isMac ? event.metaKey : event.ctrlKey;
      if (!modifierKey || event.key.toLowerCase() !== 's' || event.shiftKey || event.altKey) return;

      // Don't hijack the shortcut while the user is editing text.
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      // Suppress the browser's "Save Page As" dialog.
      event.preventDefault();
      handleSaveRef.current();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canSaveToServer]);

  // Handle loading from snapshot gallery
  const handleLoadFromGallery = (config: SavedConfiguration, meta?: SnapshotMetadata) => {
    handleLoadConfiguration(config, {
      snapshotIdentity: meta && { id: meta.id, name: meta.name, folder: meta.folder ?? '' },
    });
  };

  const handleLoadConfiguration = async (
    rawConfig: any,
    options?: {
      preserveConnection?: boolean;
      databaseOverride?: string;
      /**
       * Set when the config came from a named server snapshot, so Save can
       * update it in place. Omitted by file import and demo-dataset loads:
       * those leave the workspace untitled on purpose — a demo snapshot is a
       * shared template that Save must not overwrite for everyone.
       */
      snapshotIdentity?: CurrentSnapshotIdentity;
    },
  ) => {
    try {
      // Check if currently connected - warn user before proceeding
      if (isConnected && !options?.preserveConnection) {
        const confirmed = window.confirm(
          'You are currently connected to a data source. Loading this configuration will disconnect you first. Continue?'
        );
        if (!confirmed) {
          return; // User cancelled
        }
        
        // Disconnect from current connection
        try {
          await disconnect();
        } catch (err) {
          console.error('Failed to disconnect before loading configuration:', err);
          // Continue anyway - validation will handle errors
        }
      }
      
      // Validate the configuration
      const config = validateConfiguration(rawConfig);
      // Own map shapes first, so the restored maps find them. The reader is
      // loaded on demand, as the shapes dialog is.
      if (config.shapeSets?.length) {
        const { registerSavedShapeSets } = await import('./utils/shapeImport');
        registerSavedShapeSets(config.shapeSets);
      }
      setDatabaseOverride(options?.databaseOverride ?? null);

      // Past the cancel guard, so the workspace really is being replaced: take
      // on the new identity, or become untitled when there isn't one. The URL
      // follows the identity so sharing and reloading stay in agreement — it
      // must not move to a snapshot the user declined to load above.
      if (options?.snapshotIdentity) {
        currentSnapshot.adopt(options.snapshotIdentity);
        // Skipped when already on this snapshot, which keeps a ?database=
        // override intact on the shared-URL load path.
        if (searchParams.get('snapshot') !== options.snapshotIdentity.id) {
          setSearchParams({ snapshot: options.snapshotIdentity.id });
        }
      } else {
        currentSnapshot.clear();
        // Drop a stale ?snapshot= so a reload doesn't resurrect the old config.
        if (searchParams.get('snapshot')) setSearchParams({});
      }
      
      const sampleId = config.connection?.demo_dataset;
      if (sampleId && !options?.preserveConnection) {
        try {
          await connectDemoDataset(sampleId);
          restoreConfigurationState(config);
          return;
        } catch (err) {
          // This server does not have the sample: ask for the data below.
          console.warn('Could not reopen the sample dataset:', err);
        }
      }

      // If there's connection metadata, show the connection restore dialog
      if (config.connection && !options?.preserveConnection) {
        setPendingConfig(config);
        setConnectionMetadata(config.connection);
        setShowConnectionRestore(true);
      } else {
        // No connection, just restore sheets and data source selection
        restoreConfigurationState(config);
      }
    } catch (error) {
      console.error('Failed to load configuration:', error);
      alert('Failed to load configuration: ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  };

  const handleConnectionRestore = async (
    password: string,
    files?: File[],
    kaggleUsername?: string,
    kaggleApiKey?: string,
    clickHouseOverrides?: ClickHouseOverrides,
    hivePartitionFiles?: Map<string, File[]>,
    hiveFileStructure?: string[],
    restoreOptions?: ConnectionRestoreOptions,
  ) => {
    if (!connectionMetadata || !pendingConfig) return;

    try {
      if (connectionMetadata.type === 'hive_parquet') {
        // Hive Parquet: two-phase connection restore
        // Use the fresh file structure from the folder picker (paths may differ from saved snapshot)
        const details = reconstructConnectionDetails(connectionMetadata);
        if (hiveFileStructure && hiveFileStructure.length > 0) {
          details.hive_file_structure = hiveFileStructure;
        }
        await connect(details); // Phase 1: connect with hive_file_structure

        // Phase 2: Load partitions with user-provided files
        if (hivePartitionFiles && connectionMetadata.hive_loaded_partitions) {
          const primaryPartition = connectionMetadata.hive_primary_partition;
          const unionPartitions = connectionMetadata.hive_union_partitions || [];

          // Load primary partition first
          if (primaryPartition) {
            const primaryFiles = hivePartitionFiles.get(primaryPartition);
            if (primaryFiles && primaryFiles.length > 0) {
              await loadHivePartition(primaryPartition, true, primaryFiles);
            }
          }

          // Load union partitions
          for (const unionPartition of unionPartitions) {
            const unionFiles = hivePartitionFiles.get(unionPartition);
            if (unionFiles && unionFiles.length > 0) {
              await loadHivePartition(unionPartition, false, unionFiles);
            }
          }
        }

        setShowConnectionRestore(false);
        restoreConfigurationState(pendingConfig);

        if (!isVisualizationPage) {
          navigate('/visualize');
        }
      } else {
        // Existing flow for CSV, ClickHouse, Kaggle
        const details = reconstructConnectionDetails(
          connectionMetadata,
          password,
          kaggleUsername,
          kaggleApiKey,
          clickHouseOverrides,
          restoreOptions?.influxDb
        );

        // Attempt to connect (pass files array for multi-file support)
        await connect(details, files);

        // If connection successful, restore the rest of the configuration
        setShowConnectionRestore(false);
        const influxChange = connectionMetadata.type === 'influxdb'
          ? describeInfluxRestoreChange(connectionMetadata, restoreOptions?.influxDb)
          : undefined;
        const swapDatabase =
          restoreOptions?.swapSameSchema && connectionMetadata.type === 'clickhouse'
            ? (clickHouseOverrides?.database || connectionMetadata.database || '')
            : influxChange?.swapDatabase;
        restoreConfigurationState(pendingConfig, {
          swapDatabase: swapDatabase || undefined,
          requestSchemaCheck: restoreOptions?.swapSameSchema || influxChange?.changed,
        });

        // Navigate to visualization page if not already there
        if (!isVisualizationPage) {
          navigate('/visualize');
        }
      }
    } catch (error) {
      // Error is handled by the ConnectionRestoreDialog
      throw error;
    }
  };

  const handleConnectionRestoreCancel = () => {
    setShowConnectionRestore(false);
    setPendingConfig(null);
    setConnectionMetadata(null);
    setDatabaseOverride(null);
  };

  const handleConnectionRestoreSkip = () => {
    if (pendingConfig) {
      setShowConnectionRestore(false);
      setDatabaseOverride(null);
      restoreConfigurationState(pendingConfig);
    }
  };

  /** Restores what hangs off the saved primary table: aliases, unions, joins and relationships. */
  const restoreTableLinks = (
    saved: NonNullable<SavedConfiguration['dataSource']>,
    unionTables: Array<{ database: string; table_name: string }> | undefined,
  ) => {
    if (saved.fieldDisplayAliases) {
      Object.entries(saved.fieldDisplayAliases).forEach(([columnName, alias]) => {
        setFieldAlias(columnName, alias);
      });
    }
    if (unionTables && unionTables.length > 0) {
      setUnionTables(unionTables);
    }
    if (saved.joinedTables && saved.joinedTables.length > 0) {
      // Restore joinedTables string[] so useEffect sees them as joined
      setJoinedTables(saved.joinedTables.map((jt) => jt.table_name));
      // Recreate the virtual table: join mode, or a union whose tables repeat the joins
      const repeatedInUnion = !!unionTables?.length && joinsApplyToUnion(saved.selectedTable, unionTables);
      setVirtualTable({
        primary_table: saved.selectedTable,
        mode: repeatedInUnion ? 'union' : 'join',
        joined_tables: saved.joinedTables,
        union_tables: repeatedInUnion ? unionTables : [],
      });
    }
    // Restore custom relationships if present (manual FK mode)
    if (saved.customRelationships) {
      setCustomRelationships(saved.customRelationships);
    }
  };

  const restoreConfigurationState = (
    config: SavedConfiguration,
    options?: { swapDatabase?: string; requestSchemaCheck?: boolean },
  ) => {
    try {
      if (options?.requestSchemaCheck) {
        schemaCheckBus.requestAfterLoad();
      }
      // Restore sheets. Flush first: a sync still pending could otherwise write
      // the old state into a loaded sheet with the same id.
      sheetSyncBus.flush();
      sheetDispatch({ type: 'LOAD_SHEETS', payload: config.sheets });
      
      // Restore active sheet if specified
      if (config.activeSheetId) {
        setActiveSheet(config.activeSheetId);
      }

      // Restore dashboards (none in files before 1.1.0); opens the saved one if it was active
      sheetDispatch({
        type: 'LOAD_DASHBOARDS',
        payload: { dashboards: config.dashboards ?? [], activeDashboardId: config.activeDashboardId },
      });

      // Restore session (global) filters if present
      if (config.sessionFilters && config.sessionFilters.fields.length > 0) {
        restoreSessionFilters(config.sessionFilters.fields, config.sessionFilters.configurations);
      }
      
      // Navigate to visualization page first if we have sheets
      // This ensures the visualization page hooks are mounted before we restore data source
      if (config.sheets.length > 0 && !isVisualizationPage) {
        navigate('/visualize');
      }
      
      // Restore data source selection after navigation
      // Give React time to mount the visualization page and its hooks
      // Note: Use config.connection.type instead of connectionDetails?.type because
      // connectionDetails state might not be updated yet (React batches state updates)
      const connectionType = config.connection?.type;
      
      if (config.dataSource && connectionType !== 'csv' && connectionType !== 'hive_parquet') {
        // For ClickHouse/Kaggle: restore database and table selection
        // Use requestAnimationFrame to wait for next render cycle
        requestAnimationFrame(() => {
          setTimeout(() => {
            
            // Clear metadata arrays first to ensure useEffects trigger fetches
            setDatabases([]);
            setTables([]);
            setAvailableFields([]);
            
            // Then set the restored database and table
            // The useEffects in useVisualizationState will detect these changes
            // and fetch the appropriate metadata (databases -> tables -> columns)
            const savedDatabase = config.dataSource!.selectedDatabase;
            const targetDatabase = options?.swapDatabase || savedDatabase;

            if (targetDatabase) {
              setSelectedDatabase(targetDatabase);
            }
            if (config.dataSource!.selectedTable) {
              setSelectedTable(config.dataSource!.selectedTable);
            }
            if (config.dataSource!.virtualColumns) {
              setVirtualColumns(config.dataSource!.virtualColumns);
            } else {
              setVirtualColumns([]);
            }
            if (config.dataSource!.virtualColumnFieldPreferences) {
              setVirtualColumnFieldPreferences(config.dataSource!.virtualColumnFieldPreferences);
            } else {
              setVirtualColumnFieldPreferences({});
            }
            const savedUnions = config.dataSource!.unionTables;
            restoreTableLinks(
              config.dataSource!,
              options?.swapDatabase && savedUnions
                ? rewriteUnionTablesForDatabase(savedUnions, savedDatabase, options.swapDatabase)
                : savedUnions,
            );
            // Note: measureGroupFields is now per-sheet, restored via sheet state above
          }, 0);
        });
      }
      if (config.dataSource && connectionType === 'csv') {
        setVirtualColumns(config.dataSource.virtualColumns ?? []);
        setVirtualColumnFieldPreferences(config.dataSource.virtualColumnFieldPreferences ?? {});
        const saved = config.dataSource;
        // File tables are named after the file (or its parts): restore the
        // selection only where the uploaded files still provide the saved
        // table. Otherwise a lone table is selected as on any connect.
        if (saved.selectedTable) {
          apiService
            .listTables('')
            .then((response: { tables?: Array<{ name: string }> }) => {
              if ((response.tables || []).some((t) => t.name === saved.selectedTable)) {
                setSelectedTable(saved.selectedTable);
                restoreTableLinks(saved, saved.unionTables);
              } else if (options?.requestSchemaCheck) {
                setSelectedTable(saved.selectedTable);
              }
            })
            .catch((err: unknown) => console.warn('Could not restore the table selection:', err));
        }
        // Note: measureGroupFields is now per-sheet, restored via sheet state above
      }

      if (config.dataSource && connectionType === 'hive_parquet') {
        // For Hive Parquet: partition loading in handleConnectionRestore already set
        // selectedTable, availableFields, and unionTables. Just restore virtual columns/preferences.
        setVirtualColumns(config.dataSource.virtualColumns ?? []);
        setVirtualColumnFieldPreferences(config.dataSource.virtualColumnFieldPreferences ?? {});
        if (config.dataSource.fieldDisplayAliases) {
          Object.entries(config.dataSource.fieldDisplayAliases).forEach(([columnName, alias]) => {
            setFieldAlias(columnName, alias);
          });
        }
      }
      
      setPendingConfig(null);
      setConnectionMetadata(null);
      setDatabaseOverride(null);

      // Capture the dirty baseline only once the restored state has settled.
      // Visualization state reaches state.sheets via a 300ms debounce (see
      // useSheetStateSync), so measuring now would read the *previous*
      // config and show a freshly loaded snapshot as already modified.
      window.setTimeout(() => {
        currentSnapshot.markSaved(captureConfiguration());
      }, 600);
    } catch (error) {
      console.error('Failed to restore configuration state:', error);
      alert('Failed to restore configuration: ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  };

  // Determine current tab value: an open dashboard is shown instead of the active sheet
  const currentTab = isDataSourcePage ? 'datasources' : (state.activeDashboardId ?? state.activeSheetId);
  const activeSheet = state.sheets.find((sheet) => sheet.id === state.activeSheetId) ?? null;
  const activeDashboard = state.dashboards.find((dashboard) => dashboard.id === state.activeDashboardId) ?? null;
  const activeTab = activeDashboard
    ? { id: activeDashboard.id, name: activeDashboard.name, kind: 'dashboard' as const }
    : activeSheet && { id: activeSheet.id, name: activeSheet.name, kind: 'sheet' as const };
  // Kept while the menu fades out, after contextMenu is already null.
  const contextMenuKindRef = React.useRef<'sheet' | 'dashboard'>('sheet');
  if (contextMenu) contextMenuKindRef.current = contextMenu.kind;
  const contextMenuKind = contextMenuKindRef.current;

  const tabMenuProps = (tabId: string, kind: 'sheet' | 'dashboard') => ({
    onContextMenu: (event: React.MouseEvent) => handleContextMenu(event, tabId, kind),
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        openSheetMenu(tabId, rect.left, rect.bottom, kind);
      }
    },
  });
  const tabSx = {
    '&.Mui-selected': {
      fontWeight: 600,
    },
    textTransform: 'none',
  } as const;
  // Reorderable tab: drag handlers plus dim-while-dragging and a drop-edge marker.
  const reorderableTabProps = (tabId: string, kind: 'sheet' | 'dashboard') => {
    const { dragging, dropSide } = getTabDragState(tabId, kind);
    return {
      ...tabMenuProps(tabId, kind),
      ...getTabDragProps(tabId, kind),
      sx: {
        ...tabSx,
        opacity: dragging ? 0.4 : 1,
        ...(dropSide && {
          boxShadow: (theme: Theme) =>
            `inset ${dropSide === 'left' ? '' : '-'}3px 0 0 ${theme.palette.secondary.main}`,
        }),
      },
    };
  };

  const fileMenu = (
    <SaveLoadMenu
      onExportFile={handleSaveConfiguration}
      onLoad={handleLoadConfiguration}
      onOpenGallery={appConfig.snapshots.enabled ? () => setShowSnapshotGallery(true) : undefined}
      onSave={canSaveToServer ? handleSaveSnapshot : undefined}
      onSaveAs={canSaveToServer ? () => setShowSaveAs(true) : undefined}
      onShare={canShare ? () => setShowShare(true) : undefined}
      serverStorageReadable={!appConfig.isDemoMode}
      serverStorageWritable={appConfig.snapshots.writable}
    />
  );

  return (
    <div className="App">
      {isPortrait && <TabletRotateOverlay />}
      {/* Main content area, with the Help panel beside it */}
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex', position: 'relative' }}>
        <Box sx={{ flex: 1, minWidth: 0, overflow: 'auto' }}>
          <Suspense fallback={null}>
            <Routes>
              <Route path="/" element={<DataSourceSelectionPage onLoadConfiguration={handleLoadConfiguration} onOpenGallery={appConfig.snapshots.enabled ? () => setShowSnapshotGallery(true) : undefined} />} />
              <Route
                path="/visualize"
                element={
                  !isConnected
                    ? <Navigate to="/" replace />
                    : activeDashboard
                      ? <DashboardPage dashboard={activeDashboard} fileMenu={fileMenu} />
                      : <VisualizationPage fileMenu={fileMenu} />
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </Box>
        <HelpPanel />
      </Box>

      {/* Bottom tabs - Data Sources + Sheet Tabs */}
      <Box
        className="sheet-tab-bar"
        sx={{ 
        borderTop: 1, 
        borderColor: 'divider', 
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        bgcolor: 'background.paper'
      }}>
        <Tabs
          value={currentTab}
          onChange={handleTabChange}
          variant="scrollable"
          scrollButtons="auto"
          indicatorColor="secondary"
          textColor="secondary"
          aria-label="Data Slicer navigation"
          className="compact-tabs"
          sx={{ flexGrow: 0 }}
        >
          <Tab label="Data Sources" value="datasources" sx={{ textTransform: 'none' }} />
          {state.sheets.map((sheet) => (
            <Tab
              key={sheet.id}
              value={sheet.id}
              label={sheet.name}
              {...reorderableTabProps(sheet.id, 'sheet')}
            />
          ))}
          {state.dashboards.map((dashboard) => (
            <Tab
              key={dashboard.id}
              value={dashboard.id}
              label={dashboard.name}
              icon={<SpaceDashboardIcon fontSize="small" />}
              iconPosition="start"
              {...reorderableTabProps(dashboard.id, 'dashboard')}
            />
          ))}
        </Tabs>
        {activeTab && currentTab !== 'datasources' && (
          <Tooltip title={`${activeTab.kind === 'dashboard' ? 'Dashboard' : 'Sheet'} actions for ${activeTab.name}`}>
            <IconButton
              aria-label={`${activeTab.kind === 'dashboard' ? 'Dashboard' : 'Sheet'} actions for ${activeTab.name}`}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                openSheetMenu(activeTab.id, rect.left, rect.bottom, activeTab.kind);
              }}
              size="small"
              sx={{ ml: 0.5 }}
            >
              <MoreVertIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title="Add sheet or dashboard">
          <IconButton 
            aria-label="Add sheet or dashboard"
            onClick={(event) => setAddMenuAnchor(event.currentTarget)}
            size="small" 
            sx={{ 
              ml: 0.5,
              minWidth: 40,
              height: 40,
              borderRadius: 1,
            }}
            color="primary"
          >
            <AddIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ml: 'auto', pr: 2 }}>
          <ThemeModeToggle />
          {currentSnapshot.current && (
            <Tooltip title={currentSnapshot.isDirty ? 'Unsaved changes' : 'Saved configuration'}>
              <Typography
                variant="caption"
                noWrap
                sx={{ maxWidth: 260, color: 'text.secondary' }}
              >
                {currentSnapshot.isDirty ? '• ' : ''}
                {currentSnapshot.current.folder
                  ? `${currentSnapshot.current.folder} / ${currentSnapshot.current.name}`
                  : currentSnapshot.current.name}
              </Typography>
            </Tooltip>
          )}
          {currentSnapshot.current && canShare && (
            <Tooltip title="Share">
              <IconButton aria-label="Share" size="small" onClick={() => setShowShare(true)}>
                <ShareIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      </Box>

      {/* Context Menu */}
      <Menu
        open={contextMenu !== null}
        onClose={handleCloseContextMenu}
        anchorReference="anchorPosition"
        anchorPosition={
          contextMenu !== null
            ? { top: contextMenu.mouseY, left: contextMenu.mouseX }
            : undefined
        }
      >
        <MenuItem onClick={handleRenameClick}>Rename</MenuItem>
        {contextMenuKind === 'sheet' && (
          <MenuItem onClick={handleDuplicateClick}>Duplicate</MenuItem>
        )}
        {contextMenuKind === 'sheet' ? (
          <MenuItem
            onClick={handleDeleteClick}
            disabled={state.sheets.length === 1}
          >
            Delete {state.sheets.length === 1 && '(Last sheet)'}
          </MenuItem>
        ) : (
          <MenuItem onClick={handleDeleteClick}>Delete</MenuItem>
        )}
      </Menu>

      {/* Add menu */}
      <Menu
        open={addMenuAnchor !== null}
        anchorEl={addMenuAnchor}
        onClose={() => setAddMenuAnchor(null)}
      >
        <MenuItem
          onClick={(event) => {
            setAddMenuAnchor(null);
            handleAddSheet(event);
          }}
        >
          New sheet
        </MenuItem>
        <MenuItem
          onClick={(event) => {
            setAddMenuAnchor(null);
            handleAddDashboard(event);
          }}
        >
          New dashboard
        </MenuItem>
      </Menu>

      {/* Rename Dialog */}
      <Dialog 
        open={renameDialog.open} 
        onClose={closeRenameDialog}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>{renameDialog.kind === 'dashboard' ? 'Rename Dashboard' : 'Rename Sheet'}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label={renameDialog.kind === 'dashboard' ? 'Dashboard Name' : 'Sheet Name'}
            fullWidth
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyPress={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleRenameConfirm();
              }
            }}
            placeholder={renameDialog.kind === 'dashboard' ? 'Enter dashboard name' : 'Enter sheet name'}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={closeRenameDialog}>
            Cancel
          </Button>
          <Button 
            onClick={handleRenameConfirm} 
            variant="contained"
            disabled={!newName.trim()}
          >
            Rename
          </Button>
        </DialogActions>
      </Dialog>

      {/* Connection Restore Dialog */}
      <ConnectionRestoreDialog
        open={showConnectionRestore}
        connectionMetadata={connectionMetadata}
        databaseOverride={databaseOverride}
        onConnect={handleConnectionRestore}
        onCancel={handleConnectionRestoreCancel}
        onSkip={handleConnectionRestoreSkip}
      />

      {/* Snapshot Gallery Dialog */}
      <SnapshotGalleryDialog
        open={showSnapshotGallery}
        onClose={() => setShowSnapshotGallery(false)}
        onLoad={handleLoadFromGallery}
        getCurrentConfiguration={() => withShapeSets(captureConfiguration())}
        onSaveAsNew={handleSaveAs}
        currentSnapshotId={currentSnapshot.current?.id}
        readOnly={!appConfig.snapshots.writable}
      />

      <SnapshotSaveAsDialog
        open={showSaveAs}
        onClose={() => setShowSaveAs(false)}
        onSave={handleSaveAs}
        initialName={currentSnapshot.current?.name ?? ''}
        initialFolder={currentSnapshot.current?.folder ?? ''}
      />

      {/* "Save as snapshot…" opens Save As on top of this dialog; once the new
          snapshot is adopted this re-renders with the link. */}
      <ShareSnapshotDialog
        open={showShare}
        onClose={() => setShowShare(false)}
        snapshot={currentSnapshot.current}
        isDirty={currentSnapshot.isDirty}
        canSave={canSaveToServer}
        databaseOverride={shareDatabaseOverride}
        onSave={saveSnapshotInPlace}
        onSaveAs={() => setShowSaveAs(true)}
      />

      <Snackbar
        open={Boolean(saveStatus)}
        autoHideDuration={2000}
        onClose={() => setSaveStatus(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {saveStatus ? (
          <Alert severity={saveStatus.severity} variant="filled" onClose={() => setSaveStatus(null)}>
            {saveStatus.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </div>
  );
}

function App() {
  // Note: DataSourceProvider is now at the root level in index.tsx
  // This ensures ConnectionContext can access DataSourceContext
  return (
    <Router>
      <SheetProvider>
        <AppContent />
      </SheetProvider>
    </Router>
  );
}

export default App;
