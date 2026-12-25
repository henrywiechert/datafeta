// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { parseDateTimeText } from '../../../datetime/datetimeDisplayFormat';
import { cullRange } from '../../viewport/chartViewport';
import type { ViewportRange } from '../../viewport/chartViewport';
import type { LineBudget, LineOrientation, PreparedLineData, XKind } from './types';

export const LINE_POINT_BUDGET = 1_000;
const DISCRETE_LINE_MIN_POINTS_PER_SERIES = 200;
const LINE_DOT_BUDGET = 2_000;
export const DISCRETE_LINE_DOT_BUDGET = 5_000;

function computeLineBudget(splitsSeries: boolean): LineBudget {
  // Lines (and dots) can stack overflow when we render hundreds of thousands of points.
  // Dots are heavier than line segments so they get a separate (lower) cap.
  return {
    maxPoints: LINE_POINT_BUDGET,
    minPerSeries: splitsSeries ? DISCRETE_LINE_MIN_POINTS_PER_SERIES : 0,
    // 5_000 lets typical multi-series datasets (e.g. 200 countries x 25 years)
    // show every dot while still protecting against stack overflows.
    maxDots: splitsSeries ? DISCRETE_LINE_DOT_BUDGET : LINE_DOT_BUDGET,
  };
}

export function inferXKind(sampleValues: any[]): XKind {
  for (const v of sampleValues) {
    if (v instanceof Date) return 'time';
    if (typeof v === 'number' && Number.isFinite(v)) return 'number';
    if (typeof v === 'string') {
      const t = v.trim();
      if (!t) continue;
      // If it's a pure number string, treat as numeric.
      if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t)) return 'number';
      if (parseDateTimeText(t)) return 'time';
    }
  }
  return 'other';
}

/**
 * Numeric x value for sorting, binning and extents. Dates use valueOf, not
 * getTime: a PreciseDate carries µs there, and same-millisecond points must
 * keep their order or the line zig-zags back and forth within the millisecond.
 */
export function toXNumber(v: any, kind: XKind): number | null {
  if (kind === 'time') {
    if (v instanceof Date) return v.valueOf();
    if (typeof v === 'string') return parseDateTimeText(v)?.getTime() ?? null;
    return null;
  }
  if (kind === 'number') {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string') {
      const num = Number.parseFloat(v);
      return Number.isFinite(num) ? num : null;
    }
    if (v instanceof Date) return v.valueOf();
    return null;
  }
  // other: try best-effort numeric conversion, else null
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v instanceof Date) return v.valueOf();
  if (typeof v === 'string') {
    const date = parseDateTimeText(v);
    if (date) return date.getTime();
    const num = Number.parseFloat(v);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

type BinAcc = { first: any; sumX: number; sumY: number; cnt: number };

/** The averaged point of a bin; other columns come from the bin's first row. */
function binPoint(acc: BinAcc, xColumn: string, yColumn: string, xKind: XKind): any {
  const xAvg = acc.sumX / acc.cnt;
  return { ...acc.first, [xColumn]: xKind === 'time' ? new Date(xAvg) : xAvg, [yColumn]: acc.sumY / acc.cnt };
}

/**
 * Width of a pan-stable grid cell: `span / cells`, rounded up to a
 * quarter-octave step. It depends on the viewport span only, so panning keeps
 * the grid, and small zoom steps mostly do too.
 */
export function stableGridWidth(span: number, cells: number): number {
  return Math.pow(2, Math.ceil(Math.log2(span / cells) * 4) / 4);
}

/**
 * Bin-aggregate a sorted line series on a grid of `width` anchored at 0, so a
 * bin's point depends only on the rows inside that bin, never on where the
 * series or the cull window starts.
 */
function binOnGrid(rowsSorted: any[], xColumn: string, yColumn: string, xKind: XKind, width: number): any[] {
  const out: any[] = [];
  let acc: BinAcc | null = null;
  let accBin = NaN;
  for (const row of rowsSorted) {
    const x = toXNumber(row?.[xColumn], xKind);
    const y = row?.[yColumn];
    if (x == null || typeof y !== 'number' || !Number.isFinite(y)) continue;
    const bin = Math.floor(x / width);
    if (acc && bin === accBin) {
      acc.sumX += x;
      acc.sumY += y;
      acc.cnt += 1;
    } else {
      if (acc) out.push(binPoint(acc, xColumn, yColumn, xKind));
      acc = { first: row, sumX: x, sumY: y, cnt: 1 };
      accBin = bin;
    }
  }
  if (acc) out.push(binPoint(acc, xColumn, yColumn, xKind));
  return out;
}

/** First row per grid cell of `width` (plus the last row), for pan-stable dot thinning. */
function sampleOnGrid(rowsSorted: any[], xColumn: string, xKind: XKind, width: number): any[] {
  const out: any[] = [];
  let lastCell = NaN;
  for (const row of rowsSorted) {
    const x = toXNumber(row?.[xColumn], xKind);
    if (x == null) continue;
    const cell = Math.floor(x / width);
    if (cell !== lastCell) {
      out.push(row);
      lastCell = cell;
    }
  }
  // ensure last point present (helps hover at end)
  const last = rowsSorted[rowsSorted.length - 1];
  if (last && out[out.length - 1] !== last) out.push(last);
  return out;
}

/** Keys of the series with more than `limit` rows. */
function seriesWithMoreRowsThan(rows: any[], seriesColumns: readonly string[], limit: number): Set<string> {
  const dense = new Set<string>();
  if (rows.length <= limit) return dense;
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = seriesKeyOf(row, seriesColumns);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if (count > limit) dense.add(key);
  }
  return dense;
}

