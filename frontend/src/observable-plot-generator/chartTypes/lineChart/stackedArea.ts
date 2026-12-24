// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Stacked series of area charts.
 *
 * The positions are computed here instead of by Plot: areas, lines, dots and
 * labels all need the same ones, and a line-style field spreads the lines over
 * several marks, each of which Plot would stack on its own.
 *
 * A stack is only right when every series has a value at every position. A
 * series without a row somewhere counts as zero there, and large data is
 * thinned out on one grid shared by all series.
 */
import type { ColorScaleInfo } from '../../utils/colorSchemeUtils';
import { categoryIdentity, compareCategoryValues } from '../../utils/categoryOrder';
import { SHARE_COLUMN, withShares } from '../../utils/shareAxis';
import { cullRange } from '../../viewport/chartViewport';
import type { ViewportRange } from '../../viewport/chartViewport';
import {
  DISCRETE_LINE_DOT_BUDGET,
  inferXKind,
  LINE_POINT_BUDGET,
  seriesKeyOf,
  sortByColumn,
  stableGridWidth,
  toXNumber,
} from './dataPrep';
import type { PreparedLineData, SeriesPart, XKind } from './types';

/** Columns added to stacked rows: the segment's edge nearer to zero, the other edge, and the middle. */
export const STACK_INNER_COLUMN = '__stackInner';
export const STACK_OUTER_COLUMN = '__stackOuter';
export const STACK_MIDDLE_COLUMN = '__stackMiddle';
/**
 * The outer edge for the lines. Empty within a longer gap: there the line would
 * run along the series below and hide its color. The slopes at both ends stay.
 */
export const STACK_LINE_COLUMN = '__stackLine';

/** Upper limit for positions × series, as every series gets a point at every position. */
const STACK_POINT_BUDGET = 50_000;
const STACK_MIN_POSITIONS = 100;

export type CompareRows = (a: any, b: any) => number;

/** Series order from zero outwards: as in the color legend, then by the other series columns. */
export function compareSeriesRows(
  seriesParts: readonly SeriesPart[],
  colorColumn: string | undefined,
  colorScale: ColorScaleInfo | null | undefined,
): CompareRows {
  const colorRank = colorScale?.kind === 'categorical'
    ? new Map((colorScale.domain as any[]).map((value, index) => [categoryIdentity(value), index]))
    : null;
  const compare = (column: string, a: any, b: any): number => {
    if (colorRank && column === colorColumn) {
      const rankA = colorRank.get(categoryIdentity(a));
      const rankB = colorRank.get(categoryIdentity(b));
      if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    }
    return compareCategoryValues(a, b);
  };
  return (a, b) => {
    for (const { column } of seriesParts) {
      const order = compare(column, a?.[column], b?.[column]);
      if (order !== 0) return order;
    }
    return 0;
  };
}

/** The rows of one place on the axis. */
interface StackPosition {
  value: any;
  rows: any[];
}

export interface StackedRows {
  /** One row per series and position, zeros included: the outline of the areas. */
  areaRows: any[];
  /** The given rows, each at its own segment. */
  dotRows: any[];
  /** The area rows with data per series, or undefined without series. */
  seriesGroups?: Map<string, any[]>;
}

