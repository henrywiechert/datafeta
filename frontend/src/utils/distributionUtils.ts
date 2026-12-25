// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, UserChartType } from '../types';

/**
 * Whether the axes show the distribution of single rows: no measure, and
 * continuous dimensions on exactly one axis (tick strip, box plot, density).
 */
export function isDistributionShape(xAxisFields: Field[], yAxisFields: Field[]): boolean {
  if ([...xAxisFields, ...yAxisFields].some((field) => field.type === 'measure')) {
    return false;
  }

  const hasContinuous = (fields: Field[]) =>
    fields.some((field) => field.type === 'dimension' && field.flavour === 'continuous');

  return hasContinuous(xAxisFields) !== hasContinuous(yAxisFields);
}

/**
 * Chart types whose rows are never sampled.
 * Pie: not a point/line chart, sampling makes no sense.
 * Gantt: each row is a rendered span, not a disposable sample of a
 * distribution -- row-count sampling (random or stratified by lane) drops
 * spans irrespective of their position in time, which makes dense periods
 * look misleadingly sparse. Fetch the true result and let the render-cost
 * warning (validateRenderCost, row-count based for gantt) gate huge results
 * instead of silently truncating them.
 */
export function isNeverSampled(chartType: UserChartType | null | undefined): boolean {
  return chartType === 'pie' || chartType === 'gantt';
}

/**
 * Whether the query has to return rows that occur several times as often as
 * they occur: how many rows share a value is what a distribution shows, and
 * its reference lines are computed from the returned rows. Not for chart types
 * without sampling, where only the removal of duplicates limits the result.
 */
export function needsDuplicateRows(
  xAxisFields: Field[],
  yAxisFields: Field[],
  chartType: UserChartType | null | undefined,
): boolean {
  return isDistributionShape(xAxisFields, yAxisFields) && !isNeverSampled(chartType);
}
