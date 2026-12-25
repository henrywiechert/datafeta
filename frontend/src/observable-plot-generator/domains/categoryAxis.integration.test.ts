// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { generatePlot } from '../observablePlotGenerator';
import type { ChartGenerationContext } from '../types';
import type { CategoryOrders, Field } from '../../types';
import { getCategoryAxes } from './categoryAxis';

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

const dimension = (columnName: string, extra: Partial<Field> = {}): Field =>
  ({ id: columnName, columnName, type: 'dimension', flavour: 'discrete', dataType: 'string', ...extra });
const cat = dimension('cat');
const site = dimension('site');
const num = dimension('num', { dataType: 'integer' });
const ts = dimension('ts', { flavour: 'continuous', dataType: 'integer' });
const temp: Field = { id: 'temp', columnName: 'temp', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'avg' };

const JAN = new Date(Date.UTC(2026, 0, 1));
const FEB = new Date(Date.UTC(2026, 1, 1));
const month = dimension('month', { dataType: 'datetime' });

const rows = [
  { cat: 'b', site: 's1', num: 10, ts: 1, month: FEB, 'AVG(temp)': 1 },
  { cat: 'a', site: 's1', num: 9, ts: 2, month: JAN, 'AVG(temp)': 2 },
  { cat: null, site: 's2', num: 9, ts: 3, month: JAN, 'AVG(temp)': 3 },
];

/** Per plot cell: the fields and values of its category axes. */
function categoryAxesOf(xFields: Field[], yFields: Field[], extra: Partial<ChartGenerationContext> = {}) {
  const context: ChartGenerationContext = {
    xFields,
    yFields,
    color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    queryResult: { columns: [], rows, row_count: rows.length },
    ...extra,
  };
  return generatePlot(context).cells.map((cell) => {
    const axes = cell.content.kind === 'plot' ? getCategoryAxes(cell.content.options) : undefined;
    return {
      ...(axes?.x && { x: [axes.x.field.id, axes.x.values] }),
      ...(axes?.y && { y: [axes.y.field.id, axes.y.values] }),
    };
  });
}

describe('charts declare their category axes', () => {
  it.each<[string, Partial<ChartGenerationContext>]>([
    ['bars', {}],
    ['lines', { globalChartType: 'line' }],
    ['areas', { globalChartType: 'line', lineVariant: 'stackedArea' }],
    ['dots', { globalChartType: 'scatter' }],
  ])('%s, in both directions', (_name, extra) => {
    expect(categoryAxesOf([cat], [temp], extra)).toEqual([{ x: ['cat', ['a', 'b', null]] }]);
    expect(categoryAxesOf([temp], [cat], extra)).toEqual([{ y: ['cat', ['a', 'b', null]] }]);
  });

  it('numbers stay numbers and dates stay dates', () => {
    expect(categoryAxesOf([num], [temp])).toEqual([{ x: ['num', [9, 10]] }]);
    expect(categoryAxesOf([month], [temp])).toEqual([{ x: ['month', [JAN, FEB]] }]);
  });

  it('every facet cell does, with the categories its scale shows', () => {
    expect(categoryAxesOf([site, cat], [temp])).toEqual([{ x: ['cat', ['a', 'b']] }, { x: ['cat', [null]] }]);
    const allShown = { x: ['cat', ['a', 'b', null]] };
    expect(categoryAxesOf([cat], [site, temp])).toEqual([allShown, allShown]);
  });

  it.each<[string, Partial<ChartGenerationContext>]>([
    ['tick strips', {}],
    ['box plots', { distributionVariant: 'box-plot' }],
    ['beeswarms', { distributionVariant: 'beeswarm' }],
  ])('%s', (_name, extra) => {
    expect(categoryAxesOf([ts], [cat], { globalChartType: 'tick', ...extra })).toEqual([{ y: ['cat', ['a', 'b', null]] }]);
  });

  it('names the measures bars can be sorted by', () => {
    const context: any = { xFields: [cat], yFields: [temp], color: { field: null }, queryResult: { columns: [], rows, row_count: 3 } };
    const [cell] = generatePlot(context).cells;
    expect(getCategoryAxes((cell.content as any).options)!.x!.sortMeasureIds).toEqual(['temp']);
  });

  it.each([undefined, 30])('heatmaps do for both axes (cell size %s)', (manualSize) => {
    expect(categoryAxesOf([cat], [num], { globalChartType: 'heatmap', manualSize })).toEqual([
      { x: ['cat', ['a', 'b', null]], y: ['num', [9, 10]] },
    ]);
  });

  it('a value axis and a continuous dimension are none', () => {
    expect(categoryAxesOf([ts], [temp], { globalChartType: 'line' })).toEqual([{}]);
    expect(categoryAxesOf([], [temp])).toEqual([{}]);
  });
});

