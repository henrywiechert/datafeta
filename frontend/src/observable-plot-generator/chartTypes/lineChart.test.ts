// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { buildLineOptions, LineBuildParams, harmonizeLineChartDomains } from './lineChart';
import { buildLineStyleEncoding, getLineStyleDashArray } from '../utils/lineStyleUtils';

let warnSpy: jest.SpyInstance;

beforeEach(() => {
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warnSpy.mockRestore();
});

jest.mock('@observablehq/plot', () => ({
  areaX: (data: any[], opts: any) => ({ type: 'areaX', data, opts }),
  areaY: (data: any[], opts: any) => ({ type: 'areaY', data, opts }),
  line: (data: any[], opts: any) => ({ type: 'line', data, opts }),
  dot: (data: any[], opts: any) => ({ type: 'dot', data, opts }),
  text: (data: any[], opts: any) => ({ type: 'text', data, opts }),
}));

function color(field: any, scheme = ''): any {
  return { field, scheme, bias: 0, reversed: false, manual: '' };
}

/**
 * Generate N rows with a numeric X and Y.
 * Y values cluster around `yCenter` with small jitter, plus optional outliers.
 */
function generateRows(
  n: number,
  yCenter: number,
  yJitter: number,
  outliers: { x: number; y: number }[] = []
): any[] {
  const rows: any[] = [];
  for (let i = 0; i < n; i++) {
    rows.push({
      x: i,
      'AVG(y)': yCenter + (i % 2 === 0 ? yJitter : -yJitter),
    });
  }
  for (const o of outliers) {
    rows.push({ x: o.x, 'AVG(y)': o.y });
  }
  return rows;
}

describe('buildLineOptions – dependent-axis domain always recomputed from data', () => {
  const makeParams = (data: any[], domain?: LineBuildParams['domain']): LineBuildParams => ({
    data,
    xColumn: 'x',
    yColumn: 'AVG(y)',
    orientation: 'horizontal',
    labels: { x: 'X', y: 'AVG(y)' },
    domain,
  });

  test('recomputes Y domain when bin-aggregation fires (horizontal)', () => {
    const data = generateRows(1999, 75, 25, [{ x: 9999, y: 10_000 }]);
    const rawDomain: LineBuildParams['domain'] = { y: [0, 10_500] };

    const opts = buildLineOptions(makeParams(data, rawDomain));
    const yDomain = (opts.y as any)?.domain as [number, number];

    expect(yDomain).toBeDefined();
    expect(yDomain).not.toEqual([0, 10_500]);
    expect(yDomain[0]).toBeLessThan(55);
    expect(yDomain[1]).toBeLessThanOrEqual(10_000 * 1.06);
  });

  test('recomputes Y domain even when no binning is needed', () => {
    // 500 rows (below the 1000 budget) – no binning, but domain is still
    // recomputed from the actual data values (Y ∈ [50, 100]).
    const data = generateRows(500, 75, 25);
    const inflatedDomain: LineBuildParams['domain'] = { y: [0, 400_000] };

    const opts = buildLineOptions(makeParams(data, inflatedDomain));
    const yDomain = (opts.y as any)?.domain as [number, number];

    // Should be much tighter than the caller-supplied [0, 400_000]
    expect(yDomain).toBeDefined();
    expect(yDomain[0]).toBeLessThan(55);
    expect(yDomain[1]).toBeLessThanOrEqual(110);
  });

  test('recomputes X domain for vertical orientation (dependent axis is X)', () => {
    const data: any[] = [];
    for (let i = 0; i < 1999; i++) {
      data.push({ x: 75 + (i % 2 === 0 ? 25 : -25), 'AVG(y)': i });
    }
    data.push({ x: 10_000, 'AVG(y)': 9999 });

    const rawDomain: LineBuildParams['domain'] = { x: [0, 10_500] };
    const opts = buildLineOptions({
      data,
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'vertical',
      labels: { x: 'X', y: 'Y' },
      domain: rawDomain,
    });

    const xDomain = (opts.x as any)?.domain as [number, number];
    expect(xDomain).toBeDefined();
    expect(xDomain).not.toEqual([0, 10_500]);
    expect(xDomain[0]).toBeLessThan(55);
    // Y domain (independent axis for vertical) is not recomputed
    const yDomain = (opts.y as any)?.domain;
    expect(yDomain).toBeUndefined();
  });

  test('works when no caller domain is provided', () => {
    const data = generateRows(2000, 75, 25);

    const opts = buildLineOptions(makeParams(data, undefined));
    const yDomain = (opts.y as any)?.domain as [number, number];

    expect(yDomain).toBeDefined();
    expect(yDomain[0]).toBeGreaterThanOrEqual(40);
    expect(yDomain[1]).toBeLessThanOrEqual(120);
  });

  test('handles constant Y values after binning', () => {
    const data: any[] = [];
    for (let i = 0; i < 2000; i++) {
      data.push({ x: i, 'AVG(y)': 42 });
    }

    const opts = buildLineOptions(makeParams(data, { y: [0, 100] }));
    const yDomain = (opts.y as any)?.domain as [number, number];

    expect(yDomain).toBeDefined();
    expect(yDomain[0]).toBeLessThan(42);
    expect(yDomain[1]).toBeGreaterThan(42);
  });

  test('attaches __lineChartDomainInfo metadata', () => {
    const data = generateRows(500, 75, 25);
    const opts = buildLineOptions(makeParams(data, undefined));
    const infos = (opts as any).__lineChartDomainInfo;

    expect(Array.isArray(infos)).toBe(true);
    const info = infos.find((i: any) => i.axis === 'y');
    expect(info).toBeDefined();
    expect(info.column).toBe('AVG(y)');
    expect(info.domain).toBeDefined();
    expect(info.domain[0]).toBeLessThan(55);
    expect(info.domain[1]).toBeLessThanOrEqual(110);
  });

  test('also recomputes for faceted charts (coordinator harmonizes later)', () => {
    // Even with facetFields, buildLineOptions recomputes from local data.
    // harmonizeLineChartDomains (called by the coordinator) merges per-cell
    // domains into a shared scale afterwards.
    const data = generateRows(500, 75, 25);
    const inflatedDomain: LineBuildParams['domain'] = { y: [0, 400_000] };

    const opts = buildLineOptions({
      ...makeParams(data, inflatedDomain),
      facetFields: [{ id: 'f1', columnName: 'category', type: 'dimension', flavour: 'discrete' } as any],
    });
    const yDomain = (opts.y as any)?.domain as [number, number];

    // Not the inflated domain — recomputed from actual data
    expect(yDomain).toBeDefined();
    expect(yDomain[1]).toBeLessThan(200);
  });
});