/**
 * Bin-aggregate a line series so we end up with ~one point per x "position".
 * This makes line charts readable (unlike scatter) and avoids vertical hairballs when x has many distinct values.
 *
 * For now we keep it simple: average Y per bin. (Min/max envelope is a follow-up.)
 */
function binAggregateLine(
  rowsSorted: any[],
  xColumn: string,
  yColumn: string,
  opts: {
    maxBins: number;
    xKind: XKind;
  }
): any[] {
  const n = rowsSorted.length;
  const { maxBins, xKind } = opts;
  if (n <= maxBins || maxBins <= 0) return rowsSorted;

  // Build numeric x values and global span
  let minX = Infinity;
  let maxX = -Infinity;
  const xs: Array<number | null> = new Array(n);
  for (let i = 0; i < n; i++) {
    const xNum = toXNumber(rowsSorted[i]?.[xColumn], xKind);
    xs[i] = xNum;
    if (xNum == null) continue;
    if (xNum < minX) minX = xNum;
    if (xNum > maxX) maxX = xNum;
  }
  if (minX === Infinity || maxX === -Infinity) {
    // Fallback: uniform stride sample
    const stride = Math.ceil(n / maxBins);
    const out: any[] = [];
    for (let i = 0; i < n; i += stride) out.push(rowsSorted[i]);
    if (out[out.length - 1] !== rowsSorted[n - 1]) out.push(rowsSorted[n - 1]);
    return out;
  }

  const span = maxX - minX;
  if (span === 0) {
    // All x identical -> just average y into a single point.
    let sumY = 0;
    let cnt = 0;
    for (const r of rowsSorted) {
      const y = r?.[yColumn];
      if (typeof y === 'number' && Number.isFinite(y)) {
        sumY += y;
        cnt++;
      }
    }
    const yAvg = cnt ? sumY / cnt : 0;
    const xVal = xKind === 'time' ? new Date(minX) : minX;
    return [{ ...rowsSorted[0], [xColumn]: xVal, [yColumn]: yAvg }];
  }

  const bins = Math.min(maxBins, n);
  const binWidth = span / bins;

  const accs: BinAcc[] = Array.from({ length: bins }, () => ({ first: null, sumX: 0, sumY: 0, cnt: 0 }));

  for (let i = 0; i < n; i++) {
    const xNum = xs[i];
    const y = rowsSorted[i]?.[yColumn];
    if (xNum == null) continue;
    if (typeof y !== 'number' || !Number.isFinite(y)) continue;
    let b = Math.floor((xNum - minX) / binWidth);
    if (b < 0) b = 0;
    if (b >= bins) b = bins - 1;
    const a = accs[b];
    if (a.cnt === 0) a.first = rowsSorted[i];
    a.sumX += xNum;
    a.sumY += y;
    a.cnt += 1;
  }

  const out: any[] = [];
  for (const a of accs) {
    if (a.cnt > 0) out.push(binPoint(a, xColumn, yColumn, xKind));
  }

  return out;
}

