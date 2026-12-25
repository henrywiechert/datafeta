// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { CategoryOrder, CategoryOrders, Field } from '../../types';
import { getResultColumnName } from '../../utils/fieldUtils';
import { categoryValueKey } from './categoryColors';

function parseNumeric(v: unknown): number | null {
  if (typeof v === 'number') return Number.isNaN(v) ? null : v;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (trimmed === '') return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

/**
 * Natural order of the values of a discrete field, on axes, facets and legends:
 * numbers and numeric strings ascending, strings in natural order ("item2"
 * before "item10"), dates chronologically, nulls last.
 */
export function compareCategoryValues(a: any, b: any): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() - b.getTime();
  }
  const numA = parseNumeric(a);
  const numB = parseNumeric(b);
  if (numA !== null && numB !== null) {
    return numA - numB;
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/** Identity of a category value: dates compare by time, not by reference. */
export const categoryIdentity = (value: any) => (value instanceof Date ? value.getTime() : value);

/** The order the sheet has for a field; undefined means ascending. */
export function categoryOrderOf(orders: CategoryOrders | undefined, field: Field): CategoryOrder | undefined {
  return orders?.[getResultColumnName(field)];
}

/** Compares category values in the given order. Empty values come last, unless a manual order lists them. */
export function createCategoryComparator(order: CategoryOrder | undefined): (a: any, b: any) => number {
  if (order?.mode === 'desc') {
    return (a, b) => (a == null || b == null ? compareCategoryValues(a, b) : compareCategoryValues(b, a));
  }
  if (order?.mode === 'manual' && order.values) {
    const rankByKey = new Map(order.values.map((key, index) => [key, index]));
    const rankOf = (value: any) => rankByKey.get(categoryValueKey(value)) ?? rankByKey.size;
    return (a, b) => rankOf(a) - rankOf(b) || compareCategoryValues(a, b);
  }
  return compareCategoryValues;
}

/** The distinct values of a column in the given order; by default ascending. */
export function sortedUniqueValues(rows: any[], column: string, order?: CategoryOrder): any[] {
  const seen = new Map<any, any>();
  for (const row of rows) {
    const key = categoryIdentity(row[column]);
    if (!seen.has(key)) seen.set(key, row[column]);
  }
  const values = Array.from(seen.values());
  try {
    values.sort(createCategoryComparator(order));
  } catch {
    // Keep insertion order if comparison fails for complex values.
  }
  return values;
}

/**
 * Categories in the order chosen with "sort by value": by the category totals
 * of the first of `measures` that has a sort order. Unchanged without one.
 */
export function sortCategoriesByMeasure(
  categories: any[],
  data: any[],
  categoryColumn: string,
  measures: Field[],
): any[] {
  const measure = measures.find((m) => m.barSortOrder && m.barSortOrder !== 'none');
  if (!measure) return categories;

  const measureName = getResultColumnName({ ...measure, aggregation: measure.aggregation || 'sum' });
  const totals = new Map<any, number>();
  for (const row of data) {
    const value = row[measureName];
    if (typeof value !== 'number' || !isFinite(value)) continue;
    const key = categoryIdentity(row[categoryColumn]);
    totals.set(key, (totals.get(key) ?? 0) + value);
  }
  const totalOf = (category: any) => totals.get(categoryIdentity(category)) ?? 0;
  const direction = measure.barSortOrder === 'asc' ? 1 : -1;
  return [...categories].sort((a, b) => direction * (totalOf(a) - totalOf(b)));
}

/**
 * Where categories are moved: to an end, past the next category in one direction,
 * or before the category at index `to` of the scale (its length: behind the last one).
 */
export type CategoryMove = 'start' | 'back' | 'forward' | 'end' | { to: number };

/**
 * A new manual order, as value keys, after moving categories. Several ones move
 * as a block.
 *
 * `all` are the field's values in their current order, `shown` those on the
 * scale: "back" and "forward" go past a category the user sees. Values only
 * `stored` knows (a filter hides them) stay behind the one they followed.
 */
export function moveCategories({ stored = [], all, shown, moved, move }: {
  stored?: string[];
  all: any[];
  shown: any[];
  moved: any[];
  move: CategoryMove;
}): string[] {
  const movedKeys = new Set(moved.map(categoryValueKey));
  const allKeys = all.map(categoryValueKey);
  const shownKeys = shown.map(categoryValueKey);
  const block = allKeys.filter((key) => movedKeys.has(key));
  const rest = allKeys.filter((key) => !movedKeys.has(key));

  const isMoved = (key: string) => movedKeys.has(key);
  const staysShown = (key: string) => !movedKeys.has(key);
  /** The place in `rest` before or behind a category of the scale; undefined if there is none. */
  const before = (key: string | undefined) => (key === undefined ? undefined : rest.indexOf(key));
  const behind = (key: string | undefined) => (key === undefined ? undefined : rest.indexOf(key) + 1);
  const firstMoved = shownKeys.findIndex(isMoved);
  const lastMoved = shownKeys.length - 1 - [...shownKeys].reverse().findIndex(isMoved);

  let target: number;
  if (move === 'start') target = 0;
  else if (move === 'end') target = rest.length;
  else if (move === 'back') target = before(shownKeys[firstMoved - 1]) ?? 0;
  else if (move === 'forward') target = behind(shownKeys.slice(lastMoved + 1)[0]) ?? rest.length;
  else {
    target = before(shownKeys.slice(move.to).find(staysShown))
      ?? behind(shownKeys.slice(0, move.to).filter(staysShown).pop())
      ?? 0;
  }

  const result = [...rest.slice(0, target), ...block, ...rest.slice(target)];
  const present = new Set(result);
  stored.forEach((key, index) => {
    if (present.has(key)) return;
    present.add(key);
    result.splice(index === 0 ? 0 : result.indexOf(stored[index - 1]) + 1, 0, key);
  });
  return result;
}
