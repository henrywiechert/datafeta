// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useQueryExecutor Hook
 * 
 * Responsible for executing queries, including:
 * - Point budget computation
 * - Filter tier splitting
 * - Raw slice query building
 * - Orchestrator invocation
 * - Result validation and dispatch
 * - Error handling
 * 
 * Extracted from useQueryExecution for separation of concerns.
 */

import { useCallback, useEffect, useRef } from 'react';
import { apiService } from '../../../../apiService';
import { isCancelled } from '../../../../services/api/apiClient';
import { buildRawQuery } from '../../../../queryBuilder/queryBuilder';
import { buildUnpivotedQuery } from '../../../../queryBuilder/syntheticQueryBuilder';
import { QueryDescription, Field, OptimizationHints, VirtualTableDefinition, VirtualColumnDefinition, QueryOptimizationSettings, DistributionVariant, UserChartType, LineColorMode } from '../../../../types';
import { logOperationTiming } from '../utils';
import { duckdbService } from '../../../../services/duckdbService';
import { queryDecisionEngine, QueryDecision } from '../../../../services/queryDecisionEngine';
import { filterTierManager } from '../../../../services/filterTierManager';
import { queryExecutionOrchestrator } from '../../../../services/queryExecutionOrchestrator';
import { devLog } from '../../../../utils/devLog';
import {
  buildFieldsForResultRemapping,
  getQueryDimensions,
  getRequiredColumns,
  postProcessQueryResult,
  prepareBudgetedQuery,
  queryRequiresAggregation,
  SamplingBudget,
} from './queryExecutorPlan';
import { createQueryAffectingConfig, createRawQueryFieldsForCache } from '../../../../utils/queryAffectingConfig';
import { EncodingFields } from '../../../../utils/encodingFields';
import { usesMapBinColumns } from '../../../../viewPlanner/mapBinning';

export interface UseQueryExecutorProps {
  selectedTable: string | null;
  selectedDatabase: string | null;
  xAxisFields: Field[];
  yAxisFields: Field[];
  /** Single-field encodings; identity should only change when one of them does. */
  encodingFields: EncodingFields;
  filterConfigurations: Record<string, any>;
  appliedFilterConfigurations: Record<string, any>;
  labelFields: Field[];
  tooltipFields: Field[];
  virtualTable: VirtualTableDefinition | null;
  virtualColumns: VirtualColumnDefinition[];
  availableFields: Field[];
  measureGroupMembers?: Field[];
  optimizationHints: OptimizationHints | null;
  optimizationSettings?: QueryOptimizationSettings;
  distributionVariant?: DistributionVariant;
  globalChartType?: UserChartType | null;
  lineColorMode?: LineColorMode;
  /**
   * The map's query is limited to a zoomed-in region. It goes to the backend:
   * the local raw-slice cache holds one sample of the whole data, so filtering
   * it would not bring more points into view.
   */
  mapRegionActive?: boolean;
  dispatch: (action: any) => void;
  startOperation: (operationType: 'query' | 'rendering' | 'metadata', canCancel?: boolean, onCancel?: () => void) => void;
  completeOperation: (operationType: 'query' | 'rendering' | 'metadata') => void;
  /**
   * Called whenever a query settles (success or error), after
   * `queryInProgressRef` is cleared. Lets the caller re-evaluate whether a
   * newer `queryVersion` arrived while this query was in flight so the pending
   * advance is not lost.
   */
  onQuerySettled?: () => void;
}

export interface UseQueryExecutorReturn {
  /** Execute a query with the given description */
  executeQuery: (queryDesc: QueryDescription, useUnpivot?: boolean, unpivotMembers?: Field[]) => Promise<void>;
  /** Last query decision from the decision engine */
  lastQueryDecision: QueryDecision | null;
  /** Whether a query is currently in progress */
  isExecuting: boolean;
  /** Reference to check if a query is in progress (for external coordination) */
  queryInProgressRef: React.MutableRefObject<boolean>;
}

