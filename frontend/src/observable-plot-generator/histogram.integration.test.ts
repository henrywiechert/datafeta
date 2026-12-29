// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/** Bars over bins: empty bins, range labels and the width. */
import { generatePlot } from './observablePlotGenerator';
import type { ChartGenerationContext } from './types';
import type { Field } from '../types';
import { createBinnedFieldDefinition } from '../utils/binningUtils';
import { getCategoryAxes } from './domains/categoryAxis';

jest.mock('@observablehq/plot', () => {
  const mark = (type: string) => (data: any, opts: any) => ({ type, data, opts });
  const passthrough = (_opts: any, config: any) => config;
  const marks = [
    'areaX', 'areaY', 'barX', 'barY', 'boxX', 'boxY', 'cell', 'dot', 'line', 'lineX', 'lineY',
    'rect', 'rectX', 'rectY', 'ruleX', 'ruleY', 'text', 'tickX', 'tickY',
  ];
  return {
    ...Object.fromEntries(marks.map((type) => [type, mark(type)])),
    initializer: (config: any) => config,
    windowX: passthrough,
    windowY: passthrough,
    stackX: passthrough,
    stackY: passthrough,
  };
});

const virtualColumns = [createBinnedFieldDefinition('price', 10)];
const bins: Field = { id: 'bins', columnName: 'price_bin', type: 'dimension', flavour: 'discrete', dataType: 'float' };
const site: Field = { id: 'site', columnName: 'site', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const count: Field = { id: 'n', columnName: 'price', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'count' };

const rowsOf = (starts: any[], extra: object = {}) =>
  starts.map((start, i) => ({ price_bin: start, 'COUNT(price)': i + 1, ...extra }));

function contextOf(rows: any[], extra: Partial<ChartGenerationContext> = {}): ChartGenerationContext {
  return {
    xFields: [bins],
    yFields: [count],
    color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    queryResult: { columns: [], rows, row_count: rows.length },
    virtualColumns,
    ...extra,
  };
}

function draw(rows: any[], extra: Partial<ChartGenerationContext> = {}) {
  return generatePlot(contextOf(rows, extra)).cells.map((cell) => {
    const options = (cell.content as any).options;
    const marks = options.marks as any[];
    return {
      options,
      bar: marks.find((mark) => mark.type === 'barY' || mark.type === 'barX'),
      notes: marks.filter((mark) => mark.type === 'text').flatMap((mark) => mark.data),
    };
  });
}

test('shows bins without rows', () => {
  const [{ options, bar }] = draw(rowsOf([20, 50]));

  expect(options.x.domain).toEqual([20, 30, 40, 50]);
  expect(bar.data).toHaveLength(2);
});

test('shows them on a horizontal chart too', () => {
  const [{ options }] = draw(rowsOf([20, 50]), { xFields: [count], yFields: [bins] });

  expect(options.y.domain).toEqual([20, 30, 40, 50]);
});

test('labels bins as ranges, on the axis and in the tooltip', () => {
  const [{ options }] = draw(rowsOf([20, 50]));

  expect(options.x.tickFormat(20)).toBe('20–30');
  expect(getCategoryAxes(options)!.x!.field.binWidth).toBe(10);
  const fields = options.__customTooltip.getFields({ price_bin: 20, 'COUNT(price)': 1 });
  expect(fields.map((f: any) => f.formattedValue)).toContain('20–30');
});

test('many bins get narrower bars, down to the height of a label', () => {
  const widthOf = (count: number, extra = {}) => {
    const rows = rowsOf(Array.from({ length: count }, (_, i) => i * 10));
    return generatePlot(contextOf(rows, extra)).layout.columnSizes![0];
  };
  expect(widthOf(10)).toBe(400);
  expect(widthOf(50)).toBe(800);
  expect(widthOf(200)).toBe(2400);
  expect(widthOf(50, { globalChartType: 'line' })).toBe(800);
  expect(widthOf(50, { virtualColumns: [] })).toBe(2000);
});

test('facets next to each other share the space', () => {
  const starts = Array.from({ length: 20 }, (_, i) => i * 10);
  const rows = ['a', 'b'].flatMap((value) => rowsOf(starts, { site: value }));
  expect(generatePlot(contextOf(rows, { xFields: [site, bins] })).layout.columnSizes).toEqual([400, 400]);
  expect(generatePlot(contextOf(rows, { yFields: [site, count] })).layout.columnSizes).toEqual([800]);
});

test('the size sets the thickness as in any other bar chart', () => {
  const paddingOf = (manualSize: number, extra = {}) =>
    draw(rowsOf([20, 50]), { manualSize, ...extra })[0].options.x.padding;

  for (const size of [1, 39, 40, 41, 50]) {
    expect(paddingOf(size)).toBe(paddingOf(size, { virtualColumns: [] }));
  }
});

test('sorted by value or by hand, it is an ordinary bar chart', () => {
  const sorted = draw(rowsOf([20, 50]), { yFields: [{ ...count, barSortOrder: 'desc' }] });
  const manual = draw(rowsOf([20, 50]), {
    categoryOrders: { price_bin: { mode: 'manual', values: ['50', '20'] } } as any,
  });
  for (const [{ options }] of [sorted, manual]) {
    expect(options.x.domain).toHaveLength(2);
  }
});

test('a descending order is still a histogram', () => {
  const [{ options }] = draw(rowsOf([20, 50]), { categoryOrders: { price_bin: { mode: 'desc' } } });
  expect(options.x.domain).toEqual([50, 40, 30, 20]);
});

test('an outlier far away does not add thousands of bins, and a note says so', () => {
  const [{ options, notes }] = draw(rowsOf([20, 50, 1_000_000]));

  expect(options.x.domain).toEqual([20, 50, 1_000_000]);
  expect(notes).toEqual(['99,996 empty bins not shown']);
});

test('facet columns keep the empty bins of their own range, facet rows share all', () => {
  const rows = [...rowsOf([0, 30], { site: 'a' }), ...rowsOf([20, 40], { site: 'b' })];

  const columns = draw(rows, { xFields: [site, bins] });
  expect(columns.map(({ options }) => options.x.domain)).toEqual([[0, 10, 20, 30], [20, 30, 40]]);

  const facetRows = draw(rows, { yFields: [site, count] });
  expect(facetRows.map(({ options }) => options.x.domain)).toEqual(Array(2).fill([0, 10, 20, 30, 40]));
});

test('other discrete numbers are not filled', () => {
  const [{ options }] = draw(rowsOf([20, 50]), { virtualColumns: [] });

  expect(options.x.domain).toEqual([20, 50]);
  expect(options.x.tickFormat(20)).toBe('20');
});
