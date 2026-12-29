// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Shared datetime DISPLAY formatter.
 *
 * Single source of truth for turning datetime-ish values (epoch numbers,
 * bigints, Date instances, ISO-like strings) into human-readable, ISO-8601
 * strings for the UI (tooltips, axis ticks, table cells).
 *
 * Display plane only: output MUST NOT be fed back into SQL, grouping, cache,
 * or filter keys. Defaults to UTC so it stays consistent with axis/table
 * rendering and never shifts values by the viewer's timezone.
 */

import type { DateTimePart } from '../types';

export type DisplayTimeZone = 'UTC' | 'local';
export type DisplayPrecision = 'second' | 'ms' | 'us' | 'auto';

export interface DateTimeDisplayOptions {
  /** Timezone used to render components. Defaults to 'UTC'. */
  timeZone?: DisplayTimeZone;
  /**
   * Sub-second precision shown after the seconds. Defaults to 'second'.
   * 'auto' shows only the precision the value actually carries, so whole-second
   * values stay unchanged and a µs value is not padded with fabricated zeros.
   */
  precision?: DisplayPrecision;
  /** When true, values exactly at midnight render as date-only (used by axis ticks). */
  collapseMidnight?: boolean;
}

function pad(n: number, width: number): string {
  return n.toString().padStart(width, '0');
}

/**
 * Detect the epoch unit from magnitude and return the milliseconds (for Date
 * construction) plus the microsecond fraction of the second (0-999999).
 * Handles seconds, milliseconds, microseconds, and nanoseconds.
 */
export function epochToComponents(num: number): { ms: number; microsFraction: number } | null {
  if (!Number.isFinite(num)) return null;
  const abs = Math.abs(num);
  let ms: number;
  let microsFraction: number;
  if (abs >= 1e18) {
    ms = num / 1_000_000;
    microsFraction = Math.abs(Math.trunc(num / 1000) % 1_000_000);
  } else if (abs >= 1e15) {
    ms = num / 1000;
    microsFraction = Math.abs(Math.trunc(num) % 1_000_000);
  } else if (abs >= 1e12) {
    // milliseconds — may carry sub-ms precision as a fractional part
    // (apache-arrow returns epoch-ms floats like 1762955629225.794 for µs data)
    ms = num;
    const msInSecond = Math.abs(Math.trunc(num) % 1000);
    const subMsFraction = Math.abs(num) % 1;
    microsFraction = msInSecond * 1000 + Math.round(subMsFraction * 1000);
  } else {
    ms = num * 1000;
    microsFraction = 0;
  }
  const d = new Date(ms);
  return Number.isFinite(d.getTime()) ? { ms, microsFraction } : null;
}

const SUB_MS_MICROS = Symbol('subMillisecondMicros');

const mod = (a: number, b: number): number => ((a % b) + b) % b;

/**
 * A Date that keeps the microseconds a JS Date cannot hold.
 *
 * A JS Date only has millisecond resolution, but our sources (ClickHouse
 * DateTime64(6), Timestamp(p), epoch-µs/ns columns) carry more. A PreciseDate
 * is a real Date: getters, `getTime()`, `toISOString()` and JSON stay at the
 * whole millisecond. Its NUMERIC value (`valueOf`, hence `+d`, `d < e`, d3 /
 * Observable Plot scales, InternMap keys) is the fractional epoch millisecond,
 * so two values in the same millisecond sort apart and plot at distinct
 * positions on a time axis. Float64 resolves ~0.25 µs at present-day epochs.
 *
 * Only values with a sub-millisecond part are PreciseDates; whole-millisecond
 * values stay plain Dates, so data without µs is untouched.
 *
 * The precision is lost when a Date is reconstructed (`new Date(d)`, an
 * Observable Plot bin/interval transform, a JSON round trip). Callers then
 * degrade to millisecond precision, which is the right answer for a binned
 * value anyway.
 */
