// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { buildUnpivotedQuery, transformMeasuresToRows } from './syntheticQueryBuilder';
import { apiService } from '../apiService';
import { Field, QueryResult } from '../types';

jest.mock('../apiService', () => ({ apiService: { executeQueryArrow: jest.fn() } }));

const field = (overrides: Partial<Field>): Field => ({
  id: 'id',
  columnName: 'col',
  type: 'measure',
  flavour: 'continuous',
  dataType: 'float',
  ...overrides,
});

describe('transformMeasuresToRows', () => {
  const region = field({ id: 'd1', columnName: 'region', type: 'dimension', flavour: 'discrete', dataType: 'string' });
  const measureValues = field({
    id: 'mv',
    columnName: 'MeasureValues',
    aggregation: 'sum',
    isSynthetic: true,
    syntheticType: 'MeasureValues',
  });

  it('unpivots per-member aggregations with qualified labels for duplicate columns', () => {
    const sumSales = field({ id: 'a', columnName: 'sales', aggregation: 'sum' });
    const avgSales = field({ id: 'b', columnName: 'sales', aggregation: 'avg' });

    const wide: QueryResult = {
      columns: [
        { name: 'region', type: 'string' },
        { name: 'SUM(sales)', type: 'float' },
        { name: 'AVG(sales)', type: 'float' },
      ],
      rows: [{ region: 'EU', 'SUM(sales)': 100, 'AVG(sales)': 25 }],
      row_count: 1,
    };

    const result = transformMeasuresToRows(wide, [sumSales, avgSales], [region, measureValues], new Set());

    expect(result.rows).toEqual([
      { region: 'EU', MeasureNames: 'SUM(sales)', 'SUM(MeasureValues)': 100 },
      { region: 'EU', MeasureNames: 'AVG(sales)', 'SUM(MeasureValues)': 25 },
    ]);
    expect(result.columns.map((c) => c.name)).toEqual(['region', 'MeasureNames', 'SUM(MeasureValues)']);
  });

  it('uses plain column names when columns are unique in the group', () => {
    const sales = field({ id: 'a', columnName: 'sales', aggregation: 'sum' });
    const profit = field({ id: 'b', columnName: 'profit', aggregation: 'avg' });

    const wide: QueryResult = {
      columns: [
        { name: 'region', type: 'string' },
        { name: 'SUM(sales)', type: 'float' },
        { name: 'AVG(profit)', type: 'float' },
      ],
      rows: [{ region: 'EU', 'SUM(sales)': 100, 'AVG(profit)': 25 }],
      row_count: 1,
    };

    const result = transformMeasuresToRows(wide, [sales, profit], [region, measureValues], new Set());

    expect(result.rows.map((r) => r.MeasureNames)).toEqual(['sales', 'profit']);
  });

  it('keeps tooltip-only dimensions that are not on any shelf', () => {
    const sales = field({ id: 'a', columnName: 'sales', aggregation: 'sum' });
    const profit = field({ id: 'b', columnName: 'profit', aggregation: 'sum' });

    const wide: QueryResult = {
      columns: [
        { name: 'region', type: 'string' },
        { name: 'store', type: 'string' },
        { name: 'SUM(sales)', type: 'float' },
        { name: 'SUM(profit)', type: 'float' },
      ],
      rows: [{ region: 'EU', store: 'S1', 'SUM(sales)': 100, 'SUM(profit)': 25 }],
      row_count: 1,
    };

    // `store` came from tooltipFields, so it is not among the shelf fields
    const result = transformMeasuresToRows(wide, [sales, profit], [region, measureValues], new Set());

    expect(result.rows).toEqual([
      { region: 'EU', store: 'S1', MeasureNames: 'sales', 'SUM(MeasureValues)': 100 },
      { region: 'EU', store: 'S1', MeasureNames: 'profit', 'SUM(MeasureValues)': 25 },
    ]);
    expect(result.columns.map((c) => c.name)).toEqual(['region', 'store', 'MeasureNames', 'SUM(MeasureValues)']);
  });
});

describe('label fields of a Measure Values query', () => {
  const dimension = (columnName: string, extra: Partial<Field> = {}) =>
    field({ id: columnName, columnName, type: 'dimension', flavour: 'discrete', dataType: 'string', ...extra });
  const country = dimension('country');
  const iso = dimension('iso');
  const names = dimension('MeasureNames', { isSynthetic: true, syntheticType: 'MeasureNames' });
  const measureValues = field({
    id: 'mv', columnName: 'MeasureValues', aggregation: 'sum', isSynthetic: true, syntheticType: 'MeasureValues',
  });
  const sales = field({ id: 'a', columnName: 'sales', aggregation: 'sum' });
  const profit = field({ id: 'b', columnName: 'profit', aggregation: 'sum' });
  const execute = apiService.executeQueryArrow as jest.Mock;

  const run = async (labelFields: Field[], row: Record<string, any>) => {
    execute.mockReset().mockResolvedValue({
      columns: Object.keys(row).map((name) => ({ name, type: 'string' })), rows: [row], row_count: 1,
    });
    const result = await buildUnpivotedQuery({
      xFields: [country],
      yFields: [measureValues],
      colorField: names,
      selectedTable: 't',
      filterConfigurations: {},
      appliedFilterConfigurations: {},
      labelFields,
      measureGroupMembers: [sales],
    } as Parameters<typeof buildUnpivotedQuery>[0]);
    return { query: execute.mock.calls[0][0], rows: result.rows };
  };

  it('groups by a label dimension that is not on a shelf, and returns it', async () => {
    const { query, rows } = await run([iso], { country: 'France', iso: 'FR', 'SUM(sales)': 5 });
    expect(query.dimensions.map((d: any) => d.field)).toEqual(['country', 'iso']);
    expect(rows).toEqual([{ country: 'France', iso: 'FR', MeasureNames: 'sales', 'SUM(MeasureValues)': 5 }]);
  });

  it('aggregates a label measure', async () => {
    const { query, rows } = await run([profit], { country: 'France', 'SUM(sales)': 5, 'SUM(profit)': 2 });
    expect(query.measures.map((m: any) => m.alias)).toEqual(['SUM(sales)', 'SUM(profit)']);
    expect(rows[0]).toMatchObject({ 'SUM(profit)': 2, 'SUM(MeasureValues)': 5 });
  });

  it('adds nothing for labels the chart already has', async () => {
    const { query } = await run([country, names, measureValues], { country: 'France', 'SUM(sales)': 5 });
    expect(query.dimensions.map((d: any) => d.field)).toEqual(['country']);
    expect(query.orderBy).toEqual([{ field: 'country' }]);
    expect(query.label_fields).toEqual(['country']);
  });
});
