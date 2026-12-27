// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useQueryExecution Hook
 * 
 * Thin coordinator that composes query building and execution hooks.
 * Responsibilities:
 * - Initialize DuckDB WASM when the sheet runs in local mode
 * - Coordinate version tracking and execution triggers
 * - Handle unpivot detection
 * - Check sheet render cache before executing queries
 * 
 * Query building is delegated to useQueryBuilder.
 * Query execution is delegated to useQueryExecutor.
 */

import { useMemo, useRef, useEffect, useState } from 'react';
import { useVisualizationContext } from '../../../../contexts/VisualizationContext';
import { useBoundSheet } from '../../../../hooks/useBoundSheet';
import { QueryDescription, Field, OptimizationHints, VirtualTableDefinition, VirtualColumnDefinition, QueryOptimizationSettings, Channels } from '../../../../types';
import { useConnection } from '../../../../contexts/ConnectionContext';
import { requiresUnpivoting } from '../../../../queryBuilder/syntheticQueryBuilder';
import { useDataSource } from '../../../../contexts/DataSourceContext';
import { createMembersFromAllMeasures, isMeasureNamesField, isMeasureValuesField } from '../../../../utils/syntheticFields';
import { duckdbService } from '../../../../services/duckdbService';
import { QueryDecision } from '../../../../services/queryDecisionEngine';
import { useQueryBuilder } from './useQueryBuilder';
import { useQueryExecutor } from './useQueryExecutor';
import { sheetRenderCacheStore } from '../../../../stores';
import { computeFullConfigHash } from '../../../../utils/sheetConfigHash';
import { createQueryAffectingConfig } from '../../../../utils/queryAffectingConfig';
import { ENCODING_FIELDS, encodingFieldsFromChannels } from '../../../../utils/encodingFields';
import { ViewSpec } from '../../../../viewPlanner';
import { devLog } from '../../../../utils/devLog';
import type { ViewportController } from '../../ChartGrid/viewport/viewportController';

export interface UseQueryExecutionProps {
  selectedTable: string | null;
  selectedDatabase: string | null;
  xAxisFields: Field[];
  yAxisFields: Field[];
  channels: Channels;
  filterConfigurations: Record<string, any>;
  virtualTable?: VirtualTableDefinition | null;
  virtualColumns?: VirtualColumnDefinition[];
  additionalColorFields?: Field[];
  additionalSizeFields?: Field[];
  additionalLabelFields?: Field[];
  optimizationSettings?: QueryOptimizationSettings;
  /** Pan/zoom state: a zoomed-in binned map re-queries finer bins for its view. */
  viewportController?: ViewportController;
}

export interface UseQueryExecutionReturn {
  queryDescription: QueryDescription | null;
  optimizationHints: OptimizationHints | null;
  /** Canonical internal description of the planned view. */
  viewSpec: ViewSpec | null;
  /** Last query decision from the decision engine */
  lastQueryDecision: QueryDecision | null;
  /** An overlay needs the rows that occur several times. */
  overlaysNeedAllRows: boolean;
}

/**
 * Initialize DuckDB WASM service once a sheet runs in local mode. Sheets that
 * send every query to the backend (the default, and all dashboard tiles) never
 * download or start it.
 * Extracted as a simple effect to keep the main hook clean.
 */
function useDuckDBInit(localMode: boolean): void {
  useEffect(() => {
    if (!localMode) return;
    const initDuckDB = async () => {
      if (!duckdbService.isReady && !duckdbService.isInitializing) {
        try {
          devLog('🦆 Initializing DuckDB WASM for local data caching...');
          await duckdbService.initialize();
          devLog('✅ DuckDB WASM ready for local caching');
        } catch (error) {
          console.warn('⚠️ DuckDB WASM initialization failed, local caching disabled:', error);
        }
      }
    };
    initDuckDB();
  }, [localMode]);
}

/** 2 with MeasureValues on an axis, 1 with only MeasureNames, else 0. */
function syntheticPlacement(axisFields: Field[]): 0 | 1 | 2 {
  if (axisFields.some(isMeasureValuesField)) return 2;
  return axisFields.some(isMeasureNamesField) ? 1 : 0;
}

/**
 * Main query execution hook - coordinates building and executing queries.
 */
