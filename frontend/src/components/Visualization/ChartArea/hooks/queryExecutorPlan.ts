// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, OptimizationHints, QueryDescription, QueryOptimizationSettings, DistributionVariant, QueryResult, UserChartType, LineColorMode } from '../../../../types';
import { classifyChartType, computePointBudget } from '../../../../services/chartTypeClassifier';
import { drawnDistributionVariant, isNeverSampled, MAX_BEESWARM_DOTS } from '../../../../utils/distributionUtils';
import { validateAndCleanData, remapCastExpressionColumns } from '../utils/dataValidation';
import { EncodingFields, listEncodingFields } from '../../../../utils/encodingFields';

export interface SamplingBudget {
  maxPoints: number;
  shouldAttachBudget: boolean;
  lineBudgetMaxRows?: number;
  /**
   * Rows preserve_extremes reserves for min/max rows (2 per preserved field).
   * The sample is capped at `max - reserve`, and extremes that already landed
   * in the sample add nothing, so a capped result holds anywhere from
   * `max - reserve` to `max` rows -- not necessarily `max`.
   */
  pointReservedRows?: number;
  lineReservedRows?: number;
  /** Stratified sampling: the rows carry the size of the full result (total_cnt). */
  stratified?: boolean;
}

const EXTREMES_ROWS_PER_FIELD = 2;

export function prepareBudgetedQuery(args: {
  queryDesc: QueryDescription;
  colorField: Field | null;
  distributionVariant: DistributionVariant;
  globalChartType?: UserChartType | null;
  optimizationSettings?: QueryOptimizationSettings;
  lineColorMode?: LineColorMode;
}) {
  const { queryDesc, colorField, distributionVariant, globalChartType, optimizationSettings, lineColorMode } = args;
  const classification = classifyChartType(queryDesc, colorField, distributionVariant, lineColorMode);
  const effectiveClassification = isNeverSampled(globalChartType)
    ? { ...classification, isLineChart: false, isPointChart: false }
    : classification;
  const pointBudget = computePointBudget(effectiveClassification, queryDesc, colorField, optimizationSettings);
  const dimensionsOn = (axis: 'x' | 'y') => (queryDesc.dimensions ?? []).filter((dimension) => dimension.axis === axis);
  if (drawnDistributionVariant(dimensionsOn('x'), dimensionsOn('y'), globalChartType, distributionVariant) === 'beeswarm') {
    pointBudget.maxPoints = Math.min(pointBudget.maxPoints, optimizationSettings?.maxPointsBeeswarm ?? MAX_BEESWARM_DOTS);
  }

  const shouldAttachBudget = effectiveClassification.isPointChart &&
    pointBudget.maxPoints !== Infinity &&
    Number.isFinite(pointBudget.maxPoints);

  const shouldAttachLineBudget = effectiveClassification.isLineChart &&
    !effectiveClassification.isScatter &&
    pointBudget.lineBudgetMaxRows != null &&
    Number.isFinite(pointBudget.lineBudgetMaxRows);

  const queryDescExec: QueryDescription = shouldAttachBudget
    ? ({
        ...queryDesc,
        result_budget: {
          max_rows: pointBudget.maxPoints,
          strategy: pointBudget.strategy,
          stratify_field: pointBudget.stratifyField,
          min_per_stratum: pointBudget.minPerStratum,
          preserve_fields: pointBudget.preserveFields,
        },
      } as QueryDescription)
    : shouldAttachLineBudget
      ? ({
          ...queryDesc,
          result_budget: {
            max_rows: pointBudget.lineBudgetMaxRows!,
            strategy: (pointBudget.continuousFields?.length ?? 0) > 0 ? 'preserve_extremes' : 'random',
            preserve_fields: pointBudget.continuousFields?.length ? pointBudget.continuousFields : undefined,
          },
        } as QueryDescription)
      : queryDesc;

  const samplingBudget: SamplingBudget = {
    maxPoints: pointBudget.maxPoints,
    shouldAttachBudget,
    lineBudgetMaxRows: pointBudget.lineBudgetMaxRows,
    pointReservedRows: pointBudget.strategy === 'preserve_extremes'
      ? (pointBudget.preserveFields?.length ?? 0) * EXTREMES_ROWS_PER_FIELD
      : 0,
    lineReservedRows: (pointBudget.continuousFields?.length ?? 0) * EXTREMES_ROWS_PER_FIELD,
    stratified: pointBudget.strategy === 'stratified',
  };

  return {
    classification: effectiveClassification,
    pointBudget,
    queryDescExec,
    samplingBudget,
    shouldAttachBudget,
  };
}

export function getRequiredColumns(queryDesc: QueryDescription): string[] {
  return [
    ...(queryDesc.dimensions?.map((dimension) => dimension.field) || []),
    ...(queryDesc.measures?.map((measure) => measure.field) || []),
  ];
}

export function queryRequiresAggregation(queryDesc: QueryDescription): boolean {
  return (
    (queryDesc.measures?.length ?? 0) > 0 &&
    queryDesc.measures!.some((measure) => measure.aggregation)
  );
}

export function getQueryDimensions(queryDesc: QueryDescription): string[] {
  return queryDesc.dimensions?.map((dimension) => dimension.field) || [];
}

export function buildFieldsForResultRemapping(args: {
  xAxisFields: Field[];
  yAxisFields: Field[];
  encodingFields: EncodingFields;
}): Field[] {
  return [
    ...args.xAxisFields,
    ...args.yAxisFields,
    ...listEncodingFields(args.encodingFields),
  ];
}

export function postProcessQueryResult(args: {
  result: QueryResult;
  fieldsForRemapping: Field[];
  samplingBudget: SamplingBudget | null;
  /** The hints the query was sent with. */
  optimizationHints?: OptimizationHints | null;
}): QueryResult {
  const { result, fieldsForRemapping, samplingBudget, optimizationHints } = args;
  const remappedResult = remapCastExpressionColumns(result, fieldsForRemapping);
  const cleanedResult = validateAndCleanData(remappedResult);
  if (optimizationHints?.enable_global_distinct === false) cleanedResult.keepsDuplicateRows = true;

  if (samplingBudget) {
    const { maxPoints, shouldAttachBudget, lineBudgetMaxRows, pointReservedRows = 0, lineReservedRows = 0, stratified } = samplingBudget;
    // Each stratum's share is rounded down, so a stratified sample often stays
    // a few rows below the limit. Its rows know the full size, so compare that.
    const fullSize = stratified ? Number(result.rows[0]?.total_cnt) : NaN;
    const reachesLimit = Number.isFinite(fullSize)
      ? fullSize > result.row_count
      : result.row_count >= maxPoints - pointReservedRows;
    if (shouldAttachBudget && Number.isFinite(maxPoints) && reachesLimit) {
      cleanedResult.sampled = { limit: maxPoints, type: 'point' };
    } else if (lineBudgetMaxRows && Number.isFinite(lineBudgetMaxRows) && result.row_count >= lineBudgetMaxRows - lineReservedRows) {
      cleanedResult.sampled = { limit: lineBudgetMaxRows, type: 'line' };
    }
  }

  return cleanedResult;
}
