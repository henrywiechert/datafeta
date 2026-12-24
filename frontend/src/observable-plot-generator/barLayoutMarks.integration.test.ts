// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { generatePlot } from './observablePlotGenerator';
import { ChartGenerationContext } from './types';
import { Field } from '../types';
import { DOMAIN_PAD_RATIO } from '../config/chartLayoutConfig';

jest.mock('@observablehq/plot', () => {
  const mark = (type: string) => (data: any, opts: any) => ({ type, data, opts });
  const marks = ['areaX', 'areaY', 'barX', 'barY', 'dot', 'line', 'lineX', 'lineY', 'ruleX', 'ruleY', 'text', 'textX', 'textY', 'tickX', 'tickY'];
  const stack = (name: string) => (opts: any) => ({ ...opts, stack: name });
  return {
    ...Object.fromEntries(marks.map((type) => [type, mark(type)])),
    ...Object.fromEntries(['stackX', 'stackX2', 'stackY', 'stackY2'].map((name) => [name, stack(name)])),
  };
});

const dim = (name: string): Field =>
  ({ id: name, columnName: name, type: 'dimension', flavour: 'discrete', dataType: 'string' });
const measure = (name: string, extra: Partial<Field> = {}): Field =>
  ({ id: name, columnName: name, type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum', ...extra });

const item = dim('item');
const site = dim('site');
const segment = dim('segment');
const value = measure('value');
const valueDescending = measure('value', { barSortOrder: 'desc' });

// Database order: "item10" sorts before "item2", unlike on the axis.
const rows = [
  { item: 'item1', 'SUM(value)': 10 },
  { item: 'item10', 'SUM(value)': 5 },
  { item: 'item2', 'SUM(value)': 20 },
];
const natural = () => ['item1', 'item2', 'item10'];
const splitBy = (column: string, values: string[]) =>
  values.flatMap((v) => rows.map((row) => ({ ...row, [column]: v })));

/** The options of every plot cell, as a line chart unless told otherwise. */
function plotOptions(
  xFields: Field[],
  yFields: Field[],
  data: any[],
  { colorField = null, ...extra }: Partial<ChartGenerationContext> & { colorField?: Field | null } = {},
) {
  const plot = generatePlot({
    xFields,
    yFields,
    color: { field: colorField, scheme: '', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    manualSize: 2,
    globalChartType: 'line',
    queryResult: { columns: [], rows: data, row_count: data.length },
    ...extra,
  });
  return plot.cells
    .filter((cell) => cell.content.kind === 'plot')
    .map((cell) => (cell.content as any).options);
}

/** Lines and areas over a discrete field; the lines of areas are lineX or lineY. */
const isLine = (mark: any) => ['line', 'lineX', 'lineY'].includes(mark.type);
/** The column of a channel, given as `column` or as `{ value: column, label }`. */
const columnOf = (channel: any) => channel?.value ?? channel;

/** Per plot cell: its marks, the line's categories in connection order, and the axis order. */
const lineCells = (...args: Parameters<typeof plotOptions>) =>
  plotOptions(...args).map((options) => {
    const line = options.marks.find(isLine);
    const categoryAxis = options.y.type === 'band' ? 'y' : 'x';
    const connected = Array.from(new Set(line.data.map((row: any) => row[line.opts[categoryAxis]])));
    return { marks: options.marks, line, connected, axis: options[categoryAxis].domain };
  });

describe('line over a discrete category', () => {
  const natural = ['item1', 'item2', 'item10'];
  const byValue = ['item2', 'item1', 'item10'];

  test.each([
    ['vertical', [item], [value], rows, null, natural],
    ['horizontal', [value], [item], rows, null, natural],
    ['sorted by value', [item], [valueDescending], rows, null, byValue],
    ['with color', [item], [value], splitBy('segment', ['p', 'q']), segment, natural],
    ['with color, sorted by value', [item], [valueDescending], splitBy('segment', ['p', 'q']), segment, byValue],
    ['faceted', [site, item], [value], splitBy('site', ['s1', 's2']), null, natural],
  ] as Array<[string, Field[], Field[], any[], Field | null, string[]]>)(
    '%s: connects the categories in axis order',
    (_name, xFields, yFields, data, colorField, expected) => {
      const cells = lineCells(xFields, yFields, data, { colorField });
      expect(cells.length).toBeGreaterThan(0);
      cells.forEach(({ connected, axis }) => {
        expect(axis).toEqual(expected);
        expect(connected).toEqual(expected);
      });
    },
  );

  test('a continuous color keeps one line, a discrete color splits it', () => {
    const [continuous] = lineCells([item], [value], rows, { colorField: value });
    expect(continuous.line.opts.z).toBeNull();
    const [discrete] = lineCells([item], [value], splitBy('segment', ['p', 'q']), { colorField: segment });
    expect(discrete.line.opts.z).toBe('segment');
  });

  test('lines of stacked areas follow the stacked edge, plain lines keep their values', () => {
    const data = splitBy('segment', ['p', 'q']);
    const [vertical] = lineCells([item], [value], data, { colorField: segment, lineVariant: 'area' });
    expect(vertical.marks[0].type).toBe('areaY');
    expect(vertical.line.opts.stack).toBe('stackY2');
    const [horizontal] = lineCells([value], [item], data, { colorField: segment, lineVariant: 'area' });
    expect(horizontal.line.opts.stack).toBe('stackX2');
    const [plain] = lineCells([item], [value], data, { colorField: segment });
    expect(plain.line.opts.stack).toBeUndefined();
  });
});

describe('discrete color on the bar layout', () => {
  // Two segments per item, so the stacked total is twice the largest value.
  const colored = splitBy('segment', ['p', 'q']);
  const from0 = (max: number) => [0, max * (1 + DOMAIN_PAD_RATIO)];
  const layouts: Array<[string, Field[], any[]]> = [
    ['plain', [item], colored],
    ['faceted', [site, item], ['s1', 's2'].flatMap((s) => colored.map((row) => ({ ...row, site: s })))],
  ];
  const marksOf = (options: any, types: string[]) => options.marks.filter((mark: any) => types.includes(mark.type));

  describe.each(layouts)('%s', (_name, xFields, data) => {
    const build = (extra: Partial<ChartGenerationContext>) => {
      const cells = plotOptions(xFields, [value], data, { colorField: segment, labelsEnabled: true, ...extra });
      expect(cells.length).toBeGreaterThan(0);
      return cells;
    };

    test.each([
      ['dots', { globalChartType: 'scatter' }, ['dot']],
      ['lines', { globalChartType: 'line' }, ['line']],
    ] as Array<[string, Partial<ChartGenerationContext>, string[]]>)(
      '%s and their labels sit at their own value, on an axis sized for it',
      (_mark, chart, types) => {
        build(chart).forEach((options) => {
          const [mark] = marksOf(options, types);
          expect(mark.opts.stack).toBeUndefined();
          const [label] = marksOf(options, ['text', 'textX', 'textY']);
          expect(label.opts).toMatchObject({ y: 'SUM(value)' });
          expect(label.opts.stack).toBeUndefined();
          expect(options.y.domain).toEqual(from0(20));
        });
      },
    );

    test.each([
      ['bars', { globalChartType: 'bar' }],
      ['areas', { globalChartType: 'line', lineVariant: 'area' }],
    ] as Array<[string, Partial<ChartGenerationContext>]>)('%s and their labels stay stacked', (_mark, chart) => {
      build(chart).forEach((options) => {
        const [label] = marksOf(options, ['text', 'textX', 'textY']);
        expect(label.opts.stack).toBe('stackY');
        expect(options.y.domain).toEqual(from0(40));
      });
    });

    test('dots can be fitted to the data, bars that stack keep zero', () => {
      build({ globalChartType: 'scatter', valueAxisStart: 'fit' }).forEach((options) =>
        expect(options.y.domain[0]).toBeGreaterThan(0));
      build({ globalChartType: 'bar', valueAxisStart: 'fit' }).forEach((options) =>
        expect(options.y.domain[0]).toBe(0));
    });
  });

  test('dots that share a category without a color are labelled one by one', () => {
    const [options] = plotOptions([item], [value], colored, {
      globalChartType: 'scatter', labelsEnabled: true, tooltipFields: [segment],
    });
    expect(marksOf(options, ['text'])[0].data).toHaveLength(colored.length);
  });
});

describe('labels without a category', () => {
  const totals = [{ segment: 'p', 'SUM(value)': 10 }, { segment: 'q', 'SUM(value)': 6 }];
  const perSite = (data: any[]) => ['s1', 's2'].flatMap((s) => data.map((row) => ({ ...row, site: s })));
  const single = [{ 'SUM(value)': 16 }];

  test.each([
    ['vertical, color', [], [value], totals, segment, 2],
    ['horizontal, color', [value], [], totals, segment, 2],
    ['vertical, no color', [], [value], single, null, 1],
    ['faceted, color', [], [site, value], perSite(totals), segment, 2],
    ['faceted horizontal, color', [site, value], [], perSite(totals), segment, 2],
    ['faceted, no color', [], [site, value], perSite(single), null, 1],
  ] as Array<[string, Field[], Field[], any[], Field | null, number]>)(
    '%s: every label is placed on the band of the bar',
    (_name, xFields, yFields, data, colorField, count) => {
      const cells = plotOptions(xFields, yFields, data, { colorField, globalChartType: 'bar', labelsEnabled: true });
      expect(cells.length).toBeGreaterThan(0);
      cells.forEach((options) => {
        const label = options.marks.find((mark: any) => mark.type.startsWith('text'));
        const bar = options.marks.find((mark: any) => mark.type.startsWith('bar'));
        const categoryAxis = bar.type === 'barY' ? 'x' : 'y';
        expect(label.data).toHaveLength(count);
        label.data.forEach((row: any) =>
          expect(options[categoryAxis].domain).toContain(row[label.opts[categoryAxis]]));
      });
    },
  );
});

describe('hover targets of lines', () => {
  // Line and area paths stand for a whole series, so tooltips need a dot per row.
  const colored = splitBy('segment', ['p', 'q']);

  test.each([
    ['line', 'line', [item], [value], undefined],
    ['horizontal line', 'line', [value], [item], undefined],
    ['area', 'area', [item], [value], 'stackY2'],
    ['horizontal area', 'area', [value], [item], 'stackX2'],
  ] as Array<[string, 'line' | 'area', Field[], Field[], string | undefined]>)(
    '%s: a visible and a larger transparent dot sit on every point',
    (_name, lineVariant, xFields, yFields, stack) => {
      const [options] = plotOptions(xFields, yFields, colored, { colorField: segment, lineVariant });
      const line = options.marks.find(isLine);
      const [visible, hover] = options.marks.filter((mark: any) => mark.type === 'dot');
      [visible, hover].forEach((dot) => {
        // Tooltips look rows up by index, so the dots must bind the same rows.
        expect(dot.data).toBe(options.__customTooltip.data);
        expect(dot.data).toHaveLength(colored.length);
        expect([columnOf(dot.opts.x), columnOf(dot.opts.y), dot.opts.stack]).toEqual([line.opts.x, line.opts.y, stack]);
      });
      expect(visible.opts.fill).toBe('segment');
      expect(hover.opts.fill).toBe('transparent');
      expect(hover.opts.r).toBeGreaterThan(visible.opts.r);
    },
  );

  test('only upright lines get the vertical guide line', () => {
    const [vertical] = plotOptions([item], [value], rows);
    const [horizontal] = plotOptions([value], [item], rows);
    const [bars] = plotOptions([item], [value], rows, { globalChartType: 'bar' });
    expect(vertical.__customTooltip.showVerticalGuideLine).toBe(true);
    expect(horizontal.__customTooltip.showVerticalGuideLine).toBeFalsy();
    expect(bars.__customTooltip.showVerticalGuideLine).toBeFalsy();
  });
});

describe('category order', () => {
  const rowsOf = (values: any[]) => values.map((v, idx) => ({ item: v, 'SUM(value)': idx + 1 }));
  const axisOf = (xFields: Field[], data: any[], yFields = [value]) =>
    plotOptions(xFields, yFields, data, { globalChartType: 'bar' as any }).map((options) => options.x.domain);

  test('negative numbers ascend, also next to an empty value', () => {
    expect(axisOf([item], rowsOf(['-5', '3', '-10']))).toEqual([['-10', '-5', '3']]);
    expect(axisOf([item], rowsOf(['-5', null, '3', '-10']))).toEqual([['-10', '-5', '3', null]]);
  });

  test('empty values come last, plain and faceted', () => {
    const data = rowsOf(['west', null, 'alpha']);
    expect(axisOf([item], data)).toEqual([['alpha', 'west', null]]);
    axisOf([site, item], data.map((row) => ({ ...row, site: 's1' }))).forEach((domain) =>
      expect(domain).toEqual(['alpha', 'west', null]));
  });

  test('dates are sorted by value over all rows of a date', () => {
    const day = (iso: string, v: number, s: string) => ({ item: new Date(iso), segment: s, site: 's1', 'SUM(value)': v });
    const data = [day('2026-01-05', 5, 'p'), day('2026-01-02', 4, 'p'), day('2026-01-02', 4, 'q')];
    const domains = axisOf([site, item], data, [valueDescending]);
    expect(domains.length).toBeGreaterThan(0);
    domains.forEach((domain) => expect(domain).toEqual(['2026-01-02', '2026-01-05']));
  });
});

describe('size and shape of dots and lines', () => {
  const weight = measure('weight');
  const facetRows = [['s1', 'a', 10], ['s1', 'b', 20], ['s2', 'a', 100], ['s2', 'c', 210]].map(
    ([s, i, w]) => ({ site: s, item: i, 'SUM(value)': 1, 'SUM(weight)': w }));
  const dotsOf = (options: any) => options.marks.find((mark: any) => mark.type === 'dot');
  /** One channel of the visible marks per row, over all cells. */
  const perRow = (cells: any[], mark: (options: any) => any, channel: string) =>
    cells.flatMap((options) => mark(options).data.map((row: any) => mark(options).opts[channel](row)));

  test('sizes are comparable across facets', () => {
    const encoded = { sizeField: weight, sizeRange: [4, 24] as [number, number] };
    const dots = plotOptions([site, item], [value], facetRows, { ...encoded, globalChartType: 'scatter' });
    expect(perRow(dots, dotsOf, 'r')).toEqual([4, 5, 13, 24]);
    // Plot must not apply its own size scale on top.
    dots.forEach((options) => expect(options.r).toEqual({ type: 'identity' }));
    const lineOf = (options: any) => options.marks.find(isLine);
    const lines = plotOptions([site, item], [value], facetRows, encoded);
    expect(perRow(lines, lineOf, 'strokeWidth')).toEqual([4, 5, 13, 24]);
  });

  test('a size field that is also the date axis keeps its sizes', () => {
    const data = ['2026-01-02', '2026-01-05'].map((day) => ({ item: new Date(day), 'SUM(value)': 1 }));
    const dots = plotOptions([item], [value], data, { sizeField: item, sizeRange: [4, 24], globalChartType: 'scatter' });
    expect(perRow(dots, dotsOf, 'r')).toEqual([4, 24]);
  });

  test('a shape field gives a value the same hollow symbol in every facet', () => {
    const cells = plotOptions([site, item], [value], facetRows, { shapeField: item, globalChartType: 'scatter' });
    // "a" is the most frequent value, then "b" and "c", as in the legend.
    expect(perRow(cells, dotsOf, 'symbol')).toEqual(['circle', 'square', 'circle', 'diamond']);
    cells.forEach((options) => {
      const { opts } = dotsOf(options);
      expect(opts.fill).toBe('none');
      expect(opts.stroke).toBeTruthy();
      // The inside of a hollow symbol reacts to the pointer too.
      expect(opts.pointerEvents).toBe('all');
    });
  });

  test('regular scatter charts share the symbols across facets as well', () => {
    const cells = plotOptions([item, weight], [value], facetRows, { shapeField: item, globalChartType: 'scatter' });
    expect(cells).toHaveLength(3);
    expect(perRow(cells, dotsOf, 'symbol')).toEqual(['circle', 'circle', 'square', 'diamond']);
  });

  test('the shape field is listed in the tooltip', () => {
    const data = splitBy('segment', ['p', 'q']);
    const [options] = plotOptions([item], [value], data, { shapeField: segment, globalChartType: 'scatter' });
    expect(options.__customTooltip.getFields(data[0]).map((f: any) => f.label)).toContain('segment');
    const [bars] = plotOptions([item], [value], data, { shapeField: segment, globalChartType: 'bar' as any });
    expect(bars.__customTooltip.getFields(data[0]).map((f: any) => f.label)).not.toContain('segment');
  });

  test('a manual shape applies to all dots, "none" keeps them filled', () => {
    const dotWith = (manualShape: string, xFields = [item]) =>
      dotsOf(plotOptions(xFields, [value], rows, { manualShape, globalChartType: 'scatter' })[0]).opts;
    expect(dotWith('star')).toMatchObject({ symbol: 'star', fill: 'none' });
    expect(dotWith('star', [])).toMatchObject({ symbol: 'star', fill: 'none' });
    expect(dotWith('none').symbol).toBeUndefined();
    expect(dotWith('none').fill).not.toBe('none');
  });

  test('without a category every row is its own dot, with its shape and size', () => {
    const data = [['p', 10], ['q', 20]].map(([s, w]) => ({ segment: s, 'SUM(value)': w, 'SUM(weight)': w }));
    const cells = plotOptions([], [value], data, {
      shapeField: segment, sizeField: weight, sizeRange: [4, 24], globalChartType: 'scatter',
    });
    expect(perRow(cells, dotsOf, 'symbol')).toEqual(['circle', 'square']);
    expect(perRow(cells, dotsOf, 'r')).toEqual([4, 24]);
    const [, upper] = cells[0].y.domain;
    expect(upper).toBeGreaterThanOrEqual(20);
  });
});

describe('series of lines over a discrete field', () => {
  const kind = dim('kind');
  const weight = measure('weight');
  const seriesOf = (line: any) => {
    const z = typeof line.opts.z === 'function' ? line.opts.z : (row: any) => row[line.opts.z];
    const drawn = line.data.filter((row: any) => !line.opts.filter || line.opts.filter(row));
    const groups = new Map<any, any[]>();
    drawn.forEach((row: any) => groups.set(z(row), [...(groups.get(z(row)) ?? []), row]));
    return Array.from(groups.values());
  };
  const linesOf = (options: any) => options.marks.filter(isLine);
  const endLabelsOf = (options: any) =>
    options.marks.find((mark: any) => mark.type === 'text' && String(mark.opts.className).includes('series-end-label'));

  test.each([
    ['upright', [item], [value], natural()],
    ['horizontal', [value], [item], natural()],
    ['sorted by value', [item], [valueDescending], ['item2', 'item1', 'item10']],
  ] as Array<[string, Field[], Field[], string[]]>)(
    '%s: a line style field draws one line per value, each through the categories in axis order',
    (_name, xFields, yFields, order) => {
      const [options] = plotOptions(xFields, yFields, splitBy('kind', ['a', 'b']), { lineStyleField: kind });
      const lines = linesOf(options);
      expect(lines.map((line: any) => line.opts.strokeDasharray)).toEqual([undefined, '6,5']);
      lines.forEach((line: any) => {
        const series = seriesOf(line);
        expect(series).toHaveLength(1);
        expect(series[0].map((row: any) => row.item)).toEqual(order);
      });
      expect(options.__customTooltip.getFields(options.__customTooltip.data[0]).map((f: any) => f.label)).toContain('kind');
    },
  );

  test('a value has the same line style in every facet', () => {
    const data = [['s1', 'a'], ['s1', 'b'], ['s2', 'b']].flatMap(([s, k]) => rows.map((row) => ({ ...row, site: s, kind: k })));
    const cells = plotOptions([site, item], [value], data, { lineStyleField: kind });
    // "b" is the most frequent value, so it is solid, as in the legend.
    expect(cells.map((options) => linesOf(options).map((line: any) => [seriesOf(line)[0][0].kind, line.opts.strokeDasharray])))
      .toEqual([[['b', undefined], ['a', '6,5']], [['b', undefined]]]);
  });

  test('a fixed line style applies to the line', () => {
    const [options] = plotOptions([item], [value], rows, { manualLineStyle: 'dashed' });
    expect(linesOf(options)[0].opts.strokeDasharray).toBe('6,5');
  });

  test('color and line style together split the lines', () => {
    const data = splitBy('kind', ['a', 'b']).flatMap((row) => ['p', 'q'].map((s) => ({ ...row, segment: s })));
    const [options] = plotOptions([item], [value], data, { colorField: segment, lineStyleField: kind });
    expect(linesOf(options).flatMap(seriesOf)).toHaveLength(4);
  });

  test('continuous color "by series" draws one line per value, colored alike in every facet', () => {
    const data = [['s1', 0], ['s1', 1], ['s2', 100], ['s2', 101]].flatMap(([s, w]) =>
      rows.map((row) => ({ ...row, site: s, 'SUM(weight)': w })));
    const cells = plotOptions([site, item], [value], data, { colorField: weight, lineColorMode: 'bySeries' });
    const colors = cells.flatMap((options) => linesOf(options).flatMap((line: any) =>
      seriesOf(line).map((series) => line.opts.stroke(series[0]))));
    expect(colors).toHaveLength(4);
    // 0 and 1 are close on a scale up to 101; 0 and 100 are not.
    expect(new Set(colors).size).toBe(4);
    expect(colors[2]).not.toBe(colors[0]);
    expect(colors[3]).toBe('#08306b');
    expect(colors[1]).not.toBe('#08306b');
  });

  test('series names sit at the last category, inside the axis', () => {
    const data = splitBy('segment', ['p', 'q']);
    const [options] = plotOptions([item], [value], data, { colorField: segment, lineSeriesLabels: 'end' });
    const { data: bound, opts } = endLabelsOf(options);
    const labelled = bound.filter(opts.filter);
    expect(labelled.map((row: any) => [row.item, opts.text(row)])).toEqual([['item10', 'p'], ['item10', 'q']]);
    expect(opts.textAnchor).toBe('end');
    expect(options.x.domain).toEqual(natural());
    const [off] = plotOptions([item], [value], data, { colorField: segment });
    expect(endLabelsOf(off)).toBeUndefined();
  });

  test('a series without a value at the last category is named at its last point', () => {
    const data = splitBy('segment', ['p', 'q']).map((row: any) =>
      row.segment === 'q' && row.item === 'item10' ? { ...row, 'SUM(value)': null } : row);
    const [options] = plotOptions([item], [value], data, { colorField: segment, lineSeriesLabels: 'end' });
    const { data: bound, opts } = endLabelsOf(options);
    expect(bound.filter(opts.filter).map((row: any) => [row.item, row.segment])).toEqual([['item2', 'q'], ['item10', 'p']]);
  });

  test.each([
    ['upright', [item], [value]],
    ['horizontal', [value], [item]],
  ] as Array<[string, Field[], Field[]]>)('%s: a pinned point is compared with the other series of its category', (_name, xFields, yFields) => {
    const data = splitBy('segment', ['p', 'q']).map((row, idx) => ({ ...row, 'SUM(value)': idx + 1 }));
    const [options] = plotOptions(xFields, yFields, data, { colorField: segment });
    const { data: dots, getPinnedComparison } = options.__customTooltip;
    const comparison = getPinnedComparison(dots.find((row: any) => row.item === 'item2' && row.segment === 'p'));
    expect(comparison.items.map((entry: any) => [entry.seriesLabel, entry.value])).toEqual([['q', 6], ['p', 3]]);
    expect(comparison.xValue).toBe('item2');
    expect(comparison.items[0].percentDifference).toBeCloseTo(100);
  });

  test('without a category the blank one is not listed in the tooltip', () => {
    const data = [{ segment: 'p', 'SUM(value)': 10 }, { segment: 'q', 'SUM(value)': 20 }];
    const [options] = plotOptions([], [value], data, { colorField: segment });
    const { data: dots, getFields, getPinnedComparison } = options.__customTooltip;
    expect(getFields(dots[0]).map((f: any) => f.label)).toEqual(['value(sum)', 'segment']);
    expect(getPinnedComparison).toBeUndefined();
  });
});

describe('filled lines', () => {
  const colored = splitBy('segment', ['p', 'q']);
  const time: Field = { ...dim('t'), flavour: 'continuous', dataType: 'integer' };
  const overTime = ['p', 'q'].flatMap((s, i) => [1, 2, 3].map((t) => ({ t, segment: s, kind: s, 'SUM(value)': 100 + i * 10 + t })));
  const areaOf = (options: any) => options.marks.find((mark: any) => mark.type === 'areaX' || mark.type === 'areaY');

  test.each([
    ['discrete, upright', [item], [value], colored, 'areaY'],
    ['discrete, horizontal', [value], [item], colored, 'areaX'],
    ['continuous, upright', [time], [value], overTime, 'areaY'],
    ['continuous, horizontal', [value], [time], overTime, 'areaX'],
  ] as Array<[string, Field[], Field[], any[], string]>)(
    '%s: every line is filled down to zero, without stacking',
    (_name, xFields, yFields, data, type) => {
      const [options] = plotOptions(xFields, yFields, data, { colorField: segment, lineVariant: 'filled', areaFillOpacity: 0.4 });
      const area = areaOf(options);
      const line = options.marks.find(isLine);
      const axis = type === 'areaY' ? 'y' : 'x';
      expect(area.type).toBe(type);
      // Both ends are given: with one, Plot stacks the series.
      expect(area.opts[axis]).toBeUndefined();
      expect(area.opts[`${axis}1`](data[0])).toBe(0);
      expect(area.opts[`${axis}2`]).toBe('SUM(value)');
      expect(area.opts).toMatchObject({ z: line.opts.z, fill: 'segment', fillOpacity: 0.4 });
      // Highlighting finds the series of a path by its row index.
      expect(area.data).toBe(options.__seriesHighlightData);
      expect(line.opts.stack).toBeUndefined();
      expect(options.marks.indexOf(area)).toBeLessThan(options.marks.indexOf(line));
    },
  );

  test.each([
    ['discrete', [item], rows.map((row) => ({ ...row, 'SUM(value)': 1000 + row['SUM(value)'] }))],
    ['discrete, faceted', [site, item], splitBy('site', ['s1', 's2']).map((row) => ({ ...row, 'SUM(value)': 1000 + row['SUM(value)'] }))],
    ['continuous', [time], overTime],
  ] as Array<[string, Field[], any[]]>)('%s: the value axis keeps zero, also when fitted to the data', (_name, xFields, data) => {
    (['auto', 'fit'] as const).forEach((valueAxisStart) =>
      plotOptions(xFields, [value], data, { lineVariant: 'filled', valueAxisStart }).forEach((options) =>
        expect(options.y.domain[0]).toBe(0)));
    // Without the fill, "fit" still leaves zero out.
    plotOptions(xFields, [value], data, { valueAxisStart: 'fit' }).forEach((options) =>
      expect(options.y.domain[0]).toBeGreaterThan(0));
  });

  test('lines split by line style only are filled separately', () => {
    const [options] = plotOptions([time], [value], overTime, { lineStyleField: dim('kind'), lineVariant: 'filled' });
    const { z } = areaOf(options).opts;
    expect(new Set(overTime.map((row) => z(row))).size).toBe(2);
  });

  test('applies to a line chart picked automatically, and not to other charts', () => {
    const [auto] = plotOptions([time], [value], overTime, { colorField: segment, lineVariant: 'filled', globalChartType: null });
    expect(areaOf(auto)).toBeDefined();
    (['bar', 'scatter'] as any[]).forEach((globalChartType) => {
      const [other] = plotOptions([item], [value], colored, { colorField: segment, lineVariant: 'filled', globalChartType });
      expect(areaOf(other)).toBeUndefined();
    });
  });

  test('plain lines have no fill', () => {
    expect(areaOf(plotOptions([item], [value], colored, { colorField: segment })[0])).toBeUndefined();
  });
});
