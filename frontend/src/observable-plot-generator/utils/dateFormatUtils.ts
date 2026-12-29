// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Date formatting utilities for Observable Plot axes.
 * Provides concise, readable date labels instead of verbose Date.toString() output.
 */

import { formatDateTimeDisplay, formatTimelineValue, parseDateTimeText } from '../../datetime/datetimeDisplayFormat';
import { timelinePartOf, type DateTimeCarrier } from '../../datetime/datetimeSemantics';

/**
 * Format a date for axis tick labels.
 * Produces a concise UTC ISO-like format: "YYYY-MM-DD" at midnight, otherwise
 * "YYYY-MM-DD HH:mm:ss". Seconds are always shown for consistency.
 */
export function formatDateTick(date: Date | number | string): string {
  if (date === null || date === undefined) return '';
  return formatDateTimeDisplay(date, { collapseMidnight: true }) ?? String(date);
}

/**
 * Label of a date on a category axis. It also identifies the category, so
 * milliseconds are shown where there are any: without them, all categories of a
 * second would become one. Midnight is written as the date alone, unless
 * `keepMidnight` is set (see `dateCategoryFormatOf`).
 */
export function formatDateCategory(date: Date, keepMidnight = false): string {
  if (date.getUTCMilliseconds() !== 0) return formatDateTimeDisplay(date, { precision: 'ms' }) ?? String(date);
  return keepMidnight ? formatDateTimeDisplay(date) ?? String(date) : formatDateTick(date);
}

/**
 * Label of a date that is a category of `field`, in UTC like everywhere in the
 * app: a period of a timeline cut to its unit ("2025-01" for a month), any
 * other date as `formatDateCategory` writes it.
 */
export function formatDateCategoryOf(date: Date, field?: DateTimeCarrier | null): string {
  const timelinePart = timelinePartOf(field);
  return (timelinePart && formatTimelineValue(date, timelinePart)) || formatDateCategory(date);
}

const DAY_MS = 86_400_000;

/**
 * How the dates that are the categories of `field` are written, given all of
 * them. Like `formatDateCategoryOf`, but midnight keeps its time if another
 * category has a time: among "23:55:00" and "00:05:00" a date alone would read
 * as a whole day. Days alone stay dates. `hasTimes` says so where `values` are
 * a part of the categories only (the axis of one facet).
 */
export function dateCategoryFormatOf(
  values: readonly unknown[],
  field?: DateTimeCarrier | null,
  hasTimes: boolean = datesHaveTimes(values),
): (date: Date) => string {
  const timelinePart = timelinePartOf(field);
  return (date) => (timelinePart && formatTimelineValue(date, timelinePart)) || formatDateCategory(date, hasTimes);
}

const hasTime = (value: unknown) => value instanceof Date && value.getTime() % DAY_MS !== 0;

/** Whether one of the values is a date with a time of day. */
export function datesHaveTimes(values: readonly unknown[]): boolean {
  return values.some(hasTime);
}

const columnTimes = new WeakMap<readonly any[], Map<string, boolean>>();

/** `datesHaveTimes` for a column of the rows of a chart, looked at once: every cell of the chart asks. */
export function columnHasTimes(rows: readonly any[], column: string): boolean {
  let columns = columnTimes.get(rows);
  if (!columns) columnTimes.set(rows, (columns = new Map()));
  let hasTimes = columns.get(column);
  if (hasTimes === undefined) {
    hasTimes = rows.some((row) => hasTime(row?.[column]));
    columns.set(column, hasTimes);
  }
  return hasTimes;
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

function toTickDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return parseDateTimeText(value);
  const d = value instanceof Date ? value : new Date(value as any);
  return Number.isFinite(d.getTime()) ? d : null;
}

function utcDay(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

type TickPrecision = 'year' | 'month' | 'day' | 'minute' | 'second' | 'millisecond';

/** The coarsest unit that still tells every tick apart (ticks sit on nice boundaries). */
function tickPrecision(ticks: Date[]): TickPrecision {
  if (ticks.some((d) => d.getUTCMilliseconds() !== 0)) return 'millisecond';
  if (ticks.some((d) => d.getUTCSeconds() !== 0)) return 'second';
  if (ticks.some((d) => d.getUTCHours() !== 0 || d.getUTCMinutes() !== 0)) return 'minute';
  if (ticks.some((d) => d.getUTCDate() !== 1)) return 'day';
  if (ticks.some((d) => d.getUTCMonth() !== 0)) return 'month';
  return 'year';
}

function formatTimeOfDay(d: Date, precision: TickPrecision): string {
  const hm = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  if (precision === 'minute') return hm;
  const hms = `${hm}:${pad(d.getUTCSeconds())}`;
  return precision === 'second' ? hms : `${hms}.${pad(d.getUTCMilliseconds(), 3)}`;
}

/**
 * Tick formatter for continuous time axes (Observable Plot calls it with
 * `(value, index, ticks)`).
 *
 * Unlike `formatDateTick`, which always prints the full timestamp, this sizes the
 * label to the tick step so a 5-minute span reads "12:27:30" rather than a row of
 * overlapping "2026-01-16 12:27:30". Intra-day ticks show the time only, with the
 * date on a second line at the first tick and wherever the day changes. Longer
 * spans collapse to "YYYY-MM-DD", "YYYY-MM" or "YYYY".
 */
export function formatDateAxisTick(value: unknown, index?: number, ticks?: ArrayLike<unknown>): string {
  const d = toTickDate(value);
  if (!d) return value === null || value === undefined ? '' : String(value);

  const tickDates = ticks ? Array.from(ticks, toTickDate).filter((t): t is Date => t !== null) : [];
  if (tickDates.length < 2) return formatDateTick(d);

  const precision = tickPrecision(tickDates);
  if (precision === 'year') return String(d.getUTCFullYear());
  if (precision === 'month') return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
  if (precision === 'day') return utcDay(d);

  const time = formatTimeOfDay(d, precision);
  const i = index ?? 0;
  const prev = i > 0 ? toTickDate(ticks![i - 1]) : null;
  const showDate = !prev || Math.floor(prev.getTime() / DAY_MS) !== Math.floor(d.getTime() / DAY_MS);
  return showDate ? `${time}\n${utcDay(d)}` : time;
}

