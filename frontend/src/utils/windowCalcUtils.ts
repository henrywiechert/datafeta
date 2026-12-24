// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Window Calculation (Table Calc) Utilities
 *
 * Window calcs (difference, percent difference, running sum, first only, rank, percent of total) are computed by
 * the backend in an outer window-function SELECT over the aggregated result.
 * All but rank and percent of total require an ordering dimension (ideally a timeline datetime bucket)
 * on the shelf (axes or tooltip); all other dimensions become the PARTITION BY.
 */

import type { Field, WindowCalc } from '../types';

export interface WindowCalcSpec {
  /** Display name in the Table Calculation menu. */
  label: string;
  /** Marker appended to the chip label, e.g. `weight (sum) Δ`. */
  glyph: string;
  /** Uppercase token wrapping the measure's result column, e.g. `DIFF(SUM(weight))`. */
  aliasPrefix: string;
  /** Runs along an ordering dimension, and is ignored without one. */
  needsOrdering: boolean;
  /** The result is a fraction, shown as a percentage (0.05 as 5%). */
  percentResult?: boolean;
  /** Results of a finer grain can't be added up, like a sum of ranks. */
  noRollup?: boolean;
  /** The result is a position: whole numbers, 1 is the best and belongs at the top. */
  isRank?: boolean;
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
  difference: { label: 'Difference', glyph: 'Δ', aliasPrefix: 'DIFF', needsOrdering: true },
  percent_difference: {
    label: '% Difference', glyph: '%Δ', aliasPrefix: 'PCT_DIFF', needsOrdering: true, percentResult: true, noRollup: true,
  },
  running_sum: { label: 'Running Sum', glyph: '∑', aliasPrefix: 'RUNNING_SUM', needsOrdering: true },
  first_only: { label: 'First Only', glyph: '1st', aliasPrefix: 'FIRST_ONLY', needsOrdering: true },
  rank: { label: 'Rank', glyph: 'rank', aliasPrefix: 'RANK', needsOrdering: false, noRollup: true, isRank: true },
  percent_of_total: {
    label: '% of Total', glyph: '% of total', aliasPrefix: 'PCT_TOTAL', needsOrdering: false, percentResult: true, noRollup: true,
  },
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

export const WINDOW_CALC_OPTIONS: { value: WindowCalcType; label: string; needsOrdering: boolean }[] = (
  Object.keys(WINDOW_CALCS) as WindowCalcType[]
).map((value) => ({ value, label: WINDOW_CALCS[value].label, needsOrdering: WINDOW_CALCS[value].needsOrdering }));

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

/**
 * The query's calc for a measure, or undefined when it is not applicable.
 *
 * Rank and percent of total compare the marks at the same position of the
 * ordering dimension, e.g. the products of each day. Without other dimensions
 * there is nothing to compare there, and without an ordering dimension there is
 * no such position: then they compare all marks.
 *
 * @param orderBy - Output name of the ordering dimension, if the query has one
 * @param dimensions - Output names of all dimensions of the query
 */
export function planWindowCalc(
  value: string | undefined,
  orderBy: string | undefined,
  dimensions: string[],
): WindowCalc | undefined {
  const spec = getWindowCalcSpec(value);
  if (!spec) return undefined;
  const others = dimensions.filter((name) => name !== orderBy);
  if (!spec.needsOrdering) {
    return { function: value as WindowCalcType, partition_by: orderBy && others.length > 0 ? [orderBy] : [] };
  }
  // All other dimensions define independent series (color, facets, ...)
  return orderBy ? { function: value as WindowCalcType, order_by_field: orderBy, partition_by: others } : undefined;
}