function stackPositions(params: {
  positions: StackPosition[];
  independentColumn: string;
  dependentColumn: string;
  seriesColumns: readonly string[];
  compareSeries: CompareRows;
  percent?: boolean;
}): StackedRows {
  const { independentColumn, dependentColumn, seriesColumns, compareSeries, percent = false } = params;
  const positions = percent
    ? params.positions.map(({ value, rows }) => ({ value, rows: withShares(rows, dependentColumn) }))
    : params.positions;
  /** What the segments' heights stand for: the values or their shares. */
  const heightColumn = percent ? SHARE_COLUMN : dependentColumn;

  const series = new Map<string, { key: string; sample: any; total: number }>();
  for (const { rows } of positions) {
    for (const row of rows) {
      const key = seriesKeyOf(row, seriesColumns);
      const entry = series.get(key);
      if (entry) entry.total += row[dependentColumn];
      else series.set(key, { key, sample: row, total: row[dependentColumn] });
    }
  }
  const ordered = Array.from(series.values()).sort((a, b) => compareSeries(a.sample, b.sample));

  const areaRows: any[] = [];
  const dotRows: any[] = [];
  const seriesGroups = new Map<string, any[]>();
  const outlines = new Map<string, Array<{ row: any; hasData: boolean }>>(ordered.map(({ key }) => [key, []]));
  for (const { value: position, rows } of positions) {
    const rowsBySeries = new Map<string, any[]>();
    for (const row of rows) {
      const key = seriesKeyOf(row, seriesColumns);
      const own = rowsBySeries.get(key);
      if (own) own.push(row);
      else rowsBySeries.set(key, [row]);
    }

    // Negative values are stacked downwards, so they don't eat into the positive ones.
    let above = 0;
    let below = 0;
    for (const { key, sample, total } of ordered) {
      const own = rowsBySeries.get(key) ?? [];
      const value = own.reduce((sum, row) => sum + row[dependentColumn], 0);
      const height = own.reduce((sum, row) => sum + row[heightColumn], 0);
      const upwards = height === 0 ? total >= 0 : height > 0;
      const inner = upwards ? above : below;
      const outer = inner + height;
      if (upwards) above = outer;
      else below = outer;

      const areaRow = {
        ...(own[0] ?? Object.fromEntries(seriesColumns.map((column) => [column, sample[column]]))),
        [independentColumn]: position,
        [dependentColumn]: value,
        ...segment(inner, outer),
      };
      areaRows.push(areaRow);
      outlines.get(key)!.push({ row: areaRow, hasData: own.length > 0 });
      if (own.length === 0) continue;

      const group = seriesGroups.get(key);
      if (group) group.push(areaRow);
      else seriesGroups.set(key, [areaRow]);
      // Several rows of one series share its segment (e.g. one per tooltip value).
      let edge = inner;
      for (const row of own) {
        const next = edge + row[heightColumn];
        dotRows.push({ ...row, [independentColumn]: position, ...segment(edge, next) });
        edge = next;
      }
    }
  }

  outlines.forEach((outline) => outline.forEach(({ row }, i) => {
    const nearData = outline.slice(Math.max(0, i - 1), i + 2).some(({ hasData }) => hasData);
    row[STACK_LINE_COLUMN] = nearData ? row[STACK_OUTER_COLUMN] : null;
  }));

  return { areaRows, dotRows, seriesGroups: seriesColumns.length > 0 ? seriesGroups : undefined };
}

const segment = (inner: number, outer: number) => ({
  [STACK_INNER_COLUMN]: inner,
  [STACK_OUTER_COLUMN]: outer,
  [STACK_MIDDLE_COLUMN]: (inner + outer) / 2,
});

/** Stacks rows over a discrete axis. `rows` are in axis order and have finite values. */
export function stackCategoryRows(params: {
  rows: any[];
  independentColumn: string;
  dependentColumn: string;
  seriesColumns: readonly string[];
  compareSeries: CompareRows;
  percent?: boolean;
}): StackedRows {
  const { rows, independentColumn } = params;
  const positions = new Map<any, StackPosition>();
  for (const row of rows) {
    const value = row[independentColumn];
    const position = positions.get(categoryIdentity(value));
    if (position) position.rows.push(row);
    else positions.set(categoryIdentity(value), { value, rows: [row] });
  }
  return stackPositions({ ...params, positions: Array.from(positions.values()) });
}

type NumericPosition = StackPosition & { x: number };

function groupByPosition(rowsSorted: any[], column: string, kind: XKind): NumericPosition[] {
  const positions: NumericPosition[] = [];
  for (const row of rowsSorted) {
    const x = toXNumber(row[column], kind);
    if (x == null) continue;
    const last = positions[positions.length - 1];
    if (last && last.x === x) last.rows.push(row);
    else positions.push({ x, value: row[column], rows: [row] });
  }
  return positions;
}

/**
 * Merges neighbouring positions on a grid anchored at 0. A series' value is its
 * mean over all positions of the cell, counting those without a row as zero, so
 * the stack shows the mean of the totals.
 */
function binPositions(
  positions: NumericPosition[],
  width: number,
  kind: XKind,
  columns: { independent: string; dependent: string; series: readonly string[] },
): NumericPosition[] {
  const bins: NumericPosition[][] = [];
  let currentBin = NaN;
  for (const position of positions) {
    const bin = Math.floor(position.x / width);
    if (bin === currentBin) bins[bins.length - 1].push(position);
    else bins.push([position]);
    currentBin = bin;
  }

  return bins.map((members) => {
    if (members.length === 1) return members[0];
    const x = members.reduce((sum, member) => sum + member.x, 0) / members.length;
    const value = kind === 'time' ? new Date(x) : x;
    const sums = new Map<string, { first: any; sum: number }>();
    for (const { rows } of members) {
      for (const row of rows) {
        const key = seriesKeyOf(row, columns.series);
        const entry = sums.get(key);
        if (entry) entry.sum += row[columns.dependent];
        else sums.set(key, { first: row, sum: row[columns.dependent] });
      }
    }
    const rows = Array.from(sums.values()).map(({ first, sum }) => ({
      ...first,
      [columns.independent]: value,
      [columns.dependent]: sum / members.length,
    }));
    return { x, value, rows };
  });
}

