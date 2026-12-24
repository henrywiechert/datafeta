// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/** % Difference is a fraction in the data and a percentage wherever a chart writes it. */
import { generatePlot } from './observablePlotGenerator';
import { ChartGenerationContext } from './types';
import { Field } from '../types';

jest.mock('@observablehq/plot', () => {
  const mark = (type: string) => (data: any, opts: any) => ({ type, data, opts });
  const marks = ['areaX', 'areaY', 'barX', 'barY', 'dot', 'line', 'lineX', 'lineY', 'ruleX', 'ruleY', 'text', 'textX', 'textY', 'tickX', 'tickY'];
  const passthrough = (opts: any) => opts;
  return {
    ...Object.fromEntries(marks.map((type) => [type, mark(type)])),
    stackX: passthrough, stackY: passthrough, stackX2: passthrough, stackY2: passthrough,
    windowX: (_w: any, opts: any) => opts, windowY: (_w: any, opts: any) => opts,
  };
});

const field = (columnName: string, extra: Partial<Field> = {}): Field =>
  ({ id: columnName, columnName, type: 'dimension', flavour: 'discrete', dataType: 'string', ...extra });
const day = field('day', { flavour: 'continuous', dataType: 'integer' });
const site = field('site');
const kind = field('kind');
const change = field('v', {
  type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum', windowCalc: 'percent_difference',
});
const plain = field('w', { type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum' });

const COLUMN = 'PCT_DIFF(SUM(v))';
const rows = ['s1', 's2'].flatMap((s) => ['a', 'b'].flatMap((k) => [1, 2, 3].map((d) => ({
  site: s, kind: k, day: d, [COLUMN]: d * 0.05, 'SUM(w)': d,
}))));

function plots(xFields: Field[], yFields: Field[], extra: Partial<ChartGenerationContext> = {}): any[] {
  return generatePlot({
    xFields,
    yFields,
    color: { field: kind, scheme: '', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    manualSize: 2,
    globalChartType: 'line',
    queryResult: { columns: [], rows, row_count: rows.length },
    ...extra,
  }).cells.filter((cell) => cell.content.kind === 'plot').map((cell) => (cell.content as any).options);
}

const tooltipText = (options: any) => {
  const { data, getFields } = options.__customTooltip;
  const row = data.find((r: any) => r[COLUMN] === 0.05);
  return getFields(row).find((f: any) => f.value === 0.05).formattedValue;
};

test.each(['line', 'scatter', 'bar'] as const)('%s chart: axis and tooltip, plain and faceted', (globalChartType) => {
  for (const xFields of [[day], [site, day]]) {
    const cells = plots(xFields, [change], { globalChartType });
    expect(cells.length).toBeGreaterThan(0);
    for (const options of cells) {
      expect(options.y.tickFormat(0.05)).toBe('5%');
      expect(options.x.tickFormat?.(1)).not.toBe('100%');
      expect(tooltipText(options)).toBe('5%');
    }
  }
});

test('bars over a discrete field, ordered by a day in the tooltip', () => {
  const [options] = plots([site], [change], { globalChartType: 'bar', tooltipFields: [day] });
  expect(options.y.tickFormat(0.05)).toBe('5%');
});

test('only the axis of the calculation is in percent', () => {
  const [first, second] = plots([day], [change, plain]);
  expect(first.y.tickFormat(0.05)).toBe('5%');
  expect(second.y.tickFormat).toBeUndefined();
});

test('the pinned comparison and value labels', () => {
  const [options] = plots([day], [change], { labelsEnabled: true, labelSamplingStrategy: 'all' } as any);
  const { data, getPinnedComparison } = options.__customTooltip;
  expect(getPinnedComparison(data[0]).items[0].formattedValue).toMatch(/%$/);
  const labels = options.marks.find((mark: any) => mark?.type === 'text' && typeof mark.opts.text === 'function');
  expect(labels.data.map(labels.opts.text)).toContain('5%');
});

test('without an ordering dimension the values are plain sums and stay numbers', () => {
  const [options] = plots([site], [change], { globalChartType: 'bar' });
  expect(options.y.tickFormat).toBeUndefined();
  expect(tooltipText(options)).toBe('0.05');
});

test('"index to 100" leaves percent changes alone', () => {
  const [options] = plots([day], [change], { rebaseSeries: true });
  expect(options.y.domain[1]).toBeLessThan(1);
  expect(options.y.tickFormat(0.05)).toBe('5%');
});
