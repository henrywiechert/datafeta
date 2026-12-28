// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { generatePlot } from './observablePlotGenerator';
import { ChartGenerationContext } from './types';
import { Field, UserChartType } from '../types';
import { getValueAxes } from './domains/axisRange';
import { detectDefaultUserChartType } from './helpers/chartTypeResolver';
import { isDateMeasure } from './helpers/dateMeasure';
import { sortCategoriesByMeasure } from './utils/categoryOrder';
import { formatValue } from './utils/labelUtils';

jest.mock('@observablehq/plot', () => {
  const mark = (type: string) => (data: any, opts: any) => ({ type, data, opts });
  const passthrough = (_opts: any, config: any) => config;
  const marks = ['areaX', 'areaY', 'barX', 'barY', 'dot', 'line', 'lineX', 'lineY', 'ruleX', 'ruleY', 'text', 'tickX', 'tickY'];
  return {
    ...Object.fromEntries(marks.map((type) => [type, mark(type)])),
    windowX: passthrough,
    windowY: passthrough,
  };
});

const day = (n: number) => new Date(Date.UTC(2024, 0, n));
const cat: Field = { id: 'cat', columnName: 'cat', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const site: Field = { ...cat, id: 'site', columnName: 'site' };
const start: Field = { id: 'start', columnName: 'start', type: 'dimension', flavour: 'continuous', dataType: 'datetime' };
const latest: Field = { id: 'latest', columnName: 'd', type: 'measure', flavour: 'continuous', dataType: 'datetime', aggregation: 'max' };
const sales: Field = { id: 'sales', columnName: 'sales', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum' };

const rows = ['s1', 's2'].flatMap((s, i) => [
  { site: s, cat: 'a', start: day(1), 'MAX(d)': day(10 + i), 'SUM(sales)': 5 },
  { site: s, cat: 'b', start: day(2), 'MAX(d)': day(20 + i), 'SUM(sales)': 7 },
]);

function chart(xFields: Field[], yFields: Field[], extra: Partial<ChartGenerationContext> = {}): any[] {
  const data = [...xFields, ...yFields, extra.color?.field].includes(site) ? rows : rows.slice(0, 2);
  const color = { field: null, scheme: '', bias: 0, reversed: false, manual: '' };
  return generatePlot({
    xFields,
    yFields,
    color,
    sizeRange: [4, 20],
    manualSize: 40,
    queryResult: { columns: [], rows: data, row_count: data.length },
    globalChartType: detectDefaultUserChartType(xFields, yFields),
    ...extra,
  }).cells.filter((cell) => cell.content.kind === 'plot').map((cell) => (cell.content as any).options);
}

const markTypes = (options: any) => options.marks.flat().map((mark: any) => mark.type);

/** The date axis covers the dates closely, and only dots are drawn. */
function expectDots(options: any, axis: 'x' | 'y') {
  const { domain } = options[axis];
  expect(domain.every((end: unknown) => end instanceof Date)).toBe(true);
  expect(+domain[0]).toBeGreaterThan(+day(8));
  expect(+domain[0]).toBeLessThanOrEqual(+day(10));
  expect(+domain[1]).toBeGreaterThanOrEqual(+day(20));
  expect(+domain[1]).toBeLessThan(+day(23));
  expect(markTypes(options)).toContain('dot');
  ['barX', 'barY', 'line', 'lineX', 'lineY', 'areaX', 'areaY'].forEach((type) => expect(markTypes(options)).not.toContain(type));
}

const dotOf = (options: any) => options.marks.flat().find((mark: any) => mark.type === 'dot').opts;

describe('date measures', () => {
  it('tells dates from numbers', () => {
    expect(isDateMeasure(latest)).toBe(true);
    expect(isDateMeasure({ ...latest, dateTimePart: 'month', dateTimeMode: 'timeline' })).toBe(true);
    expect(isDateMeasure({ ...latest, dateTimePart: 'hour', dateTimeMode: 'distinct' })).toBe(false);
    expect(isDateMeasure({ ...latest, aggregation: 'count' })).toBe(false);
    expect(isDateMeasure(sales)).toBe(false);
    expect(isDateMeasure(start)).toBe(false);
  });

  it('picks dots on its own, and bars as soon as there are numbers', () => {
    expect(detectDefaultUserChartType([cat], [latest])).toBe('scatter');
    expect(detectDefaultUserChartType([start], [latest])).toBe('scatter');
    expect(detectDefaultUserChartType([cat], [latest, sales])).toBe('bar');
    expect(detectDefaultUserChartType([cat], [sales])).toBe('bar');
    expect(detectDefaultUserChartType([start], [sales])).toBe('line');
  });

  it.each<{ type: UserChartType | null; radius: number }>([
    { type: null, radius: 5 }, { type: 'bar', radius: 5 }, { type: 'line', radius: 5 }, { type: 'scatter', radius: 40 },
  ])('draws dots per category as $type', ({ type, radius }) => {
    const [vertical] = chart([cat], [latest], { globalChartType: type });
    expectDots(vertical, 'y');
    expect(vertical.y.type).toBe('utc');
    expect(dotOf(vertical).r).toBe(radius);
    expectDots(chart([latest], [cat], { globalChartType: type })[0], 'x');
  });

  it.each<UserChartType | null>([null, 'bar', 'line', 'scatter'])('draws dots over a continuous field as %p', (globalChartType) => {
    expectDots(chart([start], [latest], { globalChartType })[0], 'y');
    expectDots(chart([latest], [start], { globalChartType })[0], 'x');
  });

  it('draws dots for a stacked area, a percent stack, colors and facets', () => {
    expectDots(chart([cat], [latest], { globalChartType: 'line', lineVariant: 'stackedArea' })[0], 'y');
    const color = { field: site, scheme: '', bias: 0, reversed: false, manual: '' };
    expectDots(chart([cat], [latest], { globalChartType: 'bar', color, stackPercent: true })[0], 'y');
    const facets = chart([cat], [site, latest]);
    expect(facets).toHaveLength(2);
    facets.forEach((facet) => expectDots(facet, 'y'));
  });

  it('draws one dot without a category, and one per color', () => {
    const [single] = chart([], [latest], { queryResult: { columns: [], rows: [{ 'MAX(d)': day(10) }], row_count: 1 } });
    expect(markTypes(single)).toEqual(['dot']);
    expect(single.y.domain).toEqual([day(10), day(10)]);
    const color = { field: site, scheme: '', bias: 0, reversed: false, manual: '' };
    const [colored] = chart([], [latest], { color });
    expectDots(colored, 'y');
  });

  it('leaves the numbers next to it as bars from zero', () => {
    const [dates, numbers] = chart([cat], [latest, sales]);
    expectDots(dates, 'y');
    expect(dotOf(dates).r).toBe(5);
    expect(markTypes(numbers)).toContain('barY');
    expect(numbers.y.domain[0]).toBe(0);
  });

  it('offers neither a range nor a start at zero for the dates', () => {
    const extra = { valueAxisStart: 'zero' as const };
    [chart([cat], [latest], extra), chart([start], [latest], extra)].forEach(([options]) => {
      expect(getValueAxes(options)?.y).toBeUndefined();
      expectDots(options, 'y');
    });
  });

  it('writes dates in labels like the axis does', () => {
    expect(formatValue(day(10))).toBe('2024-01-10');
    expect(formatValue(new Date(+day(10) + 34_200_500))).toBe('2024-01-10 09:30:00.500');
  });

  it('sorts categories by their latest date', () => {
    const sorted = (barSortOrder: 'asc' | 'desc') =>
      sortCategoriesByMeasure(['a', 'b'], [...rows].reverse(), 'cat', [{ ...latest, barSortOrder }]);
    expect(sorted('asc')).toEqual(['a', 'b']);
    expect(sorted('desc')).toEqual(['b', 'a']);
  });
});
