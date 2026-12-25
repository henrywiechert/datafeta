// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { generatePlot } from '../../observablePlotGenerator';
import { ChartGenerationContext } from '../../types';
import { Field } from '../../../types';
import { createBarCellGenerator } from '../barFacetGenerator';

jest.mock('@observablehq/plot', () => {
  const mark = (type: string) => (data: any, opts: any) => ({ type, data, opts });
  const passthrough = (_opts: any, config: any) => config;
  return {
    areaY: mark('areaY'),
    barX: mark('barX'),
    barY: mark('barY'),
    dot: mark('dot'),
    line: mark('line'),
    lineX: mark('lineX'),
    lineY: mark('lineY'),
    rectX: mark('rectX'),
    rectY: mark('rectY'),
    ruleX: mark('ruleX'),
    ruleY: mark('ruleY'),
    text: mark('text'),
    textX: mark('textX'),
    textY: mark('textY'),
    tickX: mark('tickX'),
    tickY: mark('tickY'),
    stackX: (opts: any) => opts,
    stackY: (opts: any) => opts,
    windowX: passthrough,
    windowY: passthrough,
    linearRegressionX: mark('linearRegressionX'),
    linearRegressionY: mark('linearRegressionY'),
  };
});

type DomainString = string;

const timeField: Field = {
  id: 'ts',
  columnName: 'ts',
  type: 'dimension',
  flavour: 'continuous',
  dataType: 'integer',
};

const facetField: Field = {
  id: 'group',
  columnName: 'group',
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
};

const measureField: Field = {
  id: 'value',
  columnName: 'value',
  type: 'measure',
  flavour: 'continuous',
  dataType: 'float',
  aggregation: 'sum',
};

const rows = [
  { ts: 1, group: 'A', 'SUM(value)': 10 },
  { ts: 2, group: 'A', 'SUM(value)': 12 },
  { ts: 101, group: 'B', 'SUM(value)': 5 },
  { ts: 102, group: 'B', 'SUM(value)': 8 },
];

function buildContext(independentX: boolean): ChartGenerationContext {
  return {
    xFields: [facetField, timeField],
    yFields: [measureField],
    color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    manualSize: 10,
    queryResult: {
      columns: [],
      rows,
      row_count: rows.length,
    },
    independentDomains: independentX ? { x: true } : { x: false },
  };
}

function collectXDomains(result: ReturnType<typeof generatePlot>): Set<DomainString> {
  return new Set(
    (result.cells || [])
      .map((cell) => {
        if (cell.content.kind !== 'plot') return null;
        const domain = (cell.content.options as any)?.x?.domain;
        return domain ? JSON.stringify(domain) : null;
      })
      .filter((d): d is DomainString => Boolean(d))
  );
}

describe('independent X domains per facet', () => {
  it('shares X domains by default and splits them when enabled', () => {
    const sharedResult = generatePlot(buildContext(false));
    expect(sharedResult.cells.length).toBeGreaterThan(1);
    const sharedXDomains = collectXDomains(sharedResult);
    expect(sharedXDomains.size).toBe(1);

    const independentResult = generatePlot(buildContext(true));
    expect(independentResult.cells.length).toBeGreaterThan(1);
    const independentXDomains = collectXDomains(independentResult);
    expect(independentXDomains.size).toBeGreaterThan(1);
  });

  it('keeps faceted bar category tooltip fields filterable', () => {
    const categoryField: Field = {
      id: 'category',
      columnName: 'category',
      type: 'dimension',
      flavour: 'discrete',
      dataType: 'string',
    };

    const barRows = [
      { category: 'A', 'SUM(value)': 10 },
      { category: 'B', 'SUM(value)': 12 },
    ];

    const generator = createBarCellGenerator(
      [categoryField],
      [measureField],
      'barY',
      'x',
      categoryField,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    );

    const result = generator(
      barRows,
      {
        ...buildContext(false),
        xFields: [categoryField],
        yFields: [measureField],
        queryResult: { columns: [], rows: barRows, row_count: barRows.length },
      },
      {
        measure: { 'SUM(value)': [0, 12.6] },
        numeric: {},
        categorical: { category: ['A', 'B'] },
        colorScale: null,
      },
      { row: 0, col: 0 },
      {
        rowFacetFields: [facetField],
        colFacetFields: [],
        rowValues: ['A'],
        colValues: [],
      },
    );

    const tooltipConfig = (result.plots[0].options as any).__customTooltip;
    const fields = tooltipConfig.getFields(tooltipConfig.data[0]);
    const categoryTooltipField = fields.find((field: any) => field.label === 'category');

    expect(categoryTooltipField).toBeDefined();
    expect(categoryTooltipField.sourceField).toBe(categoryField);
    expect(categoryTooltipField.rawValue).toBe('A');
  });
});

