// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, QueryDescription, QueryOptimizationSettings, DistributionVariant, QueryResult, UserChartType, LineColorMode } from '../../../../types';
import { classifyChartType, computePointBudget } from '../../../../services/chartTypeClassifier';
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
  // Pie: not a point/line chart, sampling makes no sense.
  // Gantt: each row is a rendered span, not a disposable sample of a
  // distribution -- row-count sampling (random or stratified by lane) drops
  // spans irrespective of their position in time, which makes dense periods
  // look misleadingly sparse. Fetch the true result and let the render-cost
  // warning (validateRenderCost, row-count based for gantt) gate huge results
  // instead of silently truncating them.
  const effectiveClassification = globalChartType === 'pie' || globalChartType === 'gantt'
    ? { ...classification, isLineChart: false, isPointChart: false }
    : classification;
  const pointBudget = computePointBudget(effectiveClassification, queryDesc, colorField, optimizationSettings);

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
}): QueryResult {
  const { result, fieldsForRemapping, samplingBudget } = args;
  const remappedResult = remapCastExpressionColumns(result, fieldsForRemapping);
  const cleanedResult = validateAndCleanData(remappedResult);

  if (samplingBudget) {
    const { maxPoints, shouldAttachBudget, lineBudgetMaxRows, pointReservedRows = 0, lineReservedRows = 0 } = samplingBudget;
    if (shouldAttachBudget && Number.isFinite(maxPoints) && result.row_count >= maxPoints - pointReservedRows) {
      cleanedResult.sampled = { limit: maxPoints, type: 'point' };
    } else if (lineBudgetMaxRows && Number.isFinite(lineBudgetMaxRows) && result.row_count >= lineBudgetMaxRows - lineReservedRows) {
      cleanedResult.sampled = { limit: lineBudgetMaxRows, type: 'line' };
    }
  }

  return cleanedResult;
}