export class PreciseDate extends Date {
  constructor(wholeMs: number, subMillisecondMicros: number) {
    super(wholeMs);
    // Symbol slot rather than a class field: invisible to Object.keys/JSON,
    // and independent of how Babel/tsc emit field declarations.
    (this as unknown as Record<symbol, number>)[SUB_MS_MICROS] = subMillisecondMicros;
  }

  /** Microseconds past `getTime()` (1-999). */
  get subMillisecondMicros(): number {
    return (this as unknown as Record<symbol, number>)[SUB_MS_MICROS];
  }

  valueOf(): number {
    return this.getTime() + this.subMillisecondMicros / 1000;
  }
}

/** Microsecond-of-second (0-999999) carried by a PreciseDate; undefined for a plain Date. */
export function readMicrosFraction(d: Date): number | undefined {
  return d instanceof PreciseDate
    ? mod(d.getTime(), 1000) * 1000 + d.subMillisecondMicros
    : undefined;
}

function preciseDate(wholeMs: number, subMillisecondMicros: number): Date | null {
  const d = subMillisecondMicros === 0 ? new Date(wholeMs) : new PreciseDate(wholeMs, subMillisecondMicros);
  return Number.isFinite(d.getTime()) ? d : null;
}

function dateFromEpochMicros(micros: number): Date | null {
  const us = Math.round(micros);
  const wholeMs = Math.floor(us / 1000);
  return preciseDate(wholeMs, us - wholeMs * 1000);
}

/** Epoch number of unknown unit -> Date, keeping microseconds (see PreciseDate). */
export function epochToPreciseDate(num: number): Date | null {
  const c = epochToComponents(num);
  if (!c) return null;
  // The heuristic's fraction is magnitude-based, so only trust it after 1970.
  return preciseDate(Math.trunc(c.ms), c.ms >= 0 ? c.microsFraction % 1000 : 0);
}

export type EpochUnit = 's' | 'ms' | 'us' | 'ns';

/**
 * Epoch -> Date for a KNOWN unit (e.g. from the Arrow schema), keeping
 * microseconds (see PreciseDate); a fractional 'ms' value keeps its fraction.
 * Unlike the magnitude heuristic in `epochToComponents`, this is correct for
 * every date, including those within ~30 years of 1970 where the units overlap
 * in magnitude.
 */
export function epochUnitToPreciseDate(num: number, unit: EpochUnit): Date | null {
  if (!Number.isFinite(num)) return null;
  switch (unit) {
    case 's':
      return dateFromEpochMicros(num * 1_000_000);
    case 'ms':
      return dateFromEpochMicros(num * 1000);
    case 'us':
      return dateFromEpochMicros(num);
    case 'ns':
      return dateFromEpochMicros(Math.floor(num / 1000));
  }
}

export function epochToDate(num: number): Date | null {
  return epochToPreciseDate(num);
}

/** Like `toISOString()`, but with the microseconds of a PreciseDate. */
export function toPreciseISOString(date: Date): string {
  const iso = date.toISOString();
  return date instanceof PreciseDate
    ? `${iso.slice(0, -1)}${String(date.subMillisecondMicros).padStart(3, '0')}Z`
    : iso;
}