describe('harmonizeLineChartDomains', () => {
  function makeMockPlot(
    axis: 'x' | 'y',
    column: string,
    domain: [number, number],
    position?: { row: number; col: number },
  ) {
    return {
      options: {
        [axis]: { label: column, domain },
        __lineChartDomainInfo: [{ axis, column, domain }],
      } as any,
      position,
    };
  }

  test('merges Y domains across multiple facet plots', () => {
    const plots = [
      makeMockPlot('y', 'AVG(y)', [10, 100]),
      makeMockPlot('y', 'AVG(y)', [5, 200]),
      makeMockPlot('y', 'AVG(y)', [20, 150]),
    ];

    harmonizeLineChartDomains(plots);

    // All plots should share the widest domain
    for (const p of plots) {
      expect((p.options.y as any).domain).toEqual([5, 200]);
    }
  });

  test('merges X domains for vertical line charts', () => {
    const plots = [
      makeMockPlot('x', 'AVG(x)', [0, 50]),
      makeMockPlot('x', 'AVG(x)', [-10, 80]),
    ];

    harmonizeLineChartDomains(plots);

    for (const p of plots) {
      expect((p.options.x as any).domain).toEqual([-10, 80]);
    }
  });

  test('leaves single-plot groups unchanged', () => {
    const plots = [makeMockPlot('y', 'AVG(y)', [10, 100])];

    harmonizeLineChartDomains(plots);

    expect((plots[0].options.y as any).domain).toEqual([10, 100]);
  });

  test('ignores plots without __lineChartDomainInfo', () => {
    const linePlot = makeMockPlot('y', 'AVG(y)', [10, 100]);
    const scatterPlot = { options: { y: { label: 'Y', domain: [0, 500] } } as any };

    harmonizeLineChartDomains([linePlot, scatterPlot]);

    // Line plot keeps its own domain (only 1 in its group)
    expect((linePlot.options.y as any).domain).toEqual([10, 100]);
    // Scatter plot is untouched
    expect((scatterPlot.options.y as any).domain).toEqual([0, 500]);
  });

  test('handles separate groups for different columns', () => {
    const plots = [
      makeMockPlot('y', 'AVG(a)', [10, 100]),
      makeMockPlot('y', 'AVG(a)', [5, 200]),
      makeMockPlot('y', 'AVG(b)', [0, 50]),
      makeMockPlot('y', 'AVG(b)', [0, 30]),
    ];

    harmonizeLineChartDomains(plots);

    expect((plots[0].options.y as any).domain).toEqual([5, 200]);
    expect((plots[1].options.y as any).domain).toEqual([5, 200]);
    expect((plots[2].options.y as any).domain).toEqual([0, 50]);
    expect((plots[3].options.y as any).domain).toEqual([0, 50]);
  });

  test('scopes Y harmonization to each grid row when Y is independent', () => {
    const plots = [
      makeMockPlot('y', 'AVG(y)', [10, 100], { row: 0, col: 0 }),
      makeMockPlot('y', 'AVG(y)', [20, 150], { row: 0, col: 1 }),
      makeMockPlot('y', 'AVG(y)', [0, 5], { row: 1, col: 0 }),
      makeMockPlot('y', 'AVG(y)', [1, 8], { row: 1, col: 1 }),
    ];

    harmonizeLineChartDomains(plots, { y: true });

    // Cells in a row share a domain (they share one axis in the left gutter)...
    expect((plots[0].options.y as any).domain).toEqual([10, 150]);
    expect((plots[1].options.y as any).domain).toEqual([10, 150]);
    // ...but the small-valued row keeps its own scale instead of being
    // stretched to the grid-wide [0, 150].
    expect((plots[2].options.y as any).domain).toEqual([0, 8]);
    expect((plots[3].options.y as any).domain).toEqual([0, 8]);
  });

  test('scopes X harmonization to each grid column when X is independent', () => {
    const plots = [
      makeMockPlot('x', 'AVG(x)', [10, 100], { row: 0, col: 0 }),
      makeMockPlot('x', 'AVG(x)', [0, 5], { row: 0, col: 1 }),
      makeMockPlot('x', 'AVG(x)', [20, 150], { row: 1, col: 0 }),
      makeMockPlot('x', 'AVG(x)', [1, 8], { row: 1, col: 1 }),
    ];

    harmonizeLineChartDomains(plots, { x: true });

    expect((plots[0].options.x as any).domain).toEqual([10, 150]);
    expect((plots[2].options.x as any).domain).toEqual([10, 150]);
    expect((plots[1].options.x as any).domain).toEqual([0, 8]);
    expect((plots[3].options.x as any).domain).toEqual([0, 8]);
  });

  test('does not partition an axis that is not marked independent', () => {
    const plots = [
      makeMockPlot('y', 'AVG(y)', [10, 100], { row: 0, col: 0 }),
      makeMockPlot('y', 'AVG(y)', [0, 5], { row: 1, col: 0 }),
    ];

    // Independent X must not loosen the shared Y scale.
    harmonizeLineChartDomains(plots, { x: true });

    expect((plots[0].options.y as any).domain).toEqual([0, 100]);
    expect((plots[1].options.y as any).domain).toEqual([0, 100]);
  });

  test('falls back to grid-wide harmonization when plots carry no position', () => {
    const plots = [
      makeMockPlot('y', 'AVG(y)', [10, 100]),
      makeMockPlot('y', 'AVG(y)', [0, 5]),
    ];

    harmonizeLineChartDomains(plots, { y: true });

    expect((plots[0].options.y as any).domain).toEqual([0, 100]);
    expect((plots[1].options.y as any).domain).toEqual([0, 100]);
  });
});

