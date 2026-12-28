// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { parsePreciseDateTimeText, PreciseDate, toPreciseISOString } from '../datetime/datetimeDisplayFormat';

export const filterValueKey = (value: unknown): string => {
  if (value === null || value === undefined) return '__NULL__';

  const stringValue = String(value);
  if (
    stringValue.length >= 19
    && stringValue[10] === 'T'
    && stringValue[4] === '-'
    && stringValue[13] === ':'
  ) {
    return stringValue.replace('T', ' ');
  }

  return stringValue;
};

const STARTS_WITH_DATE_RE = /^\d{4}-\d{2}-\d{2}/;

/**
 * Key of a value of a filter on whole dates. The chart picks Dates, a saved
 * sheet holds them as "…T00:00:00.000Z", and the value list has "2025-01-02" or
 * "2025-01-02T00:00:00": the same moment gets the same key, to the microsecond.
 */
export const dateFilterValueKey = (value: unknown): string => {
  const date = typeof value === 'string' && STARTS_WITH_DATE_RE.test(value) ? parsePreciseDateTimeText(value) : value;
  return date instanceof Date && !Number.isNaN(date.getTime()) ? String(date.valueOf()) : filterValueKey(value);
};

/**
 * Values picked in the chart as a filter stores them. JSON cuts a timestamp to
 * milliseconds, and the database would then find no row with microseconds.
 */
export const toFilterValues = (values: any[]): any[] =>
  values.map((value) => (value instanceof PreciseDate ? toPreciseISOString(value) : value));

/** Dates of a filter as its value list writes them; those not in the list stay as they are. */
export const asListedDates = (values: any[], listed: any[]): any[] => {
  const listedByKey = new Map(listed.map((value) => [dateFilterValueKey(value), value]));
  return values.map((value) => listedByKey.get(dateFilterValueKey(value)) ?? value);
};

export const deduplicateFilterValues = <T>(values: T[]): T[] => {
  const seen = new Set<string>();

  return values.filter((value) => {
    const key = filterValueKey(value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Text shown for a value in a filter's value list. */
export const displayFilterValue = (value: unknown): string =>
  value === null || value === undefined ? '(null)' : String(value);

/** Numeric order when every non-null value is numeric, otherwise alphabetic; nulls last. */
export const sortFilterValues = <T>(values: T[]): T[] => {
  const sorted = [...values];
  const nonNull = sorted.filter((v) => v !== null && v !== undefined);
  const allNumeric = nonNull.length > 0 && nonNull.every((v) => {
    const num = Number(v);
    return !isNaN(num) && isFinite(num);
  });
  const isNull = (v: T) => v === null || v === undefined;
  sorted.sort((a, b) => {
    if (isNull(a)) return 1;
    if (isNull(b)) return -1;
    return allNumeric ? Number(a) - Number(b) : String(a).localeCompare(String(b));
  });
  return sorted;
};

/**
 * The value to store when a value from the list gets selected. A saved selection
 * may hold numbers while the list comes back as strings (or vice versa), so a
 * string is stored as a number when the selection already uses numbers. Only when
 * the number keeps the same key: Number('') and Number(' ') are 0, and '007' /
 * '1e3' would also change identity, so the value would never match again.
 */
export const normalizeFilterValueForSelection = (value: any, selectionPrefersNumber: boolean): any => {
  if (value === null || value === undefined) return value;
  if (selectionPrefersNumber && typeof value === 'string') {
    const n = Number(value);
    if (Number.isFinite(n) && filterValueKey(n) === filterValueKey(value)) return n;
  }
  return value;
};

/**
 * The selection with one value toggled. Matching is by key, so removing drops
 * every entry that stands for the value ("1" and 1 alike).
 */
export const toggleFilterValue = (selectedValues: any[], value: any): any[] => {
  const key = filterValueKey(value);
  if (selectedValues.some((v) => filterValueKey(v) === key)) {
    return selectedValues.filter((v) => filterValueKey(v) !== key);
  }
  const prefersNumber = selectedValues.some((v) => typeof v === 'number');
  return [...selectedValues, normalizeFilterValueForSelection(value, prefersNumber)];
};
