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

const seen: Field = {
  id: 'seen-id',
  columnName: 'seen_at',
  type: 'dimension',
  flavour: 'continuous',
  dataType: 'datetime',
};
const seenRows = (...values: any[]) => values.map((value) => ({ seen_at: value }));

describe('createSizeScale', () => {
  it('uses the manual size without a field', () => {
    const scale = createSizeScale(regions('a'), null, [4, 20], 7);
    expect(scale.getSizeForValue('a')).toBe(7);
    expect(scale.getDefaultSize()).toBe(7);
  });

  it('spreads discrete values evenly across the range in their natural order', () => {
    const scale = createSizeScale(regions('West', 'East', 'South', 'North', 'East'), region, [4, 20], 7);
    const sizes = ['East', 'North', 'South', 'West'].map(scale.getSizeForValue);
    [4, 28 / 3, 44 / 3, 20].forEach((expected, i) => expect(sizes[i]).toBeCloseTo(expected));
  });

  it('sizes discrete dates in the order of time, equal dates alike', () => {
    const date = (day: string) => new Date(`${day}T00:00:00Z`);
    // By their text, Friday the 3rd would come before Tuesday the 1st.
    const rows = seenRows(date('2025-04-03'), date('2025-04-01'), date('2025-04-02'), date('2025-04-01'));
    const scale = createSizeScale(rows, { ...seen, flavour: 'discrete' }, [4, 20], 7);
    expect(['2025-04-01', '2025-04-02', '2025-04-03'].map((day) => scale.getSizeForValue(date(day)))).toEqual([4, 12, 20]);

    const info = deriveSizeLegendInfo(rows, { ...seen, flavour: 'discrete' }, [4, 20], 7);
    expect(info?.kind === 'discrete' && info.legendEntries.map((entry) => entry.label))
      .toEqual(['2025-04-01', '2025-04-02', '2025-04-03']);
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

  it('draws larger values smaller with a reversed range', () => {
    const scale = createSizeScale(salesRows(10, 30, 20), sales, [20, 4], 7);
    expect([10, 20, 30].map(scale.getSizeForValue)).toEqual([20, 12, 4]);

    const discrete = createSizeScale(regions('West', 'East', 'North'), region, [20, 4], 7);
    expect(['East', 'North', 'West'].map(discrete.getSizeForValue)).toEqual([20, 12, 4]);

    const info = deriveSizeLegendInfo(salesRows(100, 500), sales, [20, 4], 7);
    expect(info).toMatchObject({ min: 100, max: 500, sizes: [20, 16, 12, 8, 4] });
  });

  it('reads the implicit SUM alias of a raw measure', () => {
    const rows = [{ 'SUM(sales)': 0 }, { 'SUM(sales)': 100 }];
    const scale = createSizeScale(rows, sales, [4, 20], 7);
    expect(scale.getSizeForValue(50)).toBe(12);
  });

  it('sizes a continuous datetime by its time, as dates or as text', () => {
    const days = ['2025-04-01', '2025-04-02', '2025-04-03'].map((day) => new Date(`${day}T00:00:00Z`));
    const scale = createSizeScale(seenRows(...days, null), seen, [4, 20], 7);
    expect(days.map(scale.getSizeForValue)).toEqual([4, 12, 20]);
    expect(scale.getSizeForValue(null)).toBe(7);

    const texts = ['2025-04-01 00:00:00', '2025-04-02 00:00:00', '2025-04-03 00:00:00'];
    expect(texts.map(createSizeScale(seenRows(...texts), seen, [4, 20], 7).getSizeForValue)).toEqual([4, 12, 20]);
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
    expect(info).toEqual({ kind: 'continuous', min: 100, max: 500, rawMin: 100, rawMax: 500, sizes: [4, 8, 12, 16, 20] });
  });

  it('shows one sample when all continuous values are equal', () => {
    const info = deriveSizeLegendInfo(salesRows(3, 3), sales, [4, 20], 7);
    expect(info).toEqual({ kind: 'continuous', min: 3, max: 3, rawMin: 3, rawMax: 3, sizes: [12] });
  });

  it('keeps the dates at the ends of a datetime range for the labels', () => {
    const first = new Date('2025-04-01T00:00:00Z');
    const last = new Date('2025-04-03T00:00:00Z');
    const info = deriveSizeLegendInfo(seenRows(last, first), seen, [4, 20], 7);
    expect(info).toMatchObject({ kind: 'continuous', rawMin: first, rawMax: last, sizes: [4, 8, 12, 16, 20] });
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