describe('charts follow the order of the sheet', () => {
  const manual: CategoryOrders = { cat: { mode: 'manual', values: ['b', '__NULL__', 'a'] } };
  const ordered = ['b', null, 'a'];
  const optionsOf = (xFields: Field[], yFields: Field[], extra: Partial<ChartGenerationContext> = {}): any[] =>
    generatePlot({
      xFields, yFields,
      color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
      sizeRange: [4, 20],
      queryResult: { columns: [], rows, row_count: rows.length },
      categoryOrders: manual,
      ...extra,
    }).cells.map((cell) => (cell.content as any).options);

  // The scale and the declared values have to agree, or a click would hit the wrong category.
  it.each<[string, Partial<ChartGenerationContext>]>([
    ['bars', {}],
    ['lines', { globalChartType: 'line' }],
    ['areas', { globalChartType: 'line', lineVariant: 'stackedArea' }],
    ['dots', { globalChartType: 'scatter' }],
  ])('%s, in both directions', (_name, extra) => {
    const [vertical] = optionsOf([cat], [temp], extra);
    const [horizontal] = optionsOf([temp], [cat], extra);
    expect([vertical.x.domain, getCategoryAxes(vertical)!.x!.values]).toEqual([ordered, ordered]);
    expect([horizontal.y.domain, getCategoryAxes(horizontal)!.y!.values]).toEqual([ordered, ordered]);
  });

  it('tick strips, heatmaps and Gantt charts', () => {
    expect(optionsOf([ts], [cat], { globalChartType: 'tick' })[0].y.domain).toEqual(ordered);
    expect(optionsOf([cat], [num], { globalChartType: 'heatmap' })[0].x.domain).toEqual(ordered);
    expect(optionsOf([ts], [cat], { globalChartType: 'gantt', sizeField: temp })[0].y.domain).toEqual(ordered);
  });

  it('facets, but not the other fields', () => {
    const axes = categoryAxesOf([cat, site], [temp], { categoryOrders: { ...manual, site: { mode: 'desc' } } });
    expect(axes).toEqual([{ x: ['site', ['s1']] }, { x: ['site', ['s2']] }, { x: ['site', ['s1']] }]);
    expect(categoryAxesOf([cat, site], [temp], { categoryOrders: { site: { mode: 'desc' } } }))
      .toEqual([{ x: ['site', ['s1']] }, { x: ['site', ['s1']] }, { x: ['site', ['s2']] }]);
  });

  it('facets with independent axes', () => {
    const domains = optionsOf([cat], [site, temp], { independentDomains: { x: true, y: true } }).map((options) => options.x.domain);
    expect(domains).toEqual([ordered, ordered]);
  });

  it('"sort by value" wins, and equal values keep the order of the sheet', () => {
    const sorted = { ...temp, barSortOrder: 'desc' as const };
    expect(optionsOf([cat], [sorted])[0].x.domain).toEqual([null, 'a', 'b']);
    const equal = rows.map((row) => ({ ...row, 'AVG(temp)': 5 }));
    expect(optionsOf([cat], [sorted], { queryResult: { columns: [], rows: equal, row_count: 3 } })[0].x.domain).toEqual(ordered);
  });

  it('colors stay in natural order', () => {
    const color = { field: cat, scheme: 'tableau10', bias: 0, reversed: false, manual: '' };
    const colorOf = (categoryOrders: any) => optionsOf([cat], [temp], { color, categoryOrders })[0].color;
    expect(colorOf(manual)).toEqual(colorOf(undefined));
  });
});
