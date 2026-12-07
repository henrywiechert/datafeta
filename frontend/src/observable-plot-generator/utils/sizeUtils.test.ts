// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { createSizeScale, deriveSizeLegendInfo, getSizeLegendGlyph } from './sizeUtils';
import { Field } from '../../types';

const region: Field = {
  id: 'region-id',
  columnName: 'region',
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
};

const sales: Field = {
  id: 'sales-id',
  columnName: 'sales',
  type: 'measure',
  flavour: 'continuous',
  dataType: 'float',
};

const regions = (...values: any[]) => values.map((value) => ({ region: value }));
const salesRows = (...values: any[]) => values.map((value) => ({ sales: value }));

describe('createSizeScale', () => {
  it('uses the manual size without a field', () => {
    const scale = createSizeScale(regions('a'), null, [4, 20], 7);
    expect(scale.getSizeForValue('a')).toBe(7);
    expect(scale.getDefaultSize()).toBe(7);
  });

  it('spreads discrete values evenly across the range in alphabetical order', () => {
    const scale = createSizeScale(regions('West', 'East', 'South', 'North', 'East'), region, [4, 20], 7);
    const sizes = ['East', 'North', 'South', 'West'].map(scale.getSizeForValue);
    [4, 28 / 3, 44 / 3, 20].forEach((expected, i) => expect(sizes[i]).toBeCloseTo(expected));
  });

  it('draws discrete nulls and unknown values at the manual size', () => {
    const scale = createSizeScale(regions('a', 'b', null), region, [4, 20], 7);
    expect(scale.getSizeForValue(null)).toBe(7);
    expect(scale.getSizeForValue('zzz')).toBe(7);
  });

  it('uses the middle of the range for a single discrete value', () => {
    const scale = createSizeScale(regions('a', null), region, [4, 20], 7);
    expect(scale.getSizeForValue('a')).toBe(12);
    expect(scale.getSizeForValue(null)).toBe(12);
  });

  it('maps continuous values linearly from the data minimum to maximum', () => {
    const scale = createSizeScale(salesRows(10, 30, 20, null), sales, [4, 20], 7);
    expect([10, 20, 30].map(scale.getSizeForValue)).toEqual([4, 12, 20]);
    expect(scale.getSizeForValue(null)).toBe(7);
  });

  it('reads the implicit SUM alias of a raw measure', () => {
    const rows = [{ 'SUM(sales)': 0 }, { 'SUM(sales)': 100 }];
    const scale = createSizeScale(rows, sales, [4, 20], 7);
    expect(scale.getSizeForValue(50)).toBe(12);
  });

  it('uses the manual size when no continuous value is numeric', () => {
    const scale = createSizeScale(salesRows(null, 'x'), sales, [4, 20], 7);
    expect(scale.getSizeForValue(5)).toBe(7);
  });
});

describe('deriveSizeLegendInfo', () => {
  it('lists discrete values in scale order with the size the chart draws', () => {
    const info = deriveSizeLegendInfo(regions('b', 'c', 'a'), region, [4, 20], 7);
    expect(info).toEqual({
      kind: 'discrete',
      legendEntries: [
        { value: 'a', label: 'a', item: 4, isOther: false },
        { value: 'b', label: 'b', item: 12, isOther: false },
        { value: 'c', label: 'c', item: 20, isOther: false },
      ],
      allValues: ['a', 'b', 'c'],
      otherValues: [],
    });
  });

  it('adds a NULL entry at the size nulls are drawn with', () => {
    const info = deriveSizeLegendInfo(regions('a', 'b', null), region, [4, 20], 7);
    if (info?.kind !== 'discrete') throw new Error('expected a discrete legend');
    expect(info.legendEntries[2]).toEqual({ value: null, label: 'NULL', item: 7, isOther: true });
    expect(info.allValues).toEqual(['a', 'b', null]);
    expect(info.otherValues).toEqual([null]);
  });

  it('samples continuous sizes evenly from the data minimum to maximum', () => {
    const info = deriveSizeLegendInfo(salesRows(100, 500, null), sales, [4, 20], 7);
    expect(info).toEqual({ kind: 'continuous', min: 100, max: 500, sizes: [4, 8, 12, 16, 20] });
  });

  it('shows one sample when all continuous values are equal', () => {
    const info = deriveSizeLegendInfo(salesRows(3, 3), sales, [4, 20], 7);
    expect(info).toEqual({ kind: 'continuous', min: 3, max: 3, sizes: [12] });
  });

  it('returns null when no value is sized by the field', () => {
    expect(deriveSizeLegendInfo(salesRows(null), sales, [4, 20], 7)).toBeNull();
    expect(deriveSizeLegendInfo(regions(null), region, [4, 20], 7)).toBeNull();
  });
});

describe('getSizeLegendGlyph', () => {
  it('follows how each chart type draws size', () => {
    expect(getSizeLegendGlyph('scatter')).toBe('circle');
    expect(getSizeLegendGlyph('table-refactor')).toBe('circle');
    expect(getSizeLegendGlyph('line')).toBe('stroke');
    expect(getSizeLegendGlyph('heatmap')).toBe('square');
  });

  it('has no glyph where size does not scale individual marks', () => {
    (['bar', 'tick', 'gantt', 'pie', 'cdf', 'density'] as const).forEach((chartType) =>
      expect(getSizeLegendGlyph(chartType)).toBeNull(),
    );
    expect(getSizeLegendGlyph(null)).toBeNull();
  });
});