describe('empty facet cells share the harmonized domain', () => {
  // Faceting two dimensions where some combinations have no rows leaves empty
  // cells in the grid. The Y gutter draws each row's axis from the first plot
  // cell in that row, so an empty leading cell must carry the row's domain too;
  // otherwise the gutter falls back to [0, 1].
  const makeParams = (data: any[]): LineBuildParams => ({
    data,
    xColumn: 'x',
    yColumn: 'AVG(y)',
    orientation: 'horizontal',
    labels: { x: 'X', y: 'AVG(y)' },
  });

  test.each([
    ['shared Y', undefined],
    ['independent Y', { y: true }],
  ])('empty leading cell receives the row domain (%s)', (_label, independent) => {
    const empty = buildLineOptions(makeParams([]));
    const filled = buildLineOptions(makeParams(generateRows(10, 500, 50)));
    const plots = [
      { options: empty, position: { row: 0, col: 0 } },
      { options: filled, position: { row: 0, col: 1 } },
    ];

    harmonizeLineChartDomains(plots, independent);

    const filledDomain = (filled.y as any).domain;
    expect(filledDomain).toBeDefined();
    expect((empty.y as any).domain).toEqual(filledDomain);
  });

  test('empty cell keeps the caller-supplied independent domain', () => {
    const empty = buildLineOptions({ ...makeParams([]), domain: { x: [0, 42] } });
    expect((empty.x as any).domain).toEqual([0, 42]);
  });

  test('a row with only empty cells stays undefined', () => {
    const a = buildLineOptions(makeParams([]));
    const b = buildLineOptions(makeParams([]));
    harmonizeLineChartDomains([{ options: a }, { options: b }]);
    expect((a.y as any).domain).toBeUndefined();
  });
});

