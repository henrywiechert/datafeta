// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * The categories of a histogram: all bins from the first to the last one.
 *
 * A query returns only bins with rows, so a gap in the data would disappear from
 * the axis.
 */
import { binIndexOfStart, binStart } from '../../utils/binningUtils';
import { categoryIdentity } from './categoryOrder';

/**
 * Bins an axis is filled up to. One outlier far away would otherwise add
 * thousands of empty ones.
 */
export const MAX_FILLED_BINS = 500;

export interface BinCategories {
  categories: any[];
  /** Whether the bins follow each other without a gap, as on a scale. */
  complete: boolean;
  /** Number of bins without rows that are left out, as there are too many. */
  omitted: number;
}

/**
 * Add the bins without rows between those of `categories`. An empty value stays
 * last. Bins that are neither in ascending nor in descending order do not form a
 * scale and stay as they are.
 *
 * Above the limit the bins are only filled if most of them have rows anyway.
 */
export function fillEmptyBins(categories: any[], binWidth: number): BinCategories {
  const valueByIndex = new Map<number, any>();
  const others: any[] = [];
  const indices: number[] = [];
  for (const value of categories) {
    const index = binIndexOfStart(value, binWidth);
    if (index === null) {
      others.push(value);
    } else {
      valueByIndex.set(index, value);
      indices.push(index);
    }
  }
  const unchanged = { categories, complete: false, omitted: 0 };
  const isEmptyValue = (value: any) => value === null || value === undefined;
  // While the chart waits for the rows of a new width it still has the old bins.
  if (indices.length === 0 || !others.every(isEmptyValue)) return unchanged;

  const [first, last] = [indices[0], indices[indices.length - 1]];
  const step = first <= last ? 1 : -1;
  if (indices.some((index, i) => i > 0 && (index - indices[i - 1]) * step <= 0)) return unchanged;
  const count = Math.abs(last - first) + 1;
  const empty = count - indices.length;
  if (count > MAX_FILLED_BINS && empty > indices.length) return { ...unchanged, omitted: empty };
  if (empty === 0) return { ...unchanged, complete: true };

  const filled = Array.from({ length: count }, (_, i) => {
    const index = first + i * step;
    return valueByIndex.has(index) ? valueByIndex.get(index) : binStart(index, binWidth);
  });
  return { categories: [...filled, ...others], complete: true, omitted: 0 };
}

/** The part of `categories` from the first to the last one that `observed` has, and any empty value it has. */
export function binsBetweenObserved(categories: any[], observed: any[], binWidth: number): any[] {
  const seen = new Set(observed.map(categoryIdentity));
  const bins = categories.filter((value) => binIndexOfStart(value, binWidth) !== null);
  const shown = bins.map((value) => seen.has(categoryIdentity(value)));
  const first = shown.indexOf(true);
  const rest = categories.filter((value) => binIndexOfStart(value, binWidth) === null && seen.has(categoryIdentity(value)));
  return first < 0 ? rest : [...bins.slice(first, shown.lastIndexOf(true) + 1), ...rest];
}
