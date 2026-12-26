// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { DistributionVariant, Field, UserChartType } from '../types';

/** What the rules need of a field; the dimensions of a query, which have no type, will do. */
type AxisField = Partial<Pick<Field, 'type' | 'flavour'>>;

/** Dots a beeswarm draws at most by default: more take long to lay out and only cover each other. */
export const MAX_BEESWARM_DOTS = 10_000;

/** Chart types with marks of their own for a distribution. The others draw the chosen variant. */
const OWN_MARKS: ReadonlySet<UserChartType> = new Set<UserChartType>([
  'gantt', 'heatmap', 'pie', 'map', 'table-refactor',
]);

const hasContinuous = (fields: readonly AxisField[]) => fields.some((field) => field.flavour === 'continuous');

/**
 * Whether the axes show the distribution of single rows: no measure, and
 * continuous dimensions on exactly one axis.
 */
function isDistributionShape(xAxisFields: readonly AxisField[], yAxisFields: readonly AxisField[]): boolean {
  if ([...xAxisFields, ...yAxisFields].some((field) => field.type === 'measure')) return false;
  return hasContinuous(xAxisFields) !== hasContinuous(yAxisFields);
}

/** A density chart draws curves over X; with the values on Y it falls back to the variant. */
const drawsDensity = (
  xAxisFields: readonly AxisField[],
  yAxisFields: readonly AxisField[],
  chartType: UserChartType | null | undefined,
) => chartType === 'density' && isDistributionShape(xAxisFields, yAxisFields) && hasContinuous(xAxisFields);

/**
 * The distribution variant the chart draws, or null if it draws something else.
 * The setting stays when the chart type changes, so on its own it says nothing
 * about the chart: a Gantt chart may still have 'box-plot'.
 */
export function drawnDistributionVariant(
  xAxisFields: readonly AxisField[],
  yAxisFields: readonly AxisField[],
  chartType: UserChartType | null | undefined,
  variant: DistributionVariant | undefined,
): DistributionVariant | null {
  if (!isDistributionShape(xAxisFields, yAxisFields)) return null;
  if (chartType && OWN_MARKS.has(chartType)) return null;
  if (drawsDensity(xAxisFields, yAxisFields, chartType)) return null;
  return variant ?? 'tick-strip';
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
 * they occur, because the chart shows how many rows share a value. A tick strip
 * does not: equal ticks cover each other, and with distinct rows only, more of
 * the values fit into the limit before it is sampled.
 */
export function needsDuplicateRows(
  xAxisFields: readonly AxisField[],
  yAxisFields: readonly AxisField[],
  chartType: UserChartType | null | undefined,
  variant: DistributionVariant | undefined,
): boolean {
  return drawsDensity(xAxisFields, yAxisFields, chartType) ||
    drawnDistributionVariant(xAxisFields, yAxisFields, chartType, variant) === 'beeswarm';
}
