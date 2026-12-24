// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, LineColorMode, LineVariant } from '../types';

/** True when the color field should produce one line/path per distinct color value. */
export function lineColorSplitsSeries(
  colorField: Field | null | undefined,
  lineColorMode: LineColorMode = 'alongPath',
): boolean {
  if (!colorField) return false;
  if (colorField.flavour === 'discrete') return true;
  return lineColorMode === 'bySeries';
}

/** Whether a line chart stacks several series: their marks then do not sit at their own values. */
export function stacksLineSeries(settings: {
  lineVariant: LineVariant | undefined;
  colorField: Field | null | undefined;
  lineColorMode?: LineColorMode;
  lineStyleField?: Field | null;
}): boolean {
  const { lineVariant, colorField, lineColorMode, lineStyleField } = settings;
  return lineVariant === 'stackedArea' && (lineColorSplitsSeries(colorField, lineColorMode) || !!lineStyleField);
}

/** Show the along-path vs by-series toggle (continuous color on a line chart). */
export function shouldShowLineColorModeControl(
  colorField: Field | null | undefined,
  isLineChart: boolean,
): boolean {
  return isLineChart && !!colorField && colorField.flavour === 'continuous';
}

/** Show the per-line label toggle: only meaningful when color splits the data into lines. */
export function shouldShowSeriesLabelControl(
  colorField: Field | null | undefined,
  isLineChart: boolean,
  lineColorMode: LineColorMode = 'alongPath',
): boolean {
  return isLineChart && lineColorSplitsSeries(colorField, lineColorMode);
}