describe('domains of faceted density charts', () => {
  const valueField: Field = { id: 'v', columnName: 'v', type: 'dimension', flavour: 'continuous', dataType: 'integer' };
  const siteField: Field = { ...facetField, id: 'site', columnName: 'site' };
  const repeat = (count: number, row: any) => Array.from({ length: count }, () => row);

  /** Cells keyed by facet position, e.g. "0-1" for the first row and second column. */
  function densityCells(xFields: Field[], yFields: Field[], data: any[], independentDomains = {}): Record<string, any> {
    const { cells } = generatePlot({
      ...buildContext(false),
      independentDomains,
      globalChartType: 'density',
      xFields,
      yFields,
      queryResult: { columns: [], rows: data, row_count: data.length },
    });
    return Object.fromEntries(cells.map((cell) => [`${cell.position.row}-${cell.position.col}`, (cell.content as any).options]));
  }
  const curveOf = (options: any): Array<{ x: number; y: number }> => options.marks.find((mark: any) => mark.type === 'line').data;
  const peakOf = (options: any) => curveOf(options).reduce((best, point) => (point.y > best.y ? point : best)).x;

  const outliers = [
    ...repeat(30, { v: 10, group: 'A' }), { v: 1000, group: 'A' },
    ...repeat(30, { v: 10, group: 'B' }), { v: -500, group: 'B' },
    ...repeat(30, { v: 10, group: 'C' }), { v: 99, group: 'C' },
    ...repeat(30, { v: 10, group: 'D' }),
  ];

  it('shares one domain that covers all cells, and draws each curve over all of it', () => {
    const cells = Object.values(densityCells([valueField], [facetField], outliers));
    expect(cells).toHaveLength(4);
    cells.forEach((options) => {
      expect(options.x.domain).toEqual([-575, 1075]);
      const curve = curveOf(options);
      expect(curve[0].x).toBe(-575);
      expect(curve[curve.length - 1].x).toBe(1075);
      expect(Math.abs(peakOf(options) - 10)).toBeLessThan(15);
    });
  });

  it('gives each facet column its own domain when X is independent', () => {
    const data = ['s1', 's2'].flatMap((site, i) => ['A', 'B'].flatMap((group, j) => [
      { site, group, v: 1000 * i + 100 * j }, { site, group, v: 1000 * i + 100 * j + 100 },
    ]));
    const cells = densityCells([siteField, valueField], [facetField], data, { x: true });
    ['0-0', '1-0'].forEach((key) => expect(cells[key].x.domain).toEqual([-10, 210]));
    ['0-1', '1-1'].forEach((key) => expect(cells[key].x.domain).toEqual([990, 1210]));

    const shared = densityCells([siteField, valueField], [facetField], data);
    Object.values(shared).forEach((options) => expect(options.x.domain).toEqual([-60, 1260]));
  });

  it('keeps the domain and label in an empty cell, as the axis is drawn from the first cell', () => {
    const data = [
      { site: 's2', group: 'A', v: 0 }, { site: 's2', group: 'A', v: 100 },
      { site: 's1', group: 'B', v: 0 }, { site: 's1', group: 'B', v: 100 },
    ];
    const empty = densityCells([siteField, valueField], [facetField], data)['0-0'];
    expect(empty.marks.map((mark: any) => mark.type)).toEqual(['text']);
    expect(empty.x).toMatchObject({ label: 'v', domain: [-5, 105] });
    expect(empty.y).toMatchObject({ label: 'Density', domain: densityCells([siteField, valueField], [facetField], data)['0-1'].y.domain });

    const equalValues = data.map((row) => ({ ...row, v: 10 }));
    const cells = densityCells([siteField, valueField], [facetField], equalValues);
    Object.values(cells).forEach((options) => expect(options.x.domain).toEqual([9, 11]));
    expect(Math.abs(peakOf(cells['0-1']) - 10)).toBeLessThan(0.02);
  });

  describe('density axis', () => {
    const heightOf = (options: any) => Math.max(...curveOf(options).map((point) => point.y));
    const topOf = (options: any) => options.y.domain[1];

    it('is shared by all cells and fits the highest peak', () => {
      const cells = Object.values(densityCells([valueField], [facetField], outliers));
      const heights = cells.map(heightOf);
      expect(new Set(heights).size).toBe(4);
      cells.forEach((options) => {
        expect(options.y.domain[0]).toBe(0);
        expect(topOf(options)).toBeCloseTo(1.05 * Math.max(...heights), 8);
      });
    });

    it('fits each facet row when Y is independent', () => {
      const data = ['s1', 's2'].flatMap((site, i) => outliers.map((row) => ({ ...row, site, v: row.v * (i + 1) })));
      const cells = densityCells([siteField, valueField], [facetField], data, { y: true });
      const tops = [0, 1, 2, 3].map((row) => {
        const [left, right] = [cells[`${row}-0`], cells[`${row}-1`]];
        expect(topOf(left)).toBe(topOf(right));
        expect(topOf(left)).toBeCloseTo(1.05 * Math.max(heightOf(left), heightOf(right)), 8);
        return topOf(left);
      });
      expect(new Set(tops).size).toBeGreaterThan(1);
    });

    it('is not shared between different fields, as their densities have different units', () => {
      const other: Field = { ...valueField, id: 'w', columnName: 'w' };
      const data = outliers.map((row) => ({ ...row, w: row.v / 1000 }));
      const cells = densityCells([valueField, other], [facetField], data);
      expect(topOf(cells['0-0'])).toBe(topOf(cells['1-0']));
      expect(topOf(cells['0-1'])).toBe(topOf(cells['1-1']));
      expect(topOf(cells['0-1']) / topOf(cells['0-0'])).toBeCloseTo(1000);
    });
  });
});