/** The positions inside `window` plus the nearest one on either side, so areas run off the plot edges. */
function cullPositions(positions: NumericPosition[], window: ViewportRange): NumericPosition[] {
  const first = positions.findIndex(({ x }) => x >= window.min);
  if (first < 0) return positions.slice(-1);
  const after = positions.findIndex(({ x }) => x > window.max);
  return positions.slice(Math.max(0, first - 1), after < 0 ? undefined : after + 1);
}

/** The first position per grid cell and the last one: whole positions, so comparisons stay complete. */
function thinPositions(positions: NumericPosition[], width: number): Set<number> {
  const kept = new Set<number>();
  let lastCell = NaN;
  for (const { x } of positions) {
    const cell = Math.floor(x / width);
    if (cell !== lastCell) kept.add(x);
    lastCell = cell;
  }
  if (positions.length > 0) kept.add(positions[positions.length - 1].x);
  return kept;
}

/** Counterpart of `prepareLineData` for stacked areas over a continuous axis. */
export function prepareStackedLineData(params: {
  data: any[];
  independentColumn: string;
  dependentColumn: string;
  seriesColumns: readonly string[];
  compareSeries: CompareRows;
  /** Stack shares of the total instead of the values. */
  percent?: boolean;
  viewport?: ViewportRange;
}): PreparedLineData {
  const { data, independentColumn, dependentColumn, seriesColumns, compareSeries, percent, viewport } = params;
  const clean = Array.isArray(data) ? data.filter((row) => Number.isFinite(row[dependentColumn])) : [];
  const sorted = sortByColumn(clean, independentColumn);
  const axisKind = inferXKind(sorted.slice(0, 25).map((row) => row?.[independentColumn]));

  const stack = (positions: StackPosition[]) => {
    const { areaRows, dotRows, seriesGroups } = stackPositions({
      positions, independentColumn, dependentColumn, seriesColumns, compareSeries, percent,
    });
    return { clean, budgetedSorted: areaRows, dotData: dotRows, axisKind, seriesGroups };
  };

  if (axisKind === 'other') {
    const { areaRows, dotRows, seriesGroups } = stackCategoryRows({
      rows: sorted, independentColumn, dependentColumn, seriesColumns, compareSeries, percent,
    });
    return { clean, budgetedSorted: areaRows, dotData: dotRows, axisKind, seriesGroups };
  }

  let positions = groupByPosition(sorted, independentColumn, axisKind);
  if (positions.length === 0) return stack([]);
  const seriesCount = Math.max(1, new Set(clean.map((row) => seriesKeyOf(row, seriesColumns))).size);
  const window = viewport && cullRange(viewport);
  const span = window ? window.max - window.min : positions[positions.length - 1].x - positions[0].x;
  // While zoomed the grid depends on the window's size only, so panning keeps the points.
  const gridWidth = (cells: number) => (window ? stableGridWidth(span, cells) : span / cells);

  const maxPositions = Math.min(
    LINE_POINT_BUDGET,
    Math.max(STACK_MIN_POSITIONS, Math.floor(STACK_POINT_BUDGET / seriesCount)),
  );
  if (positions.length > maxPositions && span > 0) {
    positions = binPositions(positions, gridWidth(maxPositions), axisKind, {
      independent: independentColumn, dependent: dependentColumn, series: seriesColumns,
    });
  }

  const tooManyDots = positions.reduce((count, { rows }) => count + rows.length, 0) > DISCRETE_LINE_DOT_BUDGET;
  const visible = window ? cullPositions(positions, window) : positions;
  const prepared = stack(visible);
  if (tooManyDots && span > 0) {
    const kept = thinPositions(visible, gridWidth(Math.max(2, Math.floor(DISCRETE_LINE_DOT_BUDGET / seriesCount))));
    prepared.dotData = prepared.dotData.filter((row) => kept.has(toXNumber(row[independentColumn], axisKind)!));
  }
  return prepared;
}
