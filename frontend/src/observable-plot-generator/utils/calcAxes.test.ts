// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { RANK_TICKS, styleCalcAxes } from './calcAxes';
import type { Field, LineVariant, UserChartType } from '../../types';

const rank: Field = {
  id: 'v', columnName: 'v', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum', windowCalc: 'rank',
};
const day: Field = { id: 'd', columnName: 'd', type: 'dimension', flavour: 'continuous', dataType: 'integer' };

describe('RANK_TICKS', () => {
  // Plot asks for the range from the axis start to the first whole number past its end.
  const ticks = (min: number, max: number) => RANK_TICKS.range(min, RANK_TICKS.offset(RANK_TICKS.floor(max)));

  test('are whole numbers', () => {
    expect(ticks(0.9, 3.1)).toEqual([1, 2, 3]);
    expect(ticks(0, 6.3)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(ticks(4.2, 6.8)).toEqual([5, 6]);
  });

  test('stay few on a long axis, and keep rank 1', () => {
    expect(ticks(-1, 42)).toEqual([1, 5, 10, 15, 20, 25, 30, 35, 40]);
    expect(ticks(-20, 480)).toEqual([1, 100, 200, 300, 400]);
    expect(ticks(100, 142)).toEqual([100, 105, 110, 115, 120, 125, 130, 135, 140]);
  });
});

describe('direction of a rank axis', () => {
  const axes = (globalChartType: UserChartType | null, extra: any = {}, flipped = false) => {
    const [xFields, yFields] = flipped ? [[rank], [day]] : [[day], [rank]];
    const plots: any[] = [{ options: { x: { domain: [0, 1] }, y: { domain: [1, 3] } }, xField: xFields[0], yField: yFields[0] }];
    styleCalcAxes(plots, { xFields, yFields, globalChartType, ...extra } as any);
    return plots[0].options;
  };

  test.each(['line', 'scatter', null] as const)('1 is at the top of a %s chart', (chartType) => {
    const { x, y } = axes(chartType);
    expect(y).toMatchObject({ domain: [1, 3], reverse: true, ticks: RANK_TICKS });
    expect(x).toEqual({ domain: [0, 1] });
  });

  test('charts that grow from zero keep their direction', () => {
    expect(axes('bar').y).toEqual({ domain: [1, 3], ticks: RANK_TICKS });
    for (const lineVariant of ['stackedArea', 'filled'] as LineVariant[]) {
      expect(axes('line', { lineVariant }).y.reverse).toBeUndefined();
    }
  });

  test('a chart type of its own decides for its measure', () => {
    expect(axes('bar', { fieldOverrides: { v: { chartType: 'line' } } }).y.reverse).toBe(true);
    expect(axes('line', { fieldOverrides: { v: { chartType: 'bar' } } }).y.reverse).toBeUndefined();
  });

  test('from left to right ranks already start with 1', () => {
    expect(axes('line', {}, true).x).toEqual({ domain: [0, 1], ticks: RANK_TICKS });
  });
});
