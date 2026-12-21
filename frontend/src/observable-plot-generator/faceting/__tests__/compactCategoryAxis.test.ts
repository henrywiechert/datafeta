// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { generatePlot } from '../../observablePlotGenerator';
import { ChartGenerationContext } from '../../types';
import { Field } from '../../../types';
import { BAR_STEP_PX } from '../../../config/chartLayoutConfig';
import { getPlotGridCells, GridResultModel } from '../../gridModel';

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
const segment: Field = { id: 'segment', columnName: 'segment', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const sales: Field = {
  id: 'sales', columnName: 'sales', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum',
};
const ts: Field = { id: 'ts', columnName: 'ts', type: 'dimension', flavour: 'continuous', dataType: 'integer' };

// East has two cities, West three; no city occurs in both regions.
const rows = [
  { region: 'East', city: 'Berlin', segment: 'Consumer', 'SUM(sales)': 5, ts: 1 },
  { region: 'East', city: 'Hamburg', segment: 'Business', 'SUM(sales)': 50, ts: 2 },
  { region: 'West', city: 'Bonn', segment: 'Consumer', 'SUM(sales)': 10, ts: 3 },
  { region: 'West', city: 'Essen', segment: 'Business', 'SUM(sales)': 30, ts: 4 },
  { region: 'West', city: 'Köln', segment: 'Consumer', 'SUM(sales)': 20, ts: 5 },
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

function bandDomainsBy(grid: GridResultModel, axis: 'x' | 'y'): Map<number, string[]> {
  const domains = new Map<number, string[]>();
  for (const cell of getPlotGridCells(grid)) {
    const track = axis === 'x' ? cell.position.col : cell.position.row;
    const options = cell.content.options as any;
    expect(options[axis].type).toBe('band');
    const domain = options[axis].domain as string[];
    const seen = domains.get(track);
    if (seen) {
      expect(domain).toEqual(seen);
    } else {
      domains.set(track, domain);
    }
  }
  return domains;
}

describe('faceted bar-layout charts drop categories a facet does not contain', () => {
  it('narrows vertical bar categories per facet column and sizes the column to them', () => {
    const grid = generatePlot(buildContext({ xFields: [region, city], yFields: [sales] }));

    expect(Array.from(bandDomainsBy(grid, 'x').values())).toEqual([
      ['Berlin', 'Hamburg'],
      ['Bonn', 'Essen', 'Köln'],
    ]);
    expect(grid.layout.columnSizes).toEqual([2 * BAR_STEP_PX, 3 * BAR_STEP_PX]);
  });

  it('narrows horizontal bar categories per facet row and sizes the row to them', () => {
    const grid = generatePlot(buildContext({ xFields: [sales], yFields: [region, city] }));

    expect(Array.from(bandDomainsBy(grid, 'y').values())).toEqual([
      ['Berlin', 'Hamburg'],
      ['Bonn', 'Essen', 'Köln'],
    ]);
    expect(grid.layout.rowSizes).toEqual([2 * BAR_STEP_PX, 3 * BAR_STEP_PX]);
  });

  it('keeps the global measure sort order within each facet', () => {
    const sortedSales = { ...sales, barSortOrder: 'desc' } as Field;
    const grid = generatePlot(buildContext({ xFields: [region, city], yFields: [sortedSales] }));

    expect(Array.from(bandDomainsBy(grid, 'x').values())).toEqual([
      ['Hamburg', 'Berlin'],
      ['Essen', 'Köln', 'Bonn'],
    ]);
  });

  it('shares the column domain across facet rows, leaving empty slots where a row lacks a category', () => {
    const grid = generatePlot(buildContext({ xFields: [region, city], yFields: [segment, sales] }));

    // Every cell in a facet column carries that column's categories (checked in bandDomainsBy).
    expect(Array.from(bandDomainsBy(grid, 'x').values())).toEqual([
      ['Berlin', 'Hamburg'],
      ['Bonn', 'Essen', 'Köln'],
    ]);
    expect(grid.layout.rows).toBe(2);
  });

  it('narrows tick strip categories per facet column', () => {
    const grid = generatePlot(buildContext({ xFields: [region, city], yFields: [ts] }));

    expect(Array.from(bandDomainsBy(grid, 'x').values())).toEqual([
      ['Berlin', 'Hamburg'],
      ['Bonn', 'Essen', 'Köln'],
    ]);
    expect(grid.layout.columnSizes).toEqual([2 * BAR_STEP_PX, 3 * BAR_STEP_PX]);
  });

  it('keeps all categories when only the other axis is faceted', () => {
    const grid = generatePlot(buildContext({ xFields: [city], yFields: [region, sales] }));

    expect(Array.from(bandDomainsBy(grid, 'x').values())).toEqual([
      ['Berlin', 'Bonn', 'Essen', 'Hamburg', 'Köln'],
    ]);
  });
});
