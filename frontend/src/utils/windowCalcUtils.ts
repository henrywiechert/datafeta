// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Window Calculation (Table Calc) Utilities
 *
 * Window calcs (difference, percent difference, running sum, first only) are computed by
 * the backend in an outer window-function SELECT over the aggregated result.
 * They require an ordering dimension (ideally a timeline datetime bucket) on
 * the shelf (axes or tooltip); all other dimensions become the PARTITION BY.
 */

import type { Field } from '../types';

export interface WindowCalcSpec {
  /** Display name in the Table Calculation menu. */
  label: string;
  /** Marker appended to the chip label, e.g. `weight (sum) Δ`. */
  glyph: string;
  /** Uppercase token wrapping the measure's result column, e.g. `DIFF(SUM(weight))`. */
  aliasPrefix: string;
}

/**
 * The table-calculation registry: one row per calc, read by every frontend
 * consumer (menu, chip label, result-column alias, Arrow result coercion).
 *
 * `WindowCalcType` is derived from the keys, so adding a row here is what makes
 * a calc exist on the frontend.  The backend builds the SQL from its own table
 * keyed by the same names (backend/services/query_components/window_calc_builder.py).
 *
 * Key order is menu order.
 */
export const WINDOW_CALCS = {
  difference: { label: 'Difference', glyph: 'Δ', aliasPrefix: 'DIFF' },
  percent_difference: { label: '% Difference', glyph: '%Δ', aliasPrefix: 'PCT_DIFF' },
  running_sum: { label: 'Running Sum', glyph: '∑', aliasPrefix: 'RUNNING_SUM' },
  first_only: { label: 'First Only', glyph: '1st', aliasPrefix: 'FIRST_ONLY' },
} as const satisfies Record<string, WindowCalcSpec>;

export type WindowCalcType = keyof typeof WINDOW_CALCS;

export function getWindowCalcSpec(value: string | undefined): WindowCalcSpec | undefined {
  return value !== undefined && Object.prototype.hasOwnProperty.call(WINDOW_CALCS, value)
    ? WINDOW_CALCS[value as WindowCalcType]
    : undefined;
}

/** Whether a result column holds a table calculation, e.g. `DIFF(SUM(weight))`. */
export function isWindowCalcAlias(columnName: string): boolean {
  return Object.values(WINDOW_CALCS).some((spec) => columnName.startsWith(`${spec.aliasPrefix}(`));
}

export const WINDOW_CALC_OPTIONS: { value: WindowCalcType; label: string }[] = (
  Object.keys(WINDOW_CALCS) as WindowCalcType[]
).map((value) => ({ value, label: WINDOW_CALCS[value].label }));

/**
 * Find the dimension a window calc should ORDER BY, or undefined if the
 * shelf has no eligible ordering dimension (calc is then not applicable).
 *
 * Preference order:
 * 1. Timeline datetime part dimension (e.g. day/week buckets)
 * 2. Continuous datetime dimension (raw timestamps)
 * 3. Any other continuous dimension (e.g. numeric buckets)
 */
export function findWindowCalcOrderByDimension(fields: Field[]): Field | undefined {
  const dims = fields.filter((f) => f.type === 'dimension');
  return (
    dims.find((d) => Boolean(d.dateTimePart) && d.dateTimeMode === 'timeline') ||
    dims.find((d) => d.dataType === 'datetime' && d.flavour === 'continuous') ||
    dims.find((d) => d.flavour === 'continuous')
  );
}

/** Whether a window calc can currently be applied given the fields on the shelves. */
export function hasWindowCalcOrderByDimension(fields: Field[]): boolean {
  return findWindowCalcOrderByDimension(fields) !== undefined;
}
