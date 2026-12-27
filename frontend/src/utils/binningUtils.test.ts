// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  binIndexOf,
  binStart,
  binWidthSteps,
  createBinnedFieldDefinition,
  createBinWidthMarker,
  finestBinWidth,
  formatBin,
  interquartileRange,
  mergeBins,
  roundToNiceNumber,
  suggestBinWidth,
} from './binningUtils';

describe('bins with a fractional width', () => {
  it('puts a value on an edge into the bin that starts there', () => {
    // 0.3 / 0.1 is 2.9999999999999996
    expect(binIndexOf(0.3, 0.1)).toBe(3);
    expect(binIndexOf(0.29, 0.01)).toBe(29);
    expect(binIndexOf(0.299, 0.1)).toBe(2);
    expect(binIndexOf(-0.3, 0.1)).toBe(-3);
  });

  it('starts at tidy values', () => {
    expect(binStart(3, 0.1)).toBe(0.3);
    expect(binStart(7, 0.05)).toBe(0.35);
    expect(binStart(3, 1e-7)).toBe(3e-7);
    expect(binStart(-3, 2000)).toBe(-6000);
  });

  it('rounds in the query as well', () => {
    expect(createBinnedFieldDefinition('a.b', 0.25).expression).toBe('ROUND(FLOOR(ROUND("a.b" / 0.25, 9)) * 0.25, 2)');
    expect(createBinnedFieldDefinition('a.b', 25).expression).toBe('FLOOR("a.b" / 25) * 25');
  });

  it('has round widths without float noise', () => {
    expect(roundToNiceNumber(0.000013)).toBe(0.00002);
    expect(roundToNiceNumber(0.21)).toBe(0.5);
  });
});

describe('suggestBinWidth', () => {
  it('shows detail in large tables', () => {
    // ulLoadControlData.measurementInfo.slotProcessingTimeAvg; Sturges' rule alone gives 10,000
    expect(suggestBinWidth(393796, 514518, 52490, 15108)).toBe(2000);
  });

  it('makes few bins for few rows', () => {
    expect(suggestBinWidth(0, 148.5, 100, 74)).toBe(20);
    expect(suggestBinWidth(0, 100, 50, 0)).toBe(20);
  });

  it('limits the number of bins if most rows are equal or an outlier stretches the range', () => {
    expect(suggestBinWidth(0, 1000, 1_000_000, 0)).toBe(10);
  });

  it('works without a spread, and for a single value', () => {
    expect(suggestBinWidth(0, 100, 1000)).toBe(10);
    expect(suggestBinWidth(5, 5, 1000, 0)).toBe(1);
  });
});

describe('counting once for all widths', () => {
  it('uses a power of ten with 100 to 1,000 bins', () => {
    expect(finestBinWidth(393796, 514518, true)).toBe(1000);
    expect(finestBinWidth(0, 1, false)).toBe(0.01);
    expect(finestBinWidth(20, 61, false)).toBe(0.1);
    expect(finestBinWidth(20, 61, true)).toBe(1);
  });

  it('offers round widths up to the range', () => {
    expect(binWidthSteps(1, 41)).toEqual([1, 2, 5, 10, 20]);
    expect(binWidthSteps(0.01, 0.5)).toEqual([0.01, 0.02, 0.05, 0.1, 0.2, 0.5]);
    expect(binWidthSteps(1, NaN)).toEqual([]);
  });

  it('sums the counts for every one of them exactly as counting anew', () => {
    const values = Array.from({ length: 500 }, (_, i) => Math.round(Math.sin(i) * 700) / 100);
    const count = (width: number) => {
      const counts = new Map<number, number>();
      values.forEach((v) => counts.set(binIndexOf(v, width), (counts.get(binIndexOf(v, width)) ?? 0) + 1));
      return counts;
    };
    const sorted = (counts: ReadonlyMap<number, number>) => Array.from(counts).sort(([a], [b]) => a - b);

    for (const width of binWidthSteps(0.01, 14)) {
      expect(sorted(mergeBins(count(0.01), 0.01, width)!)).toEqual(sorted(count(width)));
    }
  });

  it('cannot do so for other widths', () => {
    expect(mergeBins(new Map(), 100, 250)).toBeNull();
    expect(mergeBins(new Map(), 100, 50)).toBeNull();
  });

  it('measures the spread of the middle half', () => {
    expect(interquartileRange(new Map([[0, 25], [10, 50], [30, 25]]), 2)).toBe(20);
    expect(interquartileRange(new Map([[3, 1], [1, 98], [90, 1]]), 5)).toBe(0);
  });
});

describe('formatBin', () => {
  test('writes a bin as its range', () => {
    expect(formatBin(20, 10)).toBe('20–30');
    expect(formatBin('20', 10)).toBe('20–30');
    expect(formatBin(-20, 10)).toBe('-20 – -10');
    expect(formatBin(0.1 * 3, 0.1)).toBe('0.3–0.4');
  });

  test('leaves other values to the caller', () => {
    for (const value of [null, undefined, '', 'x', 25, new Date(0)]) expect(formatBin(value, 10)).toBeNull();
  });
});

test('createBinWidthMarker marks bins only, and drops an outdated width', () => {
  const mark = createBinWidthMarker([createBinnedFieldDefinition('price', 10)]);
  const field = (columnName: string, extra = {}) =>
    ({ id: columnName, columnName, type: 'dimension', flavour: 'discrete', dataType: 'float', ...extra }) as any;
  const site = field('site');

  expect(mark(field('price_bin')).binWidth).toBe(10);
  expect(mark(field('price_bin', { binWidth: 5 })).binWidth).toBe(10);
  expect(mark(site)).toBe(site);
  expect(mark(field('site', { binWidth: 5 })).binWidth).toBeUndefined();
  expect(mark(field('price_bin', { type: 'measure', aggregation: 'max' })).binWidth).toBeUndefined();
  expect(mark(null)).toBeNull();
});