function sampleEvery<T>(arr: T[], maxCount: number): T[] {
  if (arr.length <= maxCount) return arr;
  const stride = Math.ceil(arr.length / maxCount);
  const out: T[] = [];
  for (let i = 0; i < arr.length; i += stride) out.push(arr[i]);
  // ensure last point present (helps hover at end)
  if (out[out.length - 1] !== arr[arr.length - 1]) out.push(arr[arr.length - 1]);
  return out;
}

/**
 * Convert a value to a comparable form for sorting (number, string, or null).
 * Handles Date (µs-precise via valueOf, see toXNumber), number, and string
 * (with numeric/date parsing).
 */
function toComparable(v: any): number | string | null {
  if (v instanceof Date) return v.valueOf();
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const num = Number.parseFloat(v);
    if (Number.isFinite(num)) return num;
    const date = parseDateTimeText(v);
    if (date) return date.getTime();
    return v; // fallback lexical
  }
  return null;
}

export function normalizeTooltipComparisonKey(value: any): string {
  if (value == null) return '__NULL__';
  if (value instanceof Date) return `__DATE__:${value.valueOf()}`;
  if (typeof value === 'number' && Number.isFinite(value)) return `__NUM__:${value}`;
  if (typeof value === 'string') return `__STR__:${value}`;
  if (typeof value === 'boolean') return `__BOOL__:${value}`;
  return `__OTHER__:${String(value)}`;
}

/**
 * Key of the line a row belongs to: its values in the series columns. With a
 * single column this is that column's comparison key.
 */
export function seriesKeyOf(row: any, seriesColumns: readonly string[]): string {
  return seriesColumns.map((column) => normalizeTooltipComparisonKey(row?.[column])).join('\u0000');
}

export function groupRowsBySeries(rows: any[], seriesColumns: readonly string[]): Map<string, any[]> {
  const groups = new Map<string, any[]>();
  for (const row of rows) {
    const key = seriesKeyOf(row, seriesColumns);
    const seriesRows = groups.get(key) || [];
    seriesRows.push(row);
    groups.set(key, seriesRows);
  }
  return groups;
}

/** Orders two toComparable keys: numbers by value, strings lexically, nulls last. */
function compareComparable(av: number | string | null, bv: number | string | null): number {
  if (av == null && bv == null) return 0;
  if (av == null) return 1;
  if (bv == null) return -1;
  if (typeof av === 'string' || typeof bv === 'string') return String(av).localeCompare(String(bv));
  return av - bv;
}

/**
 * Rows ordered by `column` (stable). Each row's key is computed once up front:
 * converting inside the comparator ran toComparable (and a PreciseDate's
 * valueOf) O(n log n) times, which dominated line charts with many rows.
 */
export function sortByColumn(rows: any[], column: string): any[] {
  const keys = rows.map((row) => toComparable(row[column]));
  const order = rows.map((_, i) => i);
  order.sort((i, j) => compareComparable(keys[i], keys[j]));
  return order.map((i) => rows[i]);
}

