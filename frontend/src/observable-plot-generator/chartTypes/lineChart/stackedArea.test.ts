// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  compareSeriesRows,
  prepareStackedLineData,
  STACK_INNER_COLUMN as INNER,
  STACK_LINE_COLUMN as LINE,
  STACK_OUTER_COLUMN as OUTER,
  stackCategoryRows,
} from './stackedArea';

const parts = [{ column: 's' }];
const base = {
  independentColumn: 'x',
  dependentColumn: 'v',
  seriesColumns: ['s'],
  compareSeries: compareSeriesRows(parts, undefined, null),
};
const prepare = (data: any[], extra: any = {}) => prepareStackedLineData({ data, ...base, ...extra });
const outline = (rows: any[], series: string) => rows.filter((row) => row.s === series).map((row) => [row.x, row[INNER], row[OUTER]]);
/** Height of the whole stack per position. */
const totals = (rows: any[]) => {
  const byX = new Map<number, number>();
  rows.forEach((row) => byX.set(Number(row.x), Math.max(byX.get(Number(row.x)) ?? 0, row[OUTER])));
  return Array.from(byX.values());
};

describe('stacking', () => {
  test('stacks the series at each position, whatever the row order', () => {
    const { budgetedSorted } = prepare([
      { x: 2, s: 'q', v: 4 }, { x: 1, s: 'q', v: 2 }, { x: 2, s: 'p', v: 3 }, { x: 1, s: 'p', v: 1 },
    ]);
    expect(outline(budgetedSorted, 'p')).toEqual([[1, 0, 1], [2, 0, 3]]);
    expect(outline(budgetedSorted, 'q')).toEqual([[1, 1, 3], [2, 3, 7]]);
  });

  test('a series without a row counts as zero there, without a dot', () => {
    const { budgetedSorted, dotData, seriesGroups } = prepare([
      { x: 1, s: 'p', v: 1 }, { x: 1, s: 'q', v: 2 }, { x: 2, s: 'q', v: 4 }, { x: 3, s: 'p', v: 5 }, { x: 3, s: 'q', v: 6 },
    ]);
    expect(outline(budgetedSorted, 'p')).toEqual([[1, 0, 1], [2, 0, 0], [3, 0, 5]]);
    expect(outline(budgetedSorted, 'q')).toEqual([[1, 1, 3], [2, 0, 4], [3, 5, 11]]);
    expect(dotData).toHaveLength(5);
    expect(Array.from(seriesGroups!.values()).map((rows) => rows.map((row) => row.x))).toEqual([[1, 3], [1, 2, 3]]);
  });

  test('the line leaves out a longer gap, but not the slopes at its ends', () => {
    const lineOf = (series: string, rows: any[]) => rows.filter((row) => row.s === series).map((row) => row[LINE]);
    const { budgetedSorted } = prepare([
      ...[1, 2, 3, 4, 5, 6, 7].map((x) => ({ x, s: 'p', v: 1 })),
      ...[1, 5].map((x) => ({ x, s: 'q', v: 2 })),
    ]);
    expect(lineOf('p', budgetedSorted)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(lineOf('q', budgetedSorted)).toEqual([3, 1, null, 1, 3, 1, null]);
  });

  test('negative values are stacked downwards, a gap stays on the side of its series', () => {
    const { budgetedSorted } = prepare([
      { x: 1, s: 'p', v: 5 }, { x: 1, s: 'q', v: -2 }, { x: 1, s: 'r', v: -3 }, { x: 2, s: 'p', v: 5 }, { x: 2, s: 'q', v: -4 },
    ]);
    expect(outline(budgetedSorted, 'p')).toEqual([[1, 0, 5], [2, 0, 5]]);
    expect(outline(budgetedSorted, 'q')).toEqual([[1, 0, -2], [2, 0, -4]]);
    expect(outline(budgetedSorted, 'r')).toEqual([[1, -2, -5], [2, -4, -4]]);
  });

  test('several rows of one series share its segment', () => {
    const { areaRows, dotRows } = stackCategoryRows({
      ...base,
      rows: [{ x: 'a', s: 'p', v: 1 }, { x: 'a', s: 'p', v: 2 }, { x: 'a', s: 'q', v: 4 }],
    });
    expect(outline(areaRows, 'p')).toEqual([['a', 0, 3]]);
    expect(outline(areaRows, 'q')).toEqual([['a', 3, 7]]);
    expect(dotRows.map((row) => [row.v, row[INNER], row[OUTER]])).toEqual([[1, 0, 1], [2, 1, 3], [4, 3, 7]]);
  });

  test('the order follows the color scale, then the other series columns', () => {
    const compare = compareSeriesRows([{ column: 'c' }, { column: 'k' }], 'c', { kind: 'categorical', domain: ['z', 'a'], range: [] } as any);
    const rows = [{ c: 'a', k: '1' }, { c: 'z', k: '10' }, { c: 'z', k: '2' }];
    expect([...rows].sort(compare)).toEqual([rows[2], rows[1], rows[0]]);
  });
});

describe('large data', () => {
  // Two series on alternating positions: only a shared grid lines them up.
  const alternating = Array.from({ length: 12_000 }, (_, x) => ({ x, s: x % 2 ? 'p' : 'q', v: x % 2 ? 10 : 30 }));

  test('is thinned out on one grid, keeping the mean of the totals', () => {
    const { budgetedSorted } = prepare(alternating);
    const ps = budgetedSorted.filter((row) => row.s === 'p').map((row) => row.x);
    expect(ps.length).toBeLessThanOrEqual(1_001);
    expect(budgetedSorted.filter((row) => row.s === 'q').map((row) => row.x)).toEqual(ps);
    // Each position has either 10 or 30, so the mean total is 20.
    const heights = totals(budgetedSorted);
    expect(heights.reduce((sum, height) => sum + height, 0) / heights.length).toBeCloseTo(20, 0);
  });

  test('dots are thinned out by position, so every kept position has all its series', () => {
    const data = Array.from({ length: 900 }, (_, x) => 'abcdefgh'.split('').map((s) => ({ x, s, v: 1 }))).flat();
    const { dotData } = prepare(data);
    expect(dotData.length).toBeLessThanOrEqual(5_100);
    const perPosition = new Map<number, number>();
    dotData.forEach((row) => perPosition.set(row.x, (perPosition.get(row.x) ?? 0) + 1));
    expect(new Set(perPosition.values())).toEqual(new Set([8]));
  });

  test('panning keeps the points that stay in view', () => {
    const at = (min: number) => prepare(alternating, { viewport: { min, max: min + 4_000 } }).budgetedSorted
      .filter((row) => row.x > 5_000 && row.x < 7_000)
      .map((row) => [row.x, row.s, row[OUTER]]);
    expect(at(4_000).length).toBeGreaterThan(100);
    expect(at(4_100)).toEqual(at(4_000));
  });

  test('zooming in keeps one position beyond either edge', () => {
    const data = [0, 10, 20, 30, 40, 50, 60].map((x) => ({ x, s: 'p', v: 1 }));
    const { budgetedSorted } = prepare(data, { viewport: { min: 28, max: 32 } });
    expect(budgetedSorted.map((row) => row.x)).toEqual([20, 30, 40]);
  });
});
