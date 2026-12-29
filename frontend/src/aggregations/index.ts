// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * The aggregation registry: one row per aggregation, read by every consumer.
 *
 * An aggregation surfaces in a lot of places -- the field menu, the chip label,
 * the result-column alias and the client-side roll-up behind cell charts and the
 * table grid.  Each of those used to carry its own list, so a missing entry
 * produced wrong numbers under a correct-looking label instead of an error.
 *
 * `Aggregation` is derived from the keys below, so adding a row here is what
 * makes a new aggregation exist: every consumer either picks it up or fails to
 * compile.
 */

/** How an already-aggregated column is combined when rolled up to a coarser grain. */
export interface AggregationRollup {
  combine: (values: number[]) => number;
  /**
   * Whether the roll-up reproduces what a query at the coarser grain would
   * return.  Averaging averages ignores group sizes and summing distinct counts
   * double-counts values shared between groups, so both are inexact; consumers
   * that must not display a wrong number require `exact`.
   */
  exact: boolean;
}

export interface AggregationSpec {
  /** Short lowercase display name, used in menus and chip labels. */
  label: string;
  /** Uppercase token in the result-column alias, e.g. `SUM(sales)`. */
  aliasPrefix: string;
  /** Only offered on numeric fields; summing strings is meaningless. */
  numericOnly: boolean;
  /** Needs an ordering column (`Field.aggregationArg`) to be well-defined. */
  needsOrderingColumn: boolean;
  /**
   * Whether the result keeps the source column's type.  A median or min of a
   * datetime column is still a timestamp and must be formatted as a date; a
   * count of one is a plain integer.
   */
  preservesColumnType: boolean;
  /** Client-side roll-up from a finer grain, or null when it cannot be derived. */
  rollup: AggregationRollup | null;
}

const total = (values: number[]): number => values.reduce((acc, v) => acc + v, 0);

/**
 * Key order is menu order.  It preserves the order users saw before the
 * registry existed (sum, avg, min, max, count, count_distinct); median sits
 * next to avg, the other measure of central tendency.
 */
export const AGGREGATIONS = {
  sum: {
    label: 'sum',
    preservesColumnType: true,
    aliasPrefix: 'SUM',
    numericOnly: true,
    needsOrderingColumn: false,
    rollup: { combine: total, exact: true },
  },
  avg: {
    label: 'avg',
    preservesColumnType: true,
    aliasPrefix: 'AVG',
    numericOnly: true,
    needsOrderingColumn: false,
    // A mean of per-group means weights every group equally.
    rollup: { combine: (values) => total(values) / values.length, exact: false },
  },
  median: {
    label: 'median',
    preservesColumnType: true,
    aliasPrefix: 'MEDIAN',
    numericOnly: true,
    needsOrderingColumn: false,
    // A median of per-group medians is not the median.
    rollup: null,
  },
  min: {
    label: 'min',
    preservesColumnType: true,
    aliasPrefix: 'MIN',
    numericOnly: false,
    needsOrderingColumn: false,
    rollup: { combine: (values) => Math.min(...values), exact: true },
  },
  max: {
    label: 'max',
    preservesColumnType: true,
    aliasPrefix: 'MAX',
    numericOnly: false,
    needsOrderingColumn: false,
    rollup: { combine: (values) => Math.max(...values), exact: true },
  },
  count: {
    label: 'count',
    preservesColumnType: false,
    aliasPrefix: 'COUNT',
    numericOnly: false,
    needsOrderingColumn: false,
    // Per-group counts add up.
    rollup: { combine: total, exact: true },
  },
  count_distinct: {
    label: 'count_distinct',
    preservesColumnType: false,
    aliasPrefix: 'COUNT_DISTINCT',
    numericOnly: false,
    needsOrderingColumn: false,
    // Distinct counts only add up when no value appears in two groups.
    rollup: { combine: total, exact: false },
  },
  arg_max: {
    label: 'latest',
    preservesColumnType: true,
    aliasPrefix: 'LATEST',
    numericOnly: false,
    needsOrderingColumn: true,
    rollup: null,
  },
  arg_min: {
    label: 'earliest',
    preservesColumnType: true,
    aliasPrefix: 'EARLIEST',
    numericOnly: false,
    needsOrderingColumn: true,
    rollup: null,
  },
} as const satisfies Record<string, AggregationSpec>;

export type Aggregation = keyof typeof AGGREGATIONS;

/** Every aggregation, in menu order. */
export const AGGREGATION_NAMES = Object.keys(AGGREGATIONS) as Aggregation[];

export function isAggregation(value: string | undefined): value is Aggregation {
  return value !== undefined && Object.prototype.hasOwnProperty.call(AGGREGATIONS, value);
}

export function getAggregationSpec(value: string | undefined): AggregationSpec | undefined {
  return isAggregation(value) ? AGGREGATIONS[value] : undefined;
}

/**
 * Aggregations offered in the plain field menu.
 *
 * arg_max/arg_min are excluded: they are meaningless without an ordering column,
 * so the menu offers them through a dedicated "Latest/Earliest value by …"
 * submenu instead.
 */
export function menuAggregations(isNumeric: boolean): Aggregation[] {
  return AGGREGATION_NAMES.filter((name) => {
    const spec = AGGREGATIONS[name];
    if (spec.needsOrderingColumn) return false;
    return isNumeric || !spec.numericOnly;
  });
}

/** Uppercase token for a measure's result column, e.g. `SUM` -> `SUM(sales)`. */
export function aggregationAliasPrefix(value: string): string {
  return getAggregationSpec(value)?.aliasPrefix ?? value.toUpperCase();
}

/** Short display label for chips and menus, e.g. `latest` for arg_max. */
export function aggregationLabel(value: string): string {
  return getAggregationSpec(value)?.label ?? value;
}
