// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useQueryExecutor Hook
 * 
 * Responsible for executing queries, including:
 * - Point budget computation
 * - Sending the query to the backend
 * - Result validation and dispatch
 * - Error handling
 * 
 * Extracted from useQueryExecution for separation of concerns.
 */

import { useCallback, useRef } from 'react';
import { apiService } from '../../../../apiService';
import { isCancelled } from '../../../../services/api/apiClient';
import { buildUnpivotedQuery } from '../../../../queryBuilder/syntheticQueryBuilder';
import { QueryDescription, Field, OptimizationHints, VirtualTableDefinition, VirtualColumnDefinition, QueryOptimizationSettings, DistributionVariant, UserChartType, LineColorMode } from '../../../../types';
import { logOperationTiming } from '../utils';
import { devLog } from '../../../../utils/devLog';
import {
  buildFieldsForResultRemapping,
  postProcessQueryResult,
  prepareBudgetedQuery,
  SamplingBudget,
} from './queryExecutorPlan';
import { EncodingFields } from '../../../../utils/encodingFields';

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
  /** Whether a query is currently in progress */
  isExecuting: boolean;
  /** Reference to check if a query is in progress (for external coordination) */
  queryInProgressRef: React.MutableRefObject<boolean>;
}

/**
 * Hook to execute queries on the backend.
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
  dispatch,
  startOperation,
  completeOperation,
  onQuerySettled,
}: UseQueryExecutorProps): UseQueryExecutorReturn => {
  const queryAbortControllerRef = useRef<AbortController | null>(null);
  const queryInProgressRef = useRef<boolean>(false);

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
          // Execute normal query
          devLog('🚀 Executing query with Arrow transport, virtualTable:', queryDesc.virtual_table);

          const preparedQuery = prepareBudgetedQuery({
            queryDesc,
            colorField: encodingFields.colorField ?? null,
            distributionVariant,
            globalChartType,
            optimizationSettings,
            lineColorMode,
          });
          samplingBudget = preparedQuery.samplingBudget;
          result = await apiService.executeQueryArrow(preparedQuery.queryDescExec, abortController.signal);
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
      onQuerySettled,
    ]
  );

  return {
    executeQuery,
    isExecuting: queryInProgressRef.current,
    queryInProgressRef,
  };
};
