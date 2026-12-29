// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Date/time conversion utilities for ChartArea
 *
 * Pure functions that convert between epoch-like numeric values, Date objects,
 * and integer "parts" (year, month, day, etc.) used by the backend extraction
 * functions (e.g. ClickHouse `toDayOfMonth`).
 */

import type { DateTimePart } from '../../../../types';
import { epochToPreciseDate, parseDateTimeText } from '../../../../datetime/datetimeDisplayFormat';

/** Convert an epoch-like number to a Date using magnitude heuristics (s/ms/µs/ns). */
export const epochToDate = epochToPreciseDate;

/** A Date, epoch number, BigInt or ISO string as a Date; null for anything else. */
function toValidDate(val: any): Date | null {
  let d: Date | null = null;
  if (val instanceof Date) {
    d = val;
  } else if (typeof val === 'bigint') {
    // Same epoch heuristic as normalizeTimelineData
    const num = Number(val);
    if (Number.isFinite(num)) d = epochToDate(num);
  } else if (typeof val === 'number' && Number.isFinite(val)) {
    d = epochToDate(val);
  } else if (typeof val === 'string') {
    d = parseDateTimeText(val);
  }
  return d && !isNaN(d.getTime()) ? d : null;
}

/** A value of a timeline as a Date, unchanged if it is none (NULL). */
export const toTimelineDate = (val: any): any => toValidDate(val) ?? val;

/**
 * Convert a value (potentially a Date, epoch number, BigInt, or ISO string)
 * to the integer that the backend's DISTINCT extraction function expects
 * (e.g. toDayOfMonth → 14).
 *
 * Returns the value unchanged when no conversion is applicable.
 */
export function toDatePartInteger(val: any, part: DateTimePart): any {
  // Already a small integer from distinct mode (e.g. day 1-31, hour 0-23)
  if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 9999) {
    return val;
  }

  const d = toValidDate(val);
  if (!d) return val;

  switch (part) {
    case 'year': return d.getUTCFullYear();
    case 'month': return d.getUTCMonth() + 1;        // 1-12
    case 'week': {
      // ISO week-of-year 1–53 (Monday-based), matching ClickHouse toISOWeek / DuckDB EXTRACT(WEEK)
      const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      const dayNum = target.getUTCDay() || 7; // Mon=1 … Sun=7
      target.setUTCDate(target.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
      return Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    }
    case 'day': return d.getUTCDate();                // 1-31
    case 'weekday': {
      // ISO weekday: Mon=1 … Sun=7 (matches ClickHouse toDayOfWeek)
      const jsDay = d.getUTCDay(); // 0=Sun
      return jsDay === 0 ? 7 : jsDay;
    }
    case 'hour': return d.getUTCHours();
    case 'minute': return d.getUTCMinutes();
    case 'second': return d.getUTCSeconds();
    case 'millisecond': return d.getUTCMilliseconds();
    default: return val;
  }
}
