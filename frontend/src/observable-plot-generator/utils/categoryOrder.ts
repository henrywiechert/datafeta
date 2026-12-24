// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only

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

/** The distinct values of a column in natural order. */
export function sortedUniqueValues(rows: any[], column: string): any[] {
  const seen = new Map<any, any>();
  for (const row of rows) {
    const key = categoryIdentity(row[column]);
    if (!seen.has(key)) seen.set(key, row[column]);
  }
  const values = Array.from(seen.values());
  try {
    values.sort(compareCategoryValues);
  } catch {
    // Keep insertion order if comparison fails for complex values.
  }
  return values;
}
