// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { generatePlot } from '../../observablePlotGenerator';
import { ChartGenerationContext } from '../../types';
import { Field } from '../../../types';
import { getPlotGridCells, GridResultModel } from '../../gridModel';
import { createValueToDrawTest, rowsWithValueToDraw } from '../facetUtils';
import { validateFacetCounts } from '../facetValidation';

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
  };
});

const region: Field = { id: 'region', columnName: 'region', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const city: Field = { id: 'city', columnName: 'city', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const sales: Field = {
  id: 'sales', columnName: 'sales', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'min',
};
const cost: Field = {
  id: 'cost', columnName: 'cost', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'min',
};
const ts: Field = { id: 'ts', columnName: 'ts', type: 'dimension', flavour: 'continuous', dataType: 'integer' };

// South has rows but no value: MIN over NULLs is NULL. The last row is the
// group whose fields are all NULL.
const rows = [
  { region: 'East', city: 'Berlin', 'MIN(sales)': 5, ts: 1 },
  { region: 'East', city: 'Hamburg', 'MIN(sales)': 50, ts: 2 },
  { region: 'East', city: 'Kiel', 'MIN(sales)': null, ts: 3 },
  { region: 'West', city: 'Bonn', 'MIN(sales)': 10, ts: 4 },
  { region: 'South', city: 'Ulm', 'MIN(sales)': null, ts: 5 },
  { region: null, city: null, 'MIN(sales)': null, ts: null },
];

function buildContext(overrides: Partial<ChartGenerationContext>): ChartGenerationContext {
  return {
    xFields: [],
    yFields: [],
    color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
    queryResult: { columns: [], rows, row_count: rows.length },
    ...overrides,
  };
}

const cells = (grid: GridResultModel) => getPlotGridCells(grid);
const bandDomains = (grid: GridResultModel, axis: 'x' | 'y') =>
  cells(grid).map((cell) => (cell.content.options as any)[axis].domain);
/** The facet values that get a header, outermost level first. */
const headerValues = (grid: GridResultModel, direction: 'rows' | 'cols') =>
  grid.headers?.[direction]?.orderedValueTuples ?? [];

describe('a facet or bar category needs a value to draw', () => {
  it('lists no facet column for a group without values', () => {
    const grid = generatePlot(buildContext({ xFields: [region, city], yFields: [sales] }));

    // East and West; South and the NULL group have nothing to draw.
    expect(grid.layout.columns).toBe(2);
    expect(headerValues(grid, 'cols')).toEqual([['East'], ['West']]);
  });

  it('lists no bar category without a value, inside a facet and without facets', () => {
    const faceted = generatePlot(buildContext({ xFields: [region, city], yFields: [sales] }));
    expect(bandDomains(faceted, 'x')).toEqual([['Berlin', 'Hamburg'], ['Bonn']]);

    const plain = generatePlot(buildContext({ xFields: [city], yFields: [sales] }));
    expect(bandDomains(plain, 'x')).toEqual([['Berlin', 'Bonn', 'Hamburg']]);
  });

  it('lists no facet row for a group without values when the other axis holds the bars', () => {
    const grid = generatePlot(buildContext({ xFields: [city], yFields: [region, sales] }));

    expect(grid.layout.rows).toBe(2);
    expect(headerValues(grid, 'rows')).toEqual([['East'], ['West']]);
  });

  it('lists no facet row without values in a line chart, where both coordinates count', () => {
    const grid = generatePlot(buildContext({ xFields: [ts], yFields: [region, sales], globalChartType: 'line' }));

    expect(headerValues(grid, 'rows')).toEqual([['East'], ['West']]);
  });

  it('lays the grid out from all rows when nothing has a value', () => {
    const noValues = rows.map((row) => ({ ...row, 'MIN(sales)': null }));
    const grid = generatePlot(buildContext({
      xFields: [region, city],
      yFields: [sales],
      queryResult: { columns: [], rows: noValues, row_count: noValues.length },
    }));

    expect(grid.layout.columns).toBe(4);
  });

  it('counts the same facets for the facet limit', () => {
    const context = buildContext({ xFields: [region, city], yFields: [sales] });

    const validation = validateFacetCounts(context, { rowFacetFields: [], colFacetFields: [region, city] });

    expect(validation.colFacetCount).toBe(2);
  });
});

describe('createValueToDrawTest', () => {
  const points = [
    { 'MIN(sales)': 1, 'MIN(cost)': 2 },
    { 'MIN(sales)': 1, 'MIN(cost)': null },
    { 'MIN(sales)': null, 'MIN(cost)': 2 },
  ];

  it('asks a point for both of its coordinates', () => {
    expect(rowsWithValueToDraw(points, [sales], [cost])).toEqual([points[0]]);
  });

  it('asks for one of several measures on an axis', () => {
    expect(rowsWithValueToDraw(points, [region], [sales, cost])).toBe(points);
  });

  it('counts zero as a value', () => {
    const hasValue = createValueToDrawTest([{ 'MIN(sales)': 0 }, { 'MIN(sales)': null }], [region], [sales]);
    expect(hasValue({ 'MIN(sales)': 0 })).toBe(true);
    expect(hasValue({ 'MIN(sales)': null })).toBe(false);
  });

  it('passes every row when the result has no column of a continuous axis field', () => {
    const summary = [{ region: 'East', sales__median: null }, { region: 'West', sales__median: 3 }];
    expect(rowsWithValueToDraw(summary, [region], [sales])).toBe(summary);
    expect(rowsWithValueToDraw(summary, [region], [city])).toBe(summary);
  });
});