/**
 * Hook to execute queries with full orchestration support.
 */
export const useQueryExecutor = ({
  selectedTable,
  selectedDatabase,
  xAxisFields,
  yAxisFields,
  encodingFields,
  filterConfigurations,
  appliedFilterConfigurations,
  labelFields,
  tooltipFields,
  virtualTable,
  virtualColumns,
  availableFields,
  measureGroupMembers,
  optimizationHints,
  optimizationSettings,
  distributionVariant = 'tick-strip',
  globalChartType,
  lineColorMode = 'alongPath',
  mapRegionActive = false,
  dispatch,
  startOperation,
  completeOperation,
  onQuerySettled,
}: UseQueryExecutorProps): UseQueryExecutorReturn => {
  const queryAbortControllerRef = useRef<AbortController | null>(null);
  const queryInProgressRef = useRef<boolean>(false);
  const lastQueryDecisionRef = useRef<QueryDecision | null>(null);

  useEffect(() => {
    if (optimizationSettings?.sizeThreshold !== undefined) {
      queryDecisionEngine.setSizeThreshold(optimizationSettings.sizeThreshold);
    }
  }, [optimizationSettings?.sizeThreshold]);

  const executeQuery = useCallback(
    // unpivotMembers overrides the prop for the auto-populate case (state not yet committed)
    async (queryDesc: QueryDescription, useUnpivot: boolean = false, unpivotMembers?: Field[]) => {
      const startTime = Date.now();

      try {
        // Check and set query in progress atomically
        if (queryInProgressRef.current) {
          return;
        }
        queryInProgressRef.current = true;

        // Create new abort controller
        const abortController = new AbortController();
        queryAbortControllerRef.current = abortController;

        // Start query operation; Cancel in the loading dialog aborts the request.
        startOperation('query', true, () => abortController.abort());
        dispatch({ type: 'SET_QUERY_ERROR', payload: null });

        let result;
        let samplingBudget: SamplingBudget | null = null;

        if (useUnpivot) {
          // Execute unpivot query (multiple queries merged)
          result = await buildUnpivotedQuery({
            xFields: xAxisFields,
            yFields: yAxisFields,
            selectedTable: selectedTable!,
            selectedDatabase: selectedDatabase || undefined,
            filterConfigurations,
            appliedFilterConfigurations,
            labelFields,
            tooltipFields,
            ...encodingFields,
            virtualTable,
            virtualColumns,
            optimizationHints,
            measureGroupMembers: unpivotMembers ?? measureGroupMembers ?? [],
            signal: queryAbortControllerRef.current.signal,
          });
        } else {
          // Execute normal query - use Query Decision Engine when DuckDB is ready
          devLog('🚀 Executing query with Arrow transport, virtualTable:', queryDesc.virtual_table);

          const preparedQuery = prepareBudgetedQuery({
            queryDesc,
            colorField: encodingFields.colorField ?? null,
            distributionVariant,
            globalChartType,
            optimizationSettings,
            lineColorMode,
          });
          const { classification, pointBudget, queryDescExec, shouldAttachBudget } = preparedQuery;
          samplingBudget = preparedQuery.samplingBudget;

          const isSpecializedQueryMode = Boolean(
            queryDescExec.query_mode && queryDescExec.query_mode !== 'standard'
          );
          // A binned map groups by hidden bin columns that the local raw-slice
          // cache does not hold; the backend computes them.
          const usesHiddenMapBins = usesMapBinColumns(queryDescExec.virtual_columns);

          // Columns required for local caching/execution
          const requiredColumns = getRequiredColumns(queryDescExec);

          // Determine if we have aggregations
          const requiresAggregation = queryRequiresAggregation(queryDescExec);

          // Get dimensions for potential pre-aggregation
          const dimensions = getQueryDimensions(queryDescExec);

          try {
            if (optimizationSettings?.forceRemote || isSpecializedQueryMode || usesHiddenMapBins || mapRegionActive) {
              result = await apiService.executeQueryArrow(queryDescExec, queryAbortControllerRef.current.signal);
              lastQueryDecisionRef.current = {
                strategy: 'pre_aggregated',
                requiresBackendQuery: true,
                reason: optimizationSettings?.forceRemote
                  ? 'Forced remote query (DuckDB cache disabled)'
                  : usesHiddenMapBins
                    ? 'Binned map (bin columns computed by the backend)'
                    : mapRegionActive && !isSpecializedQueryMode
                      ? 'Zoomed-in map (query limited to the visible region)'
                      : `Specialized query mode (${queryDescExec.query_mode})`,
              };
              devLog(
                '🧠 Query decision: pre_aggregated -',
                optimizationSettings?.forceRemote
                  ? 'Forced remote query (DuckDB cache disabled)'
                  : `Specialized query mode (${queryDescExec.query_mode})`
              );
            } else {
            // Split filters: base define cache slice; refinement applied locally
            const baseFilterConfigs = filterTierManager.getBaseFiltersOnly(filterConfigurations);
            const refinementFilterConfigs = filterTierManager.getRefinementFilters(filterConfigurations);

            // Build a backend query desc (raw slice) only when needed
            let backendQueryDesc: QueryDescription = queryDescExec;

            if (duckdbService.isReady && selectedTable) {
              const decisionPreview = await queryDecisionEngine.decide({
                sourceTable: selectedTable,
                sourceDatabase: selectedDatabase || undefined,
                requiredColumns,
                filterConfigurations,
                requiresAggregation,
                dimensions,
                virtualTable: queryDescExec.virtual_table,
                virtualColumns: queryDescExec.virtual_columns,
                sizeThreshold: optimizationSettings?.sizeThreshold,
              });

              if (decisionPreview.strategy === 'raw_columns') {
                // Build raw fields for caching - strip aggregations and datetime parts
                const rawFields = createRawQueryFieldsForCache(
                  createQueryAffectingConfig({
                    xAxisFields,
                    yAxisFields,
                    appliedFilterConfigurations,
                    ...encodingFields,
                    labelFields,
                    tooltipFields,
                  })
                );

                const rawSlice = buildRawQuery({
                  fields: rawFields as any,
                  selectedTable: selectedTable!,
                  selectedDatabase: selectedDatabase || undefined,
                  filterConfigurations: baseFilterConfigs as any,
                  labelFields,
                  tooltipFields,
                  virtualTable,
                  virtualColumns,
                }) as any;

                if (rawSlice) {
                  // Measure (HAVING) filters cannot be expressed in a raw WHERE clause — skip
                  // the raw slice so the orchestrator sends the pre-aggregated query to the
                  // backend (which correctly includes the HAVING clause).
                  const hasMeasureFilters = Object.values(baseFilterConfigs).some(
                    (cfg: any) => cfg?.type === 'measure'
                  );
                  if (!hasMeasureFilters) {
                    rawSlice.force_raw_rows = true;
                    // Keep rows with NULLs in carried measures; the orchestrator
                    // re-applies the NULL guard for the view's own dimensions.
                    rawSlice.keep_null_rows = true;
                    // Only copy point-chart budget to the raw slice (limits rows fetched+cached).
                    // Line-chart budget must NOT be applied here: we need the full raw data so
                    // the local aggregation is correct; the line budget is applied after aggregation.
                    if ((queryDescExec as any).result_budget && shouldAttachBudget) {
                      (rawSlice as any).result_budget = (queryDescExec as any).result_budget;
                    }
                    backendQueryDesc = rawSlice;
                  }
                }
              }
            }

            // Execute via orchestrator
            const { result: orchestratedResult, decision } = await queryExecutionOrchestrator.execute({
              viewQueryDesc: queryDescExec,
              fetchQueryDesc: backendQueryDesc,
              selectedTable: selectedTable!,
              selectedDatabase: selectedDatabase || undefined,
              filterConfigurations,
              requiredColumns,
              requiresAggregation,
              dimensions,
              baseFilterConfigs,
              refinementFilterConfigs,
              pointBudget: {
                isPointChart: classification.isPointChart,
                isScatter: classification.isScatter,
                stratifyField: pointBudget.stratifyField,
                maxPoints: pointBudget.maxPoints,
                minPerStratum: pointBudget.minPerStratum,
                strategy: pointBudget.strategy,
                preserveFields: pointBudget.preserveFields,
                lineBudgetMaxRows: pointBudget.lineBudgetMaxRows,
                continuousFields: pointBudget.continuousFields,
              },
              signal: queryAbortControllerRef.current.signal,
            });

            result = orchestratedResult;

            if (decision) {
              lastQueryDecisionRef.current = decision;
              if ((queryDescExec as any).result_budget) {
                (decision as any).resultBudget = (queryDescExec as any).result_budget;
              }
              devLog('🧠 Query decision:', decision.strategy, '-', decision.reason);
            }
            }
          } catch (orchestratorError: any) {
            // A cancelled query is not retried.
            if (isCancelled(orchestratorError)) throw orchestratorError;
            // Fallback to backend Arrow endpoint if orchestrator/local execution fails
            console.warn('⚠️ Local execution failed, falling back to backend:', orchestratorError.message);
            result = await apiService.executeQueryArrow(queryDescExec, queryAbortControllerRef.current.signal);
          }
        }

        // Ensure result is defined
        if (!result) {
          throw new Error('Query did not return a result');
        }

        logOperationTiming('Query', startTime, { rows: result.row_count });

        if (result.error) {
          dispatch({ type: 'SET_QUERY_ERROR', payload: result.error });
        } else {
          const fieldsForRemapping = buildFieldsForResultRemapping({
            xAxisFields,
            yAxisFields,
            encodingFields,
          });

          devLog('📊 Query result:', {
            columns: result.columns?.map((c: any) => c.name || c),
            firstRow: result.rows?.[0],
            allFields: fieldsForRemapping.map((f: any) => ({
              columnName: f.columnName,
              type: f.type,
              aggregation: f.aggregation,
              castType: f.castType,
              castReplacement: f.castReplacement,
            })),
          });

          const cleanedResult = postProcessQueryResult({
            result,
            fieldsForRemapping,
            samplingBudget,
            optimizationHints: queryDesc?.optimization_hints,
          });

          dispatch({ type: 'SET_QUERY_RESULT', payload: cleanedResult });

          // Warn if data was too large
          if (result.row_count > 50000) {
            console.warn(
              `⚠️ Large dataset detected (${result.row_count} rows). Consider using aggregation or filtering.`
            );
          }
        }

        // Mark query as complete
        queryInProgressRef.current = false;
        completeOperation('query');
        onQuerySettled?.();
      } catch (error: any) {
        if (isCancelled(error)) {
          dispatch({ type: 'SET_QUERY_ERROR', payload: null });
        } else {
          dispatch({
            type: 'SET_QUERY_ERROR',
            payload: error.message || 'An unexpected error occurred.',
          });
        }

        // Mark query as complete even on error
        queryInProgressRef.current = false;
        completeOperation('query');
        onQuerySettled?.();
      }
    },
    [
      startOperation,
      completeOperation,
      dispatch,
      encodingFields,
      xAxisFields,
      yAxisFields,
      measureGroupMembers,
      filterConfigurations,
      appliedFilterConfigurations,
      labelFields,
      tooltipFields,
      virtualTable,
      virtualColumns,
      selectedTable,
      selectedDatabase,
      optimizationHints,
      optimizationSettings,
      distributionVariant,
      globalChartType,
      lineColorMode,
      mapRegionActive,
      onQuerySettled,
    ]
  );

  return {
    executeQuery,
    lastQueryDecision: lastQueryDecisionRef.current,
    isExecuting: queryInProgressRef.current,
    queryInProgressRef,
  };
};