/** Assumes each group is ordered by the independent column, as produced by prepareLineData. */
export function lastRowPerSeries(groups: Map<string, any[]>): any[] {
  const out: any[] = [];
  for (const rows of Array.from(groups.values())) {
    if (rows.length > 0) out.push(rows[rows.length - 1]);
  }
  return out;
}

/**
 * Keep the rows of a sorted line inside `window`, plus each series' nearest row
 * on either side of it so lines still run off the plot edges.
 */
function cullSortedToWindow(
  rowsSorted: any[],
  independentColumn: string,
  xKind: XKind,
  seriesColumns: readonly string[],
  window: ViewportRange
): { inside: any[]; edges: any[] } {
  const inside: any[] = [];
  const before = new Map<string, any>();
  const after = new Map<string, any>();
  for (const row of rowsSorted) {
    const x = toXNumber(row?.[independentColumn], xKind);
    if (x == null) continue;
    if (x < window.min) {
      before.set(seriesKeyOf(row, seriesColumns), row);
    } else if (x > window.max) {
      const key = seriesKeyOf(row, seriesColumns);
      if (!after.has(key)) after.set(key, row);
    } else {
      inside.push(row);
    }
  }
  return { inside, edges: [...Array.from(before.values()), ...Array.from(after.values())] };
}

interface PrepareLineDataParams {
  data: any[];
  independentColumn: string;
  dependentColumn: string;
  /** Columns that split the data into separate lines; empty for a single line. */
  seriesColumns: readonly string[];
  orientation: LineOrientation;
  /** Pan/zoom window on the independent axis; rows far outside it are dropped before binning. */
  viewport?: ViewportRange;
}

// The faceted grid builds its sample cell and its first real cell from the same
// rows array, so the second call would redo the whole sort/bin pass. The last
// result per rows array is kept (weakly: it goes with the rows).
const preparedByRows = new WeakMap<any[], { key: string; prepared: PreparedLineData }>();

/**
 * The result is shared between callers with the same rows and parameters:
 * treat it as read-only.
 */
export function prepareLineData(params: PrepareLineDataParams): PreparedLineData {
  const { data, independentColumn, dependentColumn, seriesColumns, orientation, viewport } = params;
  if (!Array.isArray(data)) return computeLineData(params);

  const key = JSON.stringify([independentColumn, dependentColumn, seriesColumns, orientation, viewport?.min, viewport?.max]);
  const cached = preparedByRows.get(data);
  if (cached?.key === key) return cached.prepared;

  const prepared = computeLineData(params);
  preparedByRows.set(data, { key, prepared });
  return prepared;
}

