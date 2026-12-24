// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { Field, LineColorMode, LineVariant, UserChartType } from '../types';
import { stacksLineSeries } from './lineColorEncoding';

/**
 * Whether a chart stacks several parts, so that it can show their shares (100%)
 * instead of their values: areas with several series, and bars split by a
 * dimension. A measure as color does not split a bar.
 */
export function canShowShares(chart: {
  chartType: UserChartType | null | undefined;
  lineVariant: LineVariant | undefined;
  colorField: Field | null | undefined;
  lineColorMode?: LineColorMode;
  lineStyleField?: Field | null;
}): boolean {
  if (chart.chartType === 'bar') return chart.colorField?.type === 'dimension';
  return chart.chartType === 'line' && stacksLineSeries(chart);
}