describe('buildLineOptions – pinned comparison metadata', () => {
  const discreteColorField = {
    id: 'series',
    columnName: 'series',
    type: 'dimension',
    flavour: 'discrete',
  } as any;

  test('builds facet-local plotted-dot comparison rows sorted by absolute value', () => {
    const opts = buildLineOptions({
      data: [
        { x: 1, 'AVG(y)': 10, series: 'Alpha' },
        { x: 1, 'AVG(y)': -30, series: 'Beta' },
        { x: 1, 'AVG(y)': 20, series: 'Gamma' },
        { x: 2, 'AVG(y)': 999, series: 'OtherX' },
      ],
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'horizontal',
      labels: { x: 'X', y: 'AVG(y)' },
      color: color(discreteColorField),
    });

    const tooltipConfig = (opts as any).__customTooltip;
    expect(tooltipConfig.getPinnedComparison).toBeDefined();

    const comparison = tooltipConfig.getPinnedComparison(tooltipConfig.data[0]);
    expect(comparison).toBeDefined();
    expect(comparison.comparisonBasis).toBe('plotted-dots');
    expect(comparison.items.map((item: any) => item.seriesLabel)).toEqual(['Beta', 'Gamma', 'Alpha']);

    const selectedItem = comparison.items.find((item: any) => item.isSelected);
    expect(selectedItem).toBeDefined();
    expect(selectedItem.seriesLabel).toBe('Alpha');

    const betaItem = comparison.items.find((item: any) => item.seriesLabel === 'Beta');
    expect(betaItem.colorHex).toBeDefined();
    expect(betaItem.percentDifference).toBeCloseTo(-400);
  });

  test('suppresses percentages when the selected plotted value is zero', () => {
    const opts = buildLineOptions({
      data: [
        { x: 1, 'AVG(y)': 0, series: 'Alpha' },
        { x: 1, 'AVG(y)': 15, series: 'Beta' },
      ],
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'horizontal',
      labels: { x: 'X', y: 'AVG(y)' },
      color: color(discreteColorField),
    });

    const tooltipConfig = (opts as any).__customTooltip;
    const comparison = tooltipConfig.getPinnedComparison(tooltipConfig.data[0]);

    expect(comparison.items).toHaveLength(2);
    expect(comparison.items.every((item: any) => item.percentDifference === undefined)).toBe(true);
  });

  test('compares the series at the same dimension value when the axes are swapped', () => {
    const opts = buildLineOptions({
      data: [
        { y: 1, 'AVG(x)': 10, series: 'Alpha' },
        { y: 1, 'AVG(x)': 15, series: 'Beta' },
        { y: 2, 'AVG(x)': 10, series: 'Gamma' },
      ],
      xColumn: 'AVG(x)',
      yColumn: 'y',
      orientation: 'vertical',
      color: color(discreteColorField),
    });

    const tooltipConfig = (opts as any).__customTooltip;
    const comparison = tooltipConfig.getPinnedComparison(tooltipConfig.data[0]);
    expect(comparison.items.map((item: any) => [item.seriesLabel, item.value])).toEqual([['Beta', 15], ['Alpha', 10]]);
    expect(comparison.xValue).toBe(1);
  });

  test('does not expose comparison metadata when there is no peer series at the selected X', () => {
    const opts = buildLineOptions({
      data: [
        { x: 1, 'AVG(y)': 10, series: 'Alpha' },
        { x: 2, 'AVG(y)': 20, series: 'Beta' },
      ],
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'horizontal',
      labels: { x: 'X', y: 'AVG(y)' },
      color: color(discreteColorField),
    });

    const tooltipConfig = (opts as any).__customTooltip;
    expect(tooltipConfig.getPinnedComparison(tooltipConfig.data[0])).toBeUndefined();
  });
});

