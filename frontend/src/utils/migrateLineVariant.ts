// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { Field, FieldOverrideState, LineColorMode } from '../types';
import type { LegacyLineVariant, LineVariant } from '../types/field';
import { lineColorSplitsSeries } from './lineColorEncoding';

/** The saved settings that decided how an old `area` was drawn. */
export interface SavedAreaChart {
  xAxisFields?: Field[];
  yAxisFields?: Field[];
  colorField?: Field | null;
  lineStyleField?: Field | null;
  lineColorMode?: LineColorMode;
}

/**
 * Areas are always stacked now. Older versions drew the areas of several series
 * over each other on a continuous axis: such a chart becomes a filled line, so
 * it keeps its look.
 */
export function migrateLineVariant(
  variant: LineVariant | LegacyLineVariant | undefined,
  chart: SavedAreaChart,
): LineVariant | undefined {
  if (variant !== 'area') return variant;
  const overContinuousAxis = [...(chart.xAxisFields ?? []), ...(chart.yAxisFields ?? [])]
    .some((field) => field.type === 'dimension' && field.flavour === 'continuous');
  const hasSeries = lineColorSplitsSeries(chart.colorField, chart.lineColorMode) || !!chart.lineStyleField;
  return overContinuousAxis && hasSeries ? 'filled' : 'stackedArea';
}

/** `migrateLineVariant` for the measures with a chart type of their own. Returns the same object when nothing changes. */
export function migrateOverrideLineVariants(
  overrides: Record<string, FieldOverrideState>,
  chart: SavedAreaChart,
): Record<string, FieldOverrideState> {
  const isLegacy = (override: FieldOverrideState | undefined) =>
    (override?.lineVariant as LineVariant | LegacyLineVariant | undefined) === 'area';
  if (!Object.values(overrides).some(isLegacy)) return overrides;
  return Object.fromEntries(Object.entries(overrides).map(([id, override]) =>
    [id, isLegacy(override) ? { ...override, lineVariant: migrateLineVariant('area', chart) } : override]));
}
