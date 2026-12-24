// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Showing fractions as percentages, e.g. the 0.05 of a % Difference as 5%.
 *
 * The values stay fractions everywhere; only their text changes. Fields are
 * marked with `valueFormat` where a chart is drawn, and whatever writes a value
 * reads that mark. The table calculation alone does not tell: without an
 * ordering dimension it is ignored, and the column holds the plain aggregate.
 */
import type { Field } from '../types/field';
import { getWindowCalcSpec, hasWindowCalcOrderByDimension } from './windowCalcUtils';

/** A fraction as a percentage with up to two decimals, three below 1%. */
export function formatPercent(fraction: unknown): string {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return '';
  const percent = fraction * 100;
  const size = Math.abs(percent);
  if (size !== 0 && size < 0.001) return `${Number(percent.toPrecision(2)).toExponential()}%`;
  const decimals = size >= 1000 ? 0 : size >= 1 ? 2 : 3;
  // `+ 0` turns -0 into 0.
  return `${(Number(percent.toFixed(decimals)) + 0).toLocaleString('en-US', { maximumFractionDigits: decimals })}%`;
}

/**
 * Marks the fields whose values are shown as percentages.
 *
 * @param queryFields - All fields of the chart, to tell whether the calculation runs
 * @returns A function that returns the same field when there is nothing to mark
 */
export function createValueFormatMarker(queryFields: Array<Field | null | undefined>): <T extends Field | null | undefined>(field: T) => T {
  const runs = hasWindowCalcOrderByDimension(queryFields.filter((f): f is Field => !!f && !f.disabled));
  return (field) => {
    const calc = field?.type === 'measure' ? getWindowCalcSpec(field.windowCalc) : undefined;
    return calc?.percentResult && (runs || !calc.needsOrdering) ? { ...field, valueFormat: 'percent' } : field;
  };
}