describe('buildLineOptions – continuous color by series', () => {
  const continuousColorField = {
    id: 'score',
    columnName: 'score',
    type: 'dimension',
    flavour: 'continuous',
  } as any;

  test('renders separate line groups with gradient colors per series value', () => {
    const opts = buildLineOptions({
      data: [
        { x: 1, 'AVG(y)': 10, score: -2 },
        { x: 2, 'AVG(y)': 12, score: -2 },
        { x: 1, 'AVG(y)': 20, score: 2 },
        { x: 2, 'AVG(y)': 22, score: 2 },
      ],
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'horizontal',
      labels: { x: 'X', y: 'AVG(y)' },
      color: color(continuousColorField, 'rdbu'),
      lineColorMode: 'bySeries',
    });

    const marks = (opts.marks || []) as any[];
    const lineMark = marks.find((m) => m.type === 'line');
    expect(lineMark).toBeDefined();
    expect(lineMark.opts.z).toBe('score');
    expect(typeof lineMark.opts.stroke).toBe('function');

    const negStroke = lineMark.opts.stroke({ score: -2 });
    const posStroke = lineMark.opts.stroke({ score: 2 });
    expect(negStroke).toMatch(/^#[0-9a-f]{6}$/i);
    expect(posStroke).toMatch(/^#[0-9a-f]{6}$/i);
    expect(negStroke).not.toBe(posStroke);

    expect((opts.color as any)?.type).toBe('linear');
    const tooltipConfig = (opts as any).__customTooltip;
    expect(tooltipConfig.getPinnedComparison).toBeDefined();
  });
});

describe('buildLineOptions – area variant grouping', () => {
  const discreteColorField = {
    id: 'series',
    columnName: 'series',
    type: 'dimension',
    flavour: 'discrete',
  } as any;

  test('renders one area mark per categorical color series before the line mark', () => {
    const opts = buildLineOptions({
      data: [
        { x: 1, 'AVG(y)': 10, series: 'Alpha' },
        { x: 1, 'AVG(y)': 20, series: 'Beta' },
        { x: 2, 'AVG(y)': 15, series: 'Alpha' },
        { x: 2, 'AVG(y)': 25, series: 'Beta' },
      ],
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'horizontal',
      labels: { x: 'X', y: 'AVG(y)' },
      color: color(discreteColorField),
      variant: 'area',
    });

    const marks = (opts.marks || []) as any[];
    const areaMarks = marks.filter((mark) => mark.type === 'areaY');

    expect(areaMarks).toHaveLength(2);
    expect(marks[0].type).toBe('areaY');
    expect(marks[1].type).toBe('areaY');
    expect(marks[2].type).toBe('line');
    expect(areaMarks.map((mark) => Array.from(new Set(mark.data.map((row: any) => row.series))))).toEqual([
      ['Alpha'],
      ['Beta'],
    ]);
    expect(areaMarks.every((mark) => mark.opts.z === undefined)).toBe(true);
  });

  test('area variant includes zero in the dependent axis domain', () => {
    const opts = buildLineOptions({
      data: [
        { x: 1, 'AVG(y)': 10 },
        { x: 2, 'AVG(y)': 20 },
      ],
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'horizontal',
      labels: { x: 'X', y: 'AVG(y)' },
      variant: 'area',
    });

    const yDomain = (opts.y as any)?.domain as [number, number];
    expect(yDomain[0]).toBe(0);
    expect(yDomain[1]).toBeGreaterThan(20);
  });

  describe('includeZero ("From zero")', () => {
    const lineOptions = (values: number[], includeZero: boolean) => buildLineOptions({
      data: values.map((value, i) => ({ x: i + 1, 'AVG(y)': value })),
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'horizontal',
      labels: { x: 'X', y: 'AVG(y)' },
      includeZero,
    });
    const yDomainOf = (values: number[], includeZero: boolean) =>
      (lineOptions(values, includeZero).y as any)?.domain as [number, number];

    test('a line is fitted to its values without it', () => {
      const [lower, upper] = yDomainOf([1000, 1050], false);
      expect(lower).toBeGreaterThan(900);
      expect(upper).toBeGreaterThan(1050);
    });

    test('starts the axis exactly at zero, with headroom above', () => {
      const [lower, upper] = yDomainOf([1000, 1050], true);
      expect(lower).toBe(0);
      expect(upper).toBeGreaterThan(1050);
    });

    test('ends the axis at zero for negative values', () => {
      const [lower, upper] = yDomainOf([-1050, -1000], true);
      expect(lower).toBeLessThan(-1050);
      expect(upper).toBe(0);
    });

    test('leaves values around zero padded on both sides', () => {
      const [lower, upper] = yDomainOf([-10, 20], true);
      expect(lower).toBeLessThan(-10);
      expect(upper).toBeGreaterThan(20);
    });
  });
});

describe('buildLineOptions – series end labels', () => {
  const discreteColorField = {
    id: 'series',
    columnName: 'series',
    type: 'dimension',
    flavour: 'discrete',
  } as any;

  const rows = [
    { x: 1, 'AVG(y)': 10, series: 'Alpha' },
    { x: 2, 'AVG(y)': 15, series: 'Alpha' },
    { x: 1, 'AVG(y)': 20, series: 'Beta' },
    { x: 2, 'AVG(y)': 25, series: 'Beta' },
  ];

  const build = (overrides: Partial<LineBuildParams> = {}): any =>
    buildLineOptions({
      data: rows,
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'horizontal',
      labels: { x: 'X', y: 'AVG(y)' },
      color: color(discreteColorField),
      ...overrides,
    } as LineBuildParams);

  const textMark = (opts: any) => ((opts.marks || []) as any[]).find((m) => m.type === 'text');
  // The label mark binds the full line rows and filters them to the series ends.
  const labelRows = (mark: any): any[] => (mark.opts.filter ? mark.data.filter(mark.opts.filter) : mark.data);

  test('emits no text mark when disabled', () => {
    expect(textMark(build({ seriesLabels: 'off' }))).toBeUndefined();
    expect(textMark(build())).toBeUndefined();
  });

  test('labels the last point of each series with its category value', () => {
    const mark = textMark(build({ seriesLabels: 'end' }));

    expect(mark).toBeDefined();
    expect(labelRows(mark)).toHaveLength(2);
    // Order is unspecified — each label is positioned from its own datum.
    expect(labelRows(mark).map((d: any) => d.series).sort()).toEqual(['Alpha', 'Beta']);
    expect(labelRows(mark).every((d: any) => d.x === 2)).toBe(true);
    expect(labelRows(mark).map((d: any) => mark.opts.text(d)).sort()).toEqual(['Alpha', 'Beta']);
    expect(mark.opts.textAnchor).toBe('start');
  });

  test('tags the label mark so the renderer can de-overlap it', () => {
    const mark = textMark(build({ seriesLabels: 'end' }));

    expect(mark.opts.className).toContain('series-end-label');
    // Horizontal charts stack their end labels vertically.
    expect(mark.opts.className).toContain('series-end-label-dodge-y');
  });

  test('binds label indices to the line rows so highlight stamping resolves them', () => {
    const opts = build({ seriesLabels: 'end' });
    const mark = textMark(opts);

    expect(mark.data).toBe(opts.__seriesHighlightData);
  });

  test('orders labels by last value, highest first, so the renderer drops the smallest', () => {
    const mark = textMark(build({ seriesLabels: 'end' }));

    const ordered = [...labelRows(mark)].sort(mark.opts.sort);
    expect(ordered.map((d: any) => d.series)).toEqual(['Beta', 'Alpha']);
  });

  test('labels every series even when their ends nearly coincide', () => {
    // Beta and Gamma end within a hair of each other. Whether both labels can
    // be shown depends on the rendered text size and plot height, which only
    // `deOverlapSeriesLabels` knows, so the generator must not pre-empt it.
    const mark = textMark(build({
      seriesLabels: 'end',
      data: [
        { x: 1, 'AVG(y)': 0, series: 'Alpha' },
        { x: 2, 'AVG(y)': 10, series: 'Alpha' },
        { x: 1, 'AVG(y)': 50, series: 'Beta' },
        { x: 2, 'AVG(y)': 100, series: 'Beta' },
        { x: 1, 'AVG(y)': 50, series: 'Gamma' },
        { x: 2, 'AVG(y)': 100.2, series: 'Gamma' },
      ],
    }));

    expect(labelRows(mark).map((d: any) => d.series).sort()).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  test('sizes the gutter from the longest label', () => {
    const shortLabels = build({ seriesLabels: 'end' });
    const longLabels = build({
      seriesLabels: 'end',
      data: rows.map((r) => ({ ...r, series: `${r.series} a very long series name indeed` })),
    });

    const shortGutter = (shortLabels.x as any).domain[1] - 2;
    const longGutter = (longLabels.x as any).domain[1] - 2;
    expect(longGutter).toBeGreaterThan(shortGutter);
  });

  test('reserves gutter space on the independent axis in end mode', () => {
    const padded = build({ seriesLabels: 'end' });
    const unpadded = build({ seriesLabels: 'off' });

    expect((padded.x as any).domain[1]).toBeGreaterThan(2);
    expect((unpadded.x as any).domain).toBeUndefined();

    const infos = padded.__lineChartDomainInfo;
    expect(infos.some((i: any) => i.axis === 'x' && i.column === 'x')).toBe(true);
  });

  test('does not emit labels without a series-splitting color field', () => {
    expect(textMark(build({ seriesLabels: 'end', color: color(null) }))).toBeUndefined();
  });

  test('falls back to inside placement when the axis cannot be padded', () => {
    const opts = build({
      seriesLabels: 'end',
      data: [
        { x: 'a', 'AVG(y)': 10, series: 'Alpha' },
        { x: 'b', 'AVG(y)': 15, series: 'Alpha' },
        { x: 'a', 'AVG(y)': 20, series: 'Beta' },
        { x: 'b', 'AVG(y)': 25, series: 'Beta' },
      ],
    });

    const mark = textMark(opts);
    expect(mark).toBeDefined();
    expect(mark.opts.textAnchor).toBe('end');
    expect((opts.x as any).domain).toBeUndefined();
  });

  test('label fill uses the shared color domain, not the categories present in this cell', () => {
    // Facet cell that only contains Beta/Gamma. Without the shared scale those
    // would be remapped to the first two palette colors (Alpha's and Beta's).
    const shared = {
      kind: 'categorical' as const,
      domain: ['Alpha', 'Beta', 'Gamma'],
      range: ['#4e79a7', '#f28e2c', '#e15759'],
    };
    const cellRows = [
      { x: 1, 'AVG(y)': 20, series: 'Beta' },
      { x: 2, 'AVG(y)': 25, series: 'Beta' },
      { x: 1, 'AVG(y)': 30, series: 'Gamma' },
      { x: 2, 'AVG(y)': 35, series: 'Gamma' },
    ];

    const local = textMark(build({ seriesLabels: 'end', data: cellRows }));
    const sharedMark = textMark(build({
      seriesLabels: 'end',
      data: cellRows,
      colorScaleInfo: shared,
    }));

    const beta = cellRows[1];
    const gamma = cellRows[3];
    expect(local.opts.fill(beta)).toBe('#4e79a7');
    expect(local.opts.fill(gamma)).toBe('#f28e2c');
    expect(sharedMark.opts.fill(beta)).toBe('#f28e2c');
    expect(sharedMark.opts.fill(gamma)).toBe('#e15759');
  });
});

describe('buildLineOptions – time axis follows the independent axis', () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({
    utc: new Date(Date.UTC(2026, 0, 16, 12, 27, i * 30)),
    'SUM(v)': 10 + i,
  }));

  test('horizontal: x is the time axis, y stays numeric', () => {
    const opts: any = buildLineOptions({
      data: rows, xColumn: 'utc', yColumn: 'SUM(v)', orientation: 'horizontal', labels: { x: 'utc', y: 'SUM(v)' },
    });
    expect(opts.x.type).toBe('utc');
    expect(opts.x.tickFormat).toBeDefined();
    expect(opts.y.type).toBeUndefined();
    expect(opts.y.tickFormat).toBeUndefined();
  });

  test('vertical (swapped axes): y is the time axis, x stays numeric', () => {
    const opts: any = buildLineOptions({
      data: rows, xColumn: 'SUM(v)', yColumn: 'utc', orientation: 'vertical', labels: { x: 'SUM(v)', y: 'utc' },
    });
    expect(opts.y.type).toBe('utc');
    expect(opts.y.tickFormat).toBeDefined();
    expect(opts.x.type).toBeUndefined();
    expect(opts.x.tickFormat).toBeUndefined();
  });
});

describe('buildLineOptions – line style', () => {
  const discreteField = (columnName: string) => ({
    id: columnName,
    columnName,
    type: 'dimension',
    flavour: 'discrete',
  } as any);
  const styleField = discreteField('channel');
  const colorField = discreteField('region');

  // Two regions × two channels: four lines.
  const rows = [
    { x: 1, 'AVG(y)': 10, region: 'East', channel: 'Online' },
    { x: 2, 'AVG(y)': 12, region: 'East', channel: 'Online' },
    { x: 1, 'AVG(y)': 20, region: 'East', channel: 'Store' },
    { x: 2, 'AVG(y)': 22, region: 'East', channel: 'Store' },
    { x: 1, 'AVG(y)': 30, region: 'West', channel: 'Online' },
    { x: 2, 'AVG(y)': 32, region: 'West', channel: 'Online' },
    { x: 1, 'AVG(y)': 40, region: 'West', channel: 'Store' },
    { x: 2, 'AVG(y)': 42, region: 'West', channel: 'Store' },
  ];

  const build = (overrides: Partial<LineBuildParams> = {}): any =>
    buildLineOptions({
      data: rows,
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'horizontal',
      labels: { x: 'X', y: 'AVG(y)' },
      ...overrides,
    } as LineBuildParams);

  const lineMarks = (opts: any): any[] => (opts.marks as any[]).filter((m) => m.type === 'line');
  const markRows = (mark: any): any[] => (mark.opts.filter ? mark.data.filter(mark.opts.filter) : mark.data);

  test('without a line style the single line mark carries no dash pattern', () => {
    const marks = lineMarks(build());

    expect(marks).toHaveLength(1);
    expect(marks[0].opts.strokeDasharray).toBeUndefined();
    expect(marks[0].opts.filter).toBeUndefined();
  });

  test('applies the fixed style to the single line mark', () => {
    const marks = lineMarks(build({ lineStyle: buildLineStyleEncoding(undefined, 'dashed', rows) }));

    expect(marks).toHaveLength(1);
    expect(marks[0].opts.strokeDasharray).toBe(getLineStyleDashArray('dashed'));
  });

  test('emits one line mark per style, each over the shared rows', () => {
    const opts = build({ lineStyle: buildLineStyleEncoding(styleField, 'solid', rows) });
    const marks = lineMarks(opts);

    // Ties in frequency sort alphabetically: Online → solid, Store → dashed.
    expect(marks.map((m) => m.opts.strokeDasharray)).toEqual([undefined, getLineStyleDashArray('dashed')]);
    expect(markRows(marks[0]).every((d: any) => d.channel === 'Online')).toBe(true);
    expect(markRows(marks[1]).every((d: any) => d.channel === 'Store')).toBe(true);
    // Every mark binds the highlight rows so path indices resolve against them.
    marks.forEach((m) => expect(m.data).toBe(opts.__seriesHighlightData));
  });

  test('groups lines by color and line style together', () => {
    const opts = build({
      color: color(colorField),
      lineStyle: buildLineStyleEncoding(styleField, 'solid', rows),
    });
    const [mark] = lineMarks(opts);
    const seriesKeys = new Set(rows.map((d) => mark.opts.z(d)));

    expect(seriesKeys.size).toBe(4);
  });

  test('labels each line end with its color and line style values', () => {
    const opts = build({
      color: color(colorField),
      lineStyle: buildLineStyleEncoding(styleField, 'solid', rows),
      seriesLabels: 'end',
    });
    const mark = (opts.marks as any[]).find((m) => m.type === 'text');

    expect(markRows(mark).map((d: any) => mark.opts.text(d)).sort())
      .toEqual(['East · Online', 'East · Store', 'West · Online', 'West · Store']);
  });

  test('lists every line in the pinned comparison and shows the field in the tooltip', () => {
    const opts = build({ lineStyle: buildLineStyleEncoding(styleField, 'solid', rows) });
    const tooltip = opts.__customTooltip;
    const comparison = tooltip.getPinnedComparison(tooltip.data.find((d: any) => d.x === 1));

    expect(comparison.items.map((item: any) => item.seriesLabel).sort()).toEqual(['Online', 'Online', 'Store', 'Store']);
    expect(tooltip.getFields(rows[0]).map((f: any) => f.value)).toContain('Online');
  });
});

describe('buildLineOptions – pan/zoom viewport', () => {
  const linear = (n: number, series?: string) =>
    Array.from({ length: n }, (_, i) => ({ x: i, 'AVG(y)': i, ...(series ? { series } : {}) }));
  const lineData = (opts: any) => ((opts.marks || []) as any[]).find((m) => m.type === 'line').data as any[];
  const build = (data: any[], overrides: Partial<LineBuildParams> = {}): any =>
    buildLineOptions({
      data,
      xColumn: 'x',
      yColumn: 'AVG(y)',
      orientation: 'horizontal',
      labels: { x: 'X', y: 'AVG(y)' },
      ...overrides,
    } as LineBuildParams);

  test('declares the independent axis with the full-data extent', () => {
    const opts = build(linear(5000), { chartViewport: { x: { min: 1000, max: 1100 } } });
    expect(opts.__viewport.x).toEqual({ column: 'x', extent: [0, 4999], temporal: false });
    expect(opts.__viewport.y).toBeUndefined();
  });

  test('keeps the cull window unbinned plus one neighbour on each side', () => {
    const opts = build(linear(5000), { chartViewport: { x: { min: 1000, max: 1100 } } });
    const xs = lineData(opts).map((r) => r.x);
    // Without a viewport 5000 rows bin down to ~1000; the window [900, 1200] has 301.
    expect(xs[0]).toBe(899);
    expect(xs[xs.length - 1]).toBe(1201);
    expect(xs).toHaveLength(301 + 2);
  });

  test('fits the dependent axis to the visible rows', () => {
    const opts = build(linear(5000), { chartViewport: { x: { min: 1000, max: 1100 } } });
    const [lo, hi] = opts.y.domain as [number, number];
    expect(lo).toBeGreaterThan(990);
    expect(hi).toBeLessThan(1110);
  });

  test('keeps neighbours per series', () => {
    const data = [
      ...linear(100, 'A'),
      { x: -50, 'AVG(y)': 0, series: 'B' },
      { x: 500, 'AVG(y)': 0, series: 'B' },
    ];
    const seriesField = { id: 'series', columnName: 'series', type: 'dimension', flavour: 'discrete' } as any;
    const opts = build(data, { color: color(seriesField), chartViewport: { x: { min: 40, max: 50 } } });
    const bRows = lineData(opts).filter((r) => r.series === 'B').map((r) => r.x);
    expect(bRows.sort((a, b) => a - b)).toEqual([-50, 500]);
  });

  test('draws end labels inside while zoomed', () => {
    const seriesField = { id: 'series', columnName: 'series', type: 'dimension', flavour: 'discrete' } as any;
    const data = [...linear(10, 'A'), ...linear(10, 'B')];
    const zoomed = build(data, { color: color(seriesField), seriesLabels: 'end', chartViewport: { x: { min: 2, max: 5 } } });
    const text = (zoomed.marks as any[]).find((m) => m.type === 'text');
    expect(text.opts.textAnchor).not.toBe('start');
  });
});