export const useQueryExecution = ({
  selectedTable,
  selectedDatabase,
  xAxisFields,
  yAxisFields,
  channels,
  filterConfigurations,
  virtualTable = null,
  virtualColumns = [],
  additionalColorFields = [],
  additionalSizeFields = [],
  additionalLabelFields = [],
  optimizationSettings,
  viewportController,
}: UseQueryExecutionProps): UseQueryExecutionReturn => {
  const encodingFields = useMemo(
    () => encodingFieldsFromChannels(channels),
    // REASON: deps come from the encoding registry so the object's identity only
    // changes when an encoding field does, not on scheme/size/label tweaks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    ENCODING_FIELDS.map((entry) => channels[entry.channel].field),
  );
  const labelFields = channels.label.fields;
  const tooltipFields = channels.tooltip.fields;

  const { connectionDetails } = useConnection();
  const { dataSource } = useDataSource();
  const { state: vizState, dispatch, startOperation, completeOperation } = useVisualizationContext();
  const { sheetId } = useBoundSheet();

  // Track query version for deduplication.
  // Initialize to the CURRENT queryVersion (not null) so that snapshot-restored sheets
  // (which start with queryVersion = N > 0) don't fire immediately on mount before the
  // UNION virtual table is set up.  Explicit increments (FORCE_QUERY_REFRESH,
  // TABLE_JOINS_UNIONS_MODIFIED) will still trigger execution.
  const queryVersion: number = vizState.queryVersion;
  const lastExecutedVersionRef = useRef<number>(queryVersion);

  // Bumped whenever a query settles (success or error). Including it in the
  // execution effect's deps lets the effect re-evaluate after a query finishes,
  // so a queryVersion advance that arrived while a query was in flight (e.g.
  // rapid FORCE_QUERY_REFRESH + TABLE_JOINS_UNIONS_MODIFIED bumps during a
  // snapshot restore) is picked up instead of being silently dropped.
  const [querySettledTick, setQuerySettledTick] = useState(0);
  
  // Track if we restored from cache on mount
  const cacheRestoredRef = useRef(false);
  const mountCheckedRef = useRef(false);

  // Initialize DuckDB WASM (same condition as the executor's local path)
  useDuckDBInit(!optimizationSettings?.forceRemote);

  // Check for cached data on mount (before first query)
  useEffect(() => {
    if (mountCheckedRef.current) return;
    mountCheckedRef.current = true;
    
    if (!sheetId) return;
    
    // Compute config hash for current state
    const configHash = computeFullConfigHash({
      ...createQueryAffectingConfig({
        xAxisFields,
        yAxisFields,
        appliedFilterConfigurations: filterConfigurations,
        ...encodingFields,
        labelFields,
        tooltipFields,
        measureGroup: vizState.measureGroup,
      }),
      // Note: We only check query-affecting config for cache validation
    });
    
    const cached = sheetRenderCacheStore.getCache(sheetId, configHash);
    
    if (cached) {
      if (process.env.NODE_ENV === 'development') {
        devLog('[useQueryExecution] 🎯 Cache hit on mount! Restoring queryResult', {
          sheetId,
          rowCount: cached.queryResult.rows?.length ?? 0,
        });
      }
      
      // Mark that we restored from cache
      cacheRestoredRef.current = true;
      
      // Restore the cached query result
      dispatch({ type: 'RESTORE_CACHED_QUERY_RESULT', payload: cached.queryResult });
      
      // Set last executed version to current to prevent immediate re-query
      lastExecutedVersionRef.current = queryVersion;
    } else {
      if (process.env.NODE_ENV === 'development') {
        devLog('[useQueryExecution] Cache miss on mount - will execute query');
      }
    }
  // REASON: mount-only cache-restore; intentionally has no deps so it cannot re-run.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only run once on mount

  // Build query description and optimization hints
  const { queryDescription, optimizationHints, viewSpec, queryPending, mapRegionKey, overlaysNeedAllRows } = useQueryBuilder({
    selectedTable,
    selectedDatabase,
    xAxisFields,
    yAxisFields,
    encodingFields,
    filterConfigurations,
    labelFields,
    tooltipFields,
    virtualTable,
    virtualColumns,
    additionalColorFields,
    additionalSizeFields,
    additionalLabelFields,
    measureGroupMembers: vizState.measureGroup.members,
    measureValuesSourceFields: vizState.measureValuesSourceFields,
    fieldOverrides: vizState.fieldOverrides,
    independentDomains: vizState.independentDomains,
    connectionType: connectionDetails?.type,
    optimizationSettings,
    globalChartType: vizState.globalChartType ?? undefined,
    distributionVariant: vizState.chartTypeParams.distribution.variant,
    lineVariant: vizState.chartTypeParams.line.variant,
    lineColorMode: vizState.chartTypeParams.line.colorMode,
    overlays: vizState.overlays,
    mapParams: vizState.chartTypeParams.map,
    viewportController,
  });

  // A map's region fills query Regions and Fill by themselves (viewSpec.mapRegionLayer):
  // the points query neither samples by nor remaps them. Only that layer queries Fill by.
  const hasMapRegionLayer = !!viewSpec?.mapRegionLayer;
  const executorEncodingFields = useMemo(
    () => (hasMapRegionLayer
      ? { ...encodingFields, regionField: null, regionFillField: null }
      : { ...encodingFields, regionFillField: null }),
    [encodingFields, hasMapRegionLayer],
  );

  // A map's bins can change without a queryVersion bump (zooming past a width
  // step, or out of the queried region): that also runs the query.
  const lastExecutedMapRegionKeyRef = useRef<string>(mapRegionKey);
  // So can an overlay that needs every row, or stops needing them.
  const lastExecutedAllRowsRef = useRef<boolean>(overlaysNeedAllRows);

  // Get query executor
  const { executeQuery, lastQueryDecision, queryInProgressRef } = useQueryExecutor({
    selectedTable,
    selectedDatabase,
    xAxisFields,
    yAxisFields,
    encodingFields: executorEncodingFields,
    filterConfigurations,
    appliedFilterConfigurations: filterConfigurations,
    labelFields,
    tooltipFields,
    virtualTable,
    virtualColumns,
    availableFields: dataSource.availableFields,
    measureGroupMembers: vizState.measureGroup.members,
    mapRegionActive: mapRegionKey !== '',
    optimizationHints,
    optimizationSettings,
    distributionVariant: vizState.chartTypeParams.distribution.variant,
    globalChartType: vizState.globalChartType,
    lineColorMode: vizState.chartTypeParams.line.colorMode,
    dispatch,
    startOperation,
    completeOperation,
    onQuerySettled: () => setQuerySettledTick((tick) => tick + 1),
  });

  // An empty measure group is filled only when a synthetic field was just
  // placed: one that is empty while the field stays placed was emptied by the user,
  // and undo/redo restores the group itself.
  const placementRef = useRef(syntheticPlacement([...xAxisFields, ...yAxisFields]));
  const fillMeasureGroupRef = useRef(false);

  // Effect to handle query execution when version changes
  useEffect(() => {
    const placement = syntheticPlacement([...xAxisFields, ...yAxisFields]);
    const restored = queryVersion === vizState.restoredQueryVersion;
    if (placement > placementRef.current && !restored) fillMeasureGroupRef.current = true;
    if (placement === 0) fillMeasureGroupRef.current = false;
    placementRef.current = placement;

    if (queryInProgressRef.current) return;
    // Waiting for a binned map's bin width: keep the shown result, and run
    // this queryVersion once the query description is complete.
    if (queryPending) return;

    // Check if unpivoting is required
    const needsUnpivot = requiresUnpivoting([...xAxisFields, ...yAxisFields]);

    // For unpivot queries, we don't need queryDescription
    if (!needsUnpivot && !queryDescription) {
      dispatch({ type: 'SET_QUERY_RESULT', payload: null });
      dispatch({ type: 'SET_QUERY_ERROR', payload: null });
      return;
    }

    // Only execute when queryVersion advances, a zoomed map's bins changed, or
    // overlays need other rows
    const previousVersion = lastExecutedVersionRef.current;
    const mapRegionChanged = lastExecutedMapRegionKeyRef.current !== mapRegionKey;
    const neededRowsChanged = lastExecutedAllRowsRef.current !== overlaysNeedAllRows;
    if (previousVersion === queryVersion && !mapRegionChanged && !neededRowsChanged) {
      return;
    }
    // Update refs BEFORE async call to prevent double execution in Strict Mode
    lastExecutedVersionRef.current = queryVersion;
    lastExecutedMapRegionKeyRef.current = mapRegionKey;
    lastExecutedAllRowsRef.current = overlaysNeedAllRows;

    if (needsUnpivot) {
      // Tableau semantics: dropping MeasureValues with an empty group pulls in all measures.
      // Members (not availableFields lookups) are the override identity, so pass them through.
      let members = vizState.measureGroup.members;
      if (members.length === 0 && fillMeasureGroupRef.current) {
        members = createMembersFromAllMeasures(dataSource.availableFields);
        dispatch({ type: 'POPULATE_MEASURE_GROUP', payload: members });
      }
      if (members.length > 0) fillMeasureGroupRef.current = false;
      dispatch({ type: 'SET_MEASURE_VALUES_SOURCE_FIELDS', payload: members });

      // Execute unpivot query
      executeQuery(null as any, true, members);
    } else {
      // Clear source measures when not using unpivot
      dispatch({ type: 'SET_MEASURE_VALUES_SOURCE_FIELDS', payload: [] });

      if (queryDescription) {
        executeQuery(queryDescription, false);
      }
    }
    // REASON: queryVersion is the canonical trigger; other listed deps are read for branching only. Adding executeQuery / dispatch / vizState would cause execution storms.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryVersion, connectionDetails, queryDescription, xAxisFields, yAxisFields, querySettledTick, queryPending, mapRegionKey, overlaysNeedAllRows]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // Don't abort queries - let them complete to avoid concurrent query issues
      queryInProgressRef.current = false;
    };
  }, [queryInProgressRef]);

  return {
    queryDescription,
    optimizationHints,
    viewSpec,
    lastQueryDecision,
    overlaysNeedAllRows,
  };
};
