// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Typed DateTime value helpers to distinguish timeline vs categorical usage
 * and normalize values for band scales without heuristics scattered elsewhere.
 */
import { formatDateCategory } from '../observable-plot-generator/utils/dateFormatUtils';
import { parseDateTimeText } from './datetimeDisplayFormat';

const ISO_DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}(T|\s)\d{2}:\d{2}/;

type NormalizeArgs = {
  domain?: any[];
  rows?: any[];
  categoryColumn?: string;
};

type NormalizeResult = {
  domain?: any[];
  rows: any[];
  tickFormat?: (d: any) => string;
  hasDateLike: boolean;
};

function isDateLike(value: any): boolean {
  if (value instanceof Date) return true;
  if (typeof value === 'string' && ISO_DATE_TIME_RE.test(value)) {
    return parseDateTimeText(value) !== null;
  }
  return false;
}

function toDate(value: any): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === 'string') return parseDateTimeText(value);
  return null;
}

function toBandLabel(value: any): any {
  if (!isDateLike(value)) return value;
  const d = toDate(value);
  return d ? formatDateCategory(d) : value;
}

const ORIGINAL_CATEGORY = Symbol('originalCategory');

/** The value of `column` in a chart row, also where a band scale needed a label instead of the date. */
export function originalValue(row: any, column: string): any {
  const original = row?.[ORIGINAL_CATEGORY];
  return original?.column === column ? original.value : row?.[column];
}

/**
 * Normalize Date/ISO-like values for band scales. Returns normalized domain and rows
 * (copying rows only when needed, see `originalValue`) plus a tick formatter when date-like values exist.
 */
export function normalizeDateTimeForBand(args: NormalizeArgs): NormalizeResult {
  const { domain, rows = [], categoryColumn } = args;
  const hasDateDomain = Array.isArray(domain) && domain.some(isDateLike);
  const hasDateRows = Boolean(categoryColumn) && rows.some((r) => isDateLike(r?.[categoryColumn!]));
  const hasDateLike = Boolean(hasDateDomain || hasDateRows);

  const normalizedDomain = hasDateDomain && domain ? domain.map(toBandLabel) : domain;

  let normalizedRows = rows;
  if (hasDateRows && categoryColumn) {
    normalizedRows = rows.map((row) => {
      const val = row?.[categoryColumn];
      if (!isDateLike(val)) return row;
      const label = toBandLabel(val);
      return label === val
        ? row
        : { ...row, [categoryColumn]: label, [ORIGINAL_CATEGORY]: { column: categoryColumn, value: val } };
    });
  }

  const tickFormat = hasDateLike ? (v: any) => toBandLabel(v) : undefined;

  return {
    domain: normalizedDomain,
    rows: normalizedRows,
    tickFormat,
    hasDateLike,
  };
}

export { isDateLike as isDateLikeValue };
