// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { generatePlot, SAMPLED_STACK_NOTE } from './observablePlotGenerator';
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
    windowY: (_window: any, opts: any) => opts,
    windowX: (_window: any, opts: any) => opts,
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

const isLine = (mark: any) => mark.type === 'line';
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

  test('plain lines keep their values', () => {
    const [plain] = lineCells([item], [value], splitBy('segment', ['p', 'q']), { colorField: segment });
    expect(plain.line.opts.y).toBe('SUM(value)');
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
      ['areas', { globalChartType: 'line', lineVariant: 'stackedArea' }],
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
    ['line', 'line', [item], [value], 'SUM(value)'],
    ['horizontal line', 'line', [value], [item], 'SUM(value)'],
    ['area', 'stackedArea', [item], [value], '__stackOuter'],
    ['horizontal area', 'stackedArea', [value], [item], '__stackOuter'],
  ] as Array<[string, 'line' | 'stackedArea', Field[], Field[], string]>)(
    '%s: a visible and a larger transparent dot sit on every point',
    (_name, lineVariant, xFields, yFields, position) => {
      const [options] = plotOptions(xFields, yFields, colored, { colorField: segment, lineVariant });
      const line = options.marks.find(isLine);
      const [visible, hover] = options.marks.filter((mark: any) => mark.type === 'dot');
      [visible, hover].forEach((dot) => {
        // Tooltips look rows up by index, so the dots must bind the same rows.
        expect(dot.data).toBe(options.__customTooltip.data);
        expect(dot.data).toHaveLength(colored.length);
        expect([columnOf(dot.opts.x), columnOf(dot.opts.y)]).toContain(position);
        dot.data.forEach((row: any, i: number) =>
          expect([line.data[i][line.opts.x], line.data[i][line.opts.y]]).toEqual([row[columnOf(dot.opts.x)], row[columnOf(dot.opts.y)]]));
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

  test('one field on color and line style names a series once', () => {
    const [options] = plotOptions([item], [value], splitBy('segment', ['p', 'q']), { colorField: segment, lineStyleField: segment });
    expect(linesOf(options).flatMap(seriesOf)).toHaveLength(2);
    const { data, getPinnedComparison } = options.__customTooltip;
    expect(getPinnedComparison(data[0]).items.map((entry: any) => entry.seriesLabel).sort()).toEqual(['p', 'q']);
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

describe('stacked areas', () => {
  const kind = dim('kind');
  const time: Field = { ...dim('t'), flavour: 'continuous', dataType: 'integer' };
  const over = (column: string, positions: any[]) =>
    positions.flatMap((position, i) => ['p', 'q'].map((s, k) => ({ [column]: position, segment: s, kind: s, 'SUM(value)': 10 * (k + 1) + i })));
  const areaOf = (options: any) => options.marks.find((mark: any) => mark.type === 'areaX' || mark.type === 'areaY');
  /** [position, inner edge, outer edge] of a series' outline. */
  const outline = (options: any, column: string, s: string) => {
    const { data, opts, type } = areaOf(options);
    const [inner, outer] = type === 'areaY' ? [opts.y1, opts.y2] : [opts.x1, opts.x2];
    return data.filter((row: any) => row.segment === s).map((row: any) => [row[column], row[inner], row[outer]]);
  };
  const stacked = { colorField: segment, lineVariant: 'stackedArea' as const };

  test.each([
    ['discrete, upright', 'item', ['item1', 'item2'], [item], [value]],
    ['discrete, horizontal', 'item', ['item1', 'item2'], [value], [item]],
    ['continuous, upright', 't', [1, 2], [time], [value]],
    ['continuous, horizontal', 't', [1, 2], [value], [time]],
  ] as Array<[string, string, any[], Field[], Field[]]>)(
    '%s: areas, lines and dots share the stacked positions, the axis fits the total',
    (_name, column, positions, xFields, yFields) => {
      const [options] = plotOptions(xFields, yFields, over(column, positions), stacked);
      const [first, second] = positions;
      expect(outline(options, column, 'p')).toEqual([[first, 0, 10], [second, 0, 11]]);
      expect(outline(options, column, 'q')).toEqual([[first, 10, 30], [second, 11, 32]]);
      const line = options.marks.find(isLine);
      const dot = options.marks.find((mark: any) => mark.type === 'dot');
      const valueAxis = areaOf(options).type === 'areaY' ? 'y' : 'x';
      expect(line.opts[valueAxis]).toBe('__stackLine');
      line.data.forEach((row: any) => expect(row.__stackLine).toBe(row.__stackOuter));
      expect(columnOf(dot.opts[valueAxis])).toBe('__stackOuter');
      expect(options[valueAxis].domain[0]).toBe(0);
      expect(options[valueAxis].domain[1]).toBeGreaterThanOrEqual(32);
      expect(options[valueAxis].domain[1]).toBeLessThan(40);
      // The tooltip shows the value itself.
      const { data, getFields, getPinnedComparison } = options.__customTooltip;
      const q = data.find((row: any) => row.segment === 'q');
      expect(getFields(q).find((entry: any) => entry.label === 'value(sum)').value).toBe(20);
      expect(getPinnedComparison(q).items.map((entry: any) => entry.value)).toEqual([20, 10]);
    },
  );

  test.each([
    ['discrete', 'item', ['item1', 'item2', 'item10'], item],
    ['continuous', 't', [1, 2, 3], time],
  ] as Array<[string, string, any[], Field]>)('%s: a series without a row counts as zero', (_name, column, positions, field) => {
    const data = over(column, positions).filter((row: any) => !(row[column] === positions[1] && row.segment === 'p'));
    const [options] = plotOptions([field], [value], data, stacked);
    expect(outline(options, column, 'p')[1]).toEqual([positions[1], 0, 0]);
    expect(outline(options, column, 'q')[1]).toEqual([positions[1], 0, 21]);
    expect(options.__customTooltip.data).toHaveLength(5);
  });

  test('a line style field alone also stacks, all styles on one stack', () => {
    [[item, over('item', ['item1', 'item2'])], [time, over('t', [1, 2])]].forEach(([field, data]) => {
      const [options] = plotOptions([field as Field], [value], data as any[], { lineStyleField: kind, lineVariant: 'stackedArea' });
      const lines = options.marks.filter(isLine);
      expect(lines.map((line: any) => line.opts.strokeDasharray)).toEqual([undefined, '6,5']);
      lines.forEach((line: any) => expect(line.data).toBe(areaOf(options).data));
      expect(Math.max(...areaOf(options).data.map((row: any) => row.__stackOuter))).toBe(32);
    });
  });

  test('facets share the axis of the largest total', () => {
    const data = [1, 3].flatMap((factor, i) => over('t', [1, 2]).map((row) => ({ ...row, site: `s${i}`, 'SUM(value)': row['SUM(value)'] * factor })));
    const cells = plotOptions([site, time], [value], data, stacked);
    expect(cells).toHaveLength(2);
    cells.forEach((options) => expect(options.y.domain).toEqual(cells[0].y.domain));
    expect(cells[0].y.domain[1]).toBeGreaterThanOrEqual(96);
  });

  test('data labels sit in their segment and gaps have none', () => {
    const data = over('t', [1, 2]).filter((row) => !(row.t === 2 && row.segment === 'p'));
    const [options] = plotOptions([time], [value], data, { ...stacked, labelFields: [value], labelsEnabled: true });
    const label = options.marks.find((mark: any) => mark.type === 'text');
    expect(label.opts.y).toBe('__stackMiddle');
    expect(label.data).toHaveLength(3);
  });

  test('overlays computed from the own values of the series are left out, reference lines stay', () => {
    const overlays: any[] = [
      { type: 'movingAverage', enabled: true, params: { windowSize: 2 } },
      { type: 'referenceLines', enabled: true, params: { lines: [{ id: 'a', axis: 'y', value: 5 }] } },
    ];
    const added = (lineVariant: any, active: any[]) => {
      const marksWith = (extra: any) =>
        plotOptions([time], [value], over('t', [1, 2, 3]), { colorField: segment, lineVariant, ...extra })[0].marks.length;
      return marksWith({ overlays: active }) - marksWith({});
    };
    expect(added('filled', [overlays[0]])).toBeGreaterThan(0);
    expect(added('stackedArea', [overlays[0]])).toBe(0);
    expect(added('stackedArea', [overlays[1]])).toBeGreaterThan(0);
  });

  test('"index to 100" does not apply to stacked series', () => {
    const heights = (extra: any) => areaOf(plotOptions([time], [value], over('t', [1, 2]), { rebaseSeries: true, ...extra })[0]);
    expect(Math.max(...heights(stacked).data.map((row: any) => row.__stackOuter))).toBe(32);
    expect(heights({ ...stacked, lineVariant: 'filled' }).data[0]['SUM(value)']).toBe(100);
  });

  test('sampled data gets a note, as the totals are too low', () => {
    const data = over('t', [1, 2]);
    const notes = (lineVariant: any) => {
      const queryResult = { columns: [], rows: data, row_count: data.length, sampled: { limit: 4, type: 'line' as const } };
      const [options] = plotOptions([time], [value], data, { colorField: segment, lineVariant, queryResult });
      return options.marks.filter((mark: any) => mark.type === 'text').flatMap((mark: any) => mark.data);
    };
    expect(notes('stackedArea')).toEqual([SAMPLED_STACK_NOTE]);
    expect(notes('filled')).toEqual([]);
  });
});

describe('100% bars and areas', () => {
  const time: Field = { ...dim('t'), flavour: 'continuous', dataType: 'integer' };
  const valuesAt = (column: string, values: Record<string, number[]>) => Object.entries(values).flatMap(([position, list]) =>
    list.map((v, i) => ({ [column]: column === 't' ? Number(position) : position, segment: 'pqr'[i], 'SUM(value)': v })));
  const bars = { colorField: segment, globalChartType: 'bar' as const, stackPercent: true };
  const areas = { colorField: segment, lineVariant: 'stackedArea' as const, stackPercent: true };
  const sharesOf = (options: any) => options.__customTooltip.data.map((row: any) => row.__share);
  const all = { a: [60, 20, 20], b: [1, 3, 0] };

  test.each([
    ['bars, upright', [item], [value], 'item', bars, 'y'],
    ['bars, horizontal', [value], [item], 'item', bars, 'x'],
    ['areas over a discrete field', [item], [value], 'item', areas, 'y'],
    ['areas over a continuous field', [time], [value], 't', areas, 'y'],
  ] as Array<[string, Field[], Field[], string, any, 'x' | 'y']>)('%s: each part is its share of the total', (_name, xFields, yFields, column, extra, axis) => {
    const data = valuesAt(column, column === 't' ? { 1: all.a, 2: all.b } : all);
    const [options] = plotOptions(xFields, yFields, data, extra);
    expect(sharesOf(options)).toEqual([0.6, 0.2, 0.2, 0.25, 0.75, 0]);
    expect(options[axis].domain).toEqual([0, 1]);
    expect(options[axis].tickFormat(0.25)).toBe('25%');
    expect(options[axis].label).toBe('value (% of total)');
    const mark = options.marks[0];
    if (extra === bars) expect(mark.opts[axis]).toBe('__share');
    else expect(Math.max(...mark.data.map((row: any) => row.__stackOuter))).toBeCloseTo(1);
    // The tooltip shows the value and the share.
    const fields = options.__customTooltip.getFields(options.__customTooltip.data[0]);
    const at = fields.findIndex((f: any) => f.label === 'value(sum)');
    expect([fields[at].value, fields[at + 1].label, fields[at + 1].formattedValue]).toEqual([60, 'Share', '60%']);
    expect(fields[at + 1].sourceField).toBeUndefined();
  });

  test('negative values count by size and are drawn below zero, in every facet on one axis', () => {
    const data = [
      ...valuesAt('item', { a: [60, 20, -20] }).map((row) => ({ ...row, site: 's1' })),
      ...valuesAt('item', { a: [1, 1, 2] }).map((row) => ({ ...row, site: 's2' })),
    ];
    [bars, areas].forEach((extra) => {
      const cells = plotOptions([site, item], [value], data, extra);
      expect(cells.map(sharesOf)).toEqual([[0.6, 0.2, -0.2], [0.25, 0.25, 0.5]]);
      cells.forEach((options) => expect(options.y.domain).toEqual([-0.2, 1]));
    });
  });

  test('value labels sit in their segment', () => {
    const labels = { labelFields: [value], labelsEnabled: true };
    const labelOf = (xFields: Field[], data: any[], extra: any) =>
      plotOptions(xFields, [value], data, { ...extra, ...labels })[0].marks.find((mark: any) => mark.type.startsWith('text'));
    const bar = labelOf([item], valuesAt('item', all), bars);
    expect(bar.opts).toMatchObject({ y: '__share', stack: 'stackY' });
    expect(bar.data[0].__share).toBe(0.6);
    expect(labelOf([], valuesAt('item', { a: all.a }), bars).opts.y).toBe('__share');
    expect(labelOf([time], valuesAt('t', { 1: all.a }), areas).opts.y).toBe('__stackMiddle');
  });

  test('applies only to charts that stack, also with "fit to data"', () => {
    const data = valuesAt('item', all);
    const domainOf = (extra: any) => plotOptions([item], [value], data, extra)[0].y.domain;
    expect(domainOf({ ...bars, valueAxisStart: 'fit' })).toEqual([0, 1]);
    // Lines and dots compare values, a bar without parts has nothing to share.
    expect(domainOf({ ...areas, lineVariant: 'filled' })[1]).toBeGreaterThan(50);
    expect(domainOf({ ...bars, globalChartType: 'scatter' })[1]).toBeGreaterThan(50);
    expect(domainOf({ ...bars, colorField: null })[1]).toBeGreaterThan(50);
    expect(domainOf({ ...bars, stackPercent: false })[1]).toBeGreaterThan(50);
  });

  test('a total of zero has no shares', () => {
    const [options] = plotOptions([item], [value], valuesAt('item', { a: [0, 0] }), bars);
    expect(sharesOf(options)).toEqual([0, 0]);
    expect(options.y.domain).toEqual([0, 1]);
  });
});