function computeLineData(params: PrepareLineDataParams): PreparedLineData {
  const { data, independentColumn, dependentColumn, seriesColumns, orientation, viewport } = params;

  // Filter to finite numeric values for the dependent axis
  const clean = Array.isArray(data)
    ? data.filter((d) => Number.isFinite(d[dependentColumn]))
    : [];

  // Sort by the independent axis so the line flows correctly
  const cleanSorted = sortByColumn(clean, independentColumn);

  // ---- Auto bin-aggregation (line-specific) --------------------------------
  const splitsSeries = seriesColumns.length > 0;
  const budget = computeLineBudget(splitsSeries);
  const axisKind: XKind = inferXKind(cleanSorted.slice(0, 25).map(r => r?.[independentColumn]));

  // With a viewport, bin only the rows in its cull window so zooming in
  // reveals detail; the edge rows are added back unbinned afterwards.
  let windowSorted = cleanSorted;
  let edgeRows: any[] = [];
  let cullSpan: number | null = null;
  if (viewport && (axisKind === 'time' || axisKind === 'number')) {
    const cullWindow = cullRange(viewport);
    const culled = cullSortedToWindow(cleanSorted, independentColumn, axisKind, seriesColumns, cullWindow);
    windowSorted = culled.inside;
    edgeRows = culled.edges;
    cullSpan = cullWindow.max - cullWindow.min;
  }

  const maxBins = budget.maxPoints;
  let budgetedSorted = windowSorted;
  if (cullSpan != null) {
    // Panning must not move points that stay in view: bin on a grid fixed by
    // the viewport span, and pick the series to bin by their full row count
    // (not the count inside the moving window).
    const dense = seriesWithMoreRowsThan(cleanSorted, seriesColumns, maxBins);
    if (dense.size > 0) {
      const width = stableGridWidth(cullSpan, maxBins);
      const reduced: any[] = [];
      for (const [key, arr] of Array.from(groupRowsBySeries(windowSorted, seriesColumns).entries())) {
        if (dense.has(key)) reduced.push(...binOnGrid(arr, independentColumn, dependentColumn, axisKind, width));
        else reduced.push(...arr);
      }
      budgetedSorted = sortByColumn(reduced, independentColumn);
    }
  } else if (windowSorted.length > maxBins) {
    if (splitsSeries) {
      // Group by series, bin-aggregate each group separately
      const groups = groupRowsBySeries(windowSorted, seriesColumns);
      const reduced: any[] = [];
      for (const [, arr] of Array.from(groups.entries())) {
        // windowSorted is sorted, and grouping keeps each group's row order.
        reduced.push(...binAggregateLine(arr, independentColumn, dependentColumn, { maxBins, xKind: axisKind }));
      }
      budgetedSorted = sortByColumn(reduced, independentColumn);
    } else {
      budgetedSorted = binAggregateLine(windowSorted, independentColumn, dependentColumn, { maxBins, xKind: axisKind });
    }
    const chartLabel = orientation === 'horizontal' ? 'Line' : 'Vertical line';
    console.warn(`⚠️ ${chartLabel} bin-aggregate applied: ${windowSorted.length} → ${budgetedSorted.length} points (axisKind=${axisKind})`);
  }
  if (edgeRows.length > 0) {
    budgetedSorted = sortByColumn([...budgetedSorted, ...edgeRows], independentColumn);
  }

  // Series grouping is derived once from the (globally sorted) budgeted rows, so
  // every group is already ordered by the independent column.
  const seriesGroups = splitsSeries
    ? groupRowsBySeries(budgetedSorted, seriesColumns)
    : undefined;

  // Dots are expensive at scale; cap dot density separately.
  // When the data splits into multiple series, sample per-series so
  // that the stride is independent of backend row order — otherwise a global
  // stride can skip entire countries or pick different rows on each re-query.
  // Use the actual total dot count to decide whether sampling is needed at all;
  // if the data already fits within the budget, show every point.
  let dotData: any[];
  if (cullSpan != null) {
    // Same reasoning as the line bins: thin on a grid fixed by the viewport
    // span, and decide by the full data, so a pan never swaps dots around.
    if (clean.length <= budget.maxDots) {
      dotData = budgetedSorted;
    } else {
      const groups = seriesGroups ? Array.from(seriesGroups.values()) : [budgetedSorted];
      const width = stableGridWidth(cullSpan, Math.max(2, Math.floor(budget.maxDots / groups.length)));
      dotData = [];
      for (const arr of groups) dotData.push(...sampleOnGrid(arr, independentColumn, axisKind, width));
    }
  } else if (seriesGroups) {
    if (budgetedSorted.length <= budget.maxDots) {
      // All points fit within budget — no need to sample
      dotData = budgetedSorted;
    } else {
      const perSeriesMax = Math.max(2, Math.floor(budget.maxDots / (seriesGroups.size || 1)));
      const perSeriesResult: any[] = [];
      for (const arr of Array.from(seriesGroups.values())) {
        perSeriesResult.push(...sampleEvery(arr, perSeriesMax));
      }
      dotData = perSeriesResult;
    }
  } else {
    dotData = sampleEvery(budgetedSorted, budget.maxDots);
  }

  return {
    clean,
    budgetedSorted,
    dotData,
    axisKind,
    seriesGroups,
  };
}