const DATE_TIME_WITHOUT_ZONE_RE = /^\s*(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*$/;

/**
 * Datetime text -> Date, or null. Use this instead of `new Date(text)` or
 * `Date.parse(text)`, which read ISO-like text without a time zone as the
 * browser's local time: here it is UTC, as everywhere in the app. Text with a
 * zone and date-only text (UTC by definition) keep their meaning.
 */
export function parseDateTimeText(text: string): Date | null {
  const match = DATE_TIME_WITHOUT_ZONE_RE.exec(text);
  const date = new Date(match ? `${match[1]}T${match[2]}Z` : text);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** `parseDateTimeText` that keeps microseconds (see PreciseDate). */
export function parsePreciseDateTimeText(text: string): Date | null {
  const date = parseDateTimeText(text);
  const micros = /:\d{2}\.\d{3}(\d{1,3})/.exec(text)?.[1];
  return date && micros ? preciseDate(date.getTime(), Number(micros.padEnd(3, '0'))) : date;
}

/**
 * Resolve a raw value to a Date plus its microsecond fraction of the second.
 * Numbers/bigints use magnitude-based epoch heuristics; Date/string keep their
 * native millisecond resolution (fraction = ms * 1000).
 */
function resolveDateAndMicros(value: unknown): { date: Date; microsFraction: number } | null {
  if (value === null || value === undefined) return null;

  if (typeof value === 'number' || typeof value === 'bigint') {
    const num = Number(value);
    const comps = epochToComponents(num);
    if (!comps) return null;
    return { date: new Date(comps.ms), microsFraction: comps.microsFraction };
  }

  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'string') {
    date = parseDateTimeText(value);
  }

  if (!date || !Number.isFinite(date.getTime())) return null;
  // Prefer a fraction carried over from the original epoch value; a bare Date
  // only holds millisecond resolution, so scale that up as the fallback.
  const carried = readMicrosFraction(date);
  return {
    date,
    microsFraction: carried ?? date.getUTCMilliseconds() * 1000,
  };
}

interface Components {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
  seconds: number;
}

function extractComponents(date: Date, timeZone: DisplayTimeZone): Components {
  if (timeZone === 'local') {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hours: date.getHours(),
      minutes: date.getMinutes(),
      seconds: date.getSeconds(),
    };
  }
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hours: date.getUTCHours(),
    minutes: date.getUTCMinutes(),
    seconds: date.getUTCSeconds(),
  };
}

/** Length of "YYYY-MM-DD HH:mm:ss" that tells the periods of a timeline apart. */
const TIMELINE_TEXT_LENGTH: Partial<Record<DateTimePart, number>> = {
  year: 4,
  month: 7,
  week: 10,
  day: 10,
  weekday: 10,
  hour: 16,
  minute: 16,
  second: 19,
};

/** The start of a period on a timeline, without what is the same for every period: "2025-01" for a month. */
export function formatTimelineValue(value: unknown, part: DateTimePart): string | null {
  return formatDateTimeDisplay(value, { precision: 'auto' })?.slice(0, TIMELINE_TEXT_LENGTH[part]) ?? null;
}

/** Narrowest precision that still shows everything the value carries. */
function autoPrecision(microsFraction: number): DisplayPrecision {
  if (microsFraction % 1000 !== 0) return 'us';
  if (microsFraction !== 0) return 'ms';
  return 'second';
}

/**
 * Format a datetime-ish value for display. Returns `null` when the value cannot
 * be interpreted as a date, so callers can fall back to their own rendering.
 */
export function formatDateTimeDisplay(
  value: unknown,
  options: DateTimeDisplayOptions = {},
): string | null {
  const { timeZone = 'UTC', precision = 'second', collapseMidnight = false } = options;

  const resolved = resolveDateAndMicros(value);
  if (!resolved) return null;

  const { date, microsFraction } = resolved;
  const c = extractComponents(date, timeZone);

  const datePart = `${c.year}-${pad(c.month, 2)}-${pad(c.day, 2)}`;

  if (collapseMidnight && c.hours === 0 && c.minutes === 0 && c.seconds === 0) {
    return datePart;
  }

  let out = `${datePart} ${pad(c.hours, 2)}:${pad(c.minutes, 2)}:${pad(c.seconds, 2)}`;

  const effective = precision === 'auto' ? autoPrecision(microsFraction) : precision;

  if (effective === 'ms') {
    out += `.${pad(Math.floor(microsFraction / 1000), 3)}`;
  } else if (effective === 'us') {
    out += `.${pad(microsFraction, 6)}`;
  }

  return out;
}
