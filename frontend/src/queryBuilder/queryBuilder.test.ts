// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { buildQuery, convertFilterConfigsToFilters } from './queryBuilder';
import { Field, FilterConfig, VirtualTableDefinition } from '../types';

const field = (columnName: string, overrides?: Partial<Field>): Field => ({
  id: `${columnName}-id`,
  columnName,
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
  ...overrides,
});

describe('convertFilterConfigsToFilters', () => {
  // HAVING runs before the table calculation, so the range would be compared with the plain sum.
  test('ignores a measure filter on a table calculation', () => {
    const range = (columnName: string): FilterConfig => ({ fieldId: columnName, columnName, type: 'measure', min: 5, max: null });

    const filters = convertFilterConfigsToFilters({
      calc: range('DIFF(SUM(weight))'),
      plain: range('SUM(weight)'),
    });

    expect(filters).toEqual([{ field: 'SUM(weight)', operator: '>=', value: 5, scope: 'group' }]);
  });

  // A datetime range filter must carry a date_mode, or the backend skips datetime
  // handling entirely — including parsing a text-stored column into a timestamp.
  // The SELECT would then compare a parsed timestamp while the WHERE compares the
  // raw source string.
  const dateTimeRange = (overrides?: Partial<FilterConfig>): Record<string, FilterConfig> => ({
    ts: {
      fieldId: 'ts',
      columnName: 'ts',
      type: 'datetime',
      startDate: '2024-01-01 00:00:00.000',
      endDate: '2024-01-05 00:00:00.000',
      ...overrides,
    } as FilterConfig,
  });

  test('sends date_mode for an unconfigured datetime range filter', () => {
    const filters = convertFilterConfigsToFilters(dateTimeRange());

    expect(filters).toHaveLength(2);
    for (const f of filters) {
      expect(f.date_mode).toBe('timeline');
      expect(f.date_part).toBeUndefined();
    }
  });

  test('takes in the whole last millisecond of a range, for columns with microseconds', () => {
    const filters = convertFilterConfigsToFilters(dateTimeRange());

    expect(filters.map((f) => [f.operator, f.value])).toEqual([
      ['>=', '2024-01-01T00:00:00.000Z'],
      ['<=', '2024-01-05T00:00:00.000999Z'],
    ]);
  });

  test('sends date_mode for an explicit Full DateTime range filter', () => {
    const filters = convertFilterConfigsToFilters(dateTimeRange({ dateTimeMode: 'timeline' }));

    expect(filters.map((f) => f.date_mode)).toEqual(['timeline', 'timeline']);
    expect(filters.every((f) => f.date_part === undefined)).toBe(true);
  });

  test('sends nothing for a timeline-PART range filter', () => {
    // Deliberate: date_part here would wrap the column in date_trunc() inside the
    // WHERE clause and change what the range means. Locks the non-change so a
    // future "consistency" cleanup cannot silently flip range semantics.
    const filters = convertFilterConfigsToFilters(
      dateTimeRange({ dateTimePart: 'day', dateTimeMode: 'timeline' }),
    );

    for (const f of filters) {
      expect(f.date_part).toBeUndefined();
      expect(f.date_mode).toBeUndefined();
    }
  });

  test('sends both part and mode for a distinct-part discrete filter', () => {
    const filters = convertFilterConfigsToFilters({
      ts: {
        fieldId: 'ts',
        columnName: 'ts',
        type: 'discrete',
        selectedValues: [14],
        dateTimePart: 'hour',
        dateTimeMode: 'distinct',
      } as FilterConfig,
    });

    expect(filters[0].date_part).toBe('hour');
    expect(filters[0].date_mode).toBe('distinct');
  });

  test('sends no datetime info for a non-datetime filter', () => {
    const filters = convertFilterConfigsToFilters({
      category: {
        fieldId: 'category',
        columnName: 'category',
        type: 'discrete',
        selectedValues: ['a'],
      } as FilterConfig,
    });

    expect(filters[0].date_part).toBeUndefined();
    expect(filters[0].date_mode).toBeUndefined();
  });

  test('converts discrete pattern mode to a like filter', () => {
    const filters = convertFilterConfigsToFilters({
      category: {
        fieldId: 'category',
        columnName: 'category',
        type: 'discrete',
        matchMode: 'pattern',
        pattern: '%abc%',
        patternOperator: 'like',
        selectedValues: [],
      } satisfies FilterConfig,
    });

    expect(filters).toEqual([
      {
        field: 'category',
        operator: 'like',
        value: '%abc%',
      },
    ]);
  });

  test('converts discrete pattern mode to an ilike filter', () => {
    const filters = convertFilterConfigsToFilters({
      category: {
        fieldId: 'category',
        columnName: 'category',
        type: 'discrete',
        matchMode: 'pattern',
        pattern: '%AbC%',
        patternOperator: 'ilike',
        selectedValues: [],
      } satisfies FilterConfig,
    });

    expect(filters).toEqual([
      {
        field: 'category',
        operator: 'ilike',
        value: '%AbC%',
      },
    ]);
  });

  test('converts inverse discrete pattern mode to a not like filter', () => {
    const filters = convertFilterConfigsToFilters({
      category: {
        fieldId: 'category',
        columnName: 'category',
        type: 'discrete',
        matchMode: 'pattern',
        pattern: '%abc%',
        patternOperator: 'like',
        isInversePattern: true,
        selectedValues: [],
      } satisfies FilterConfig,
    });

    expect(filters).toEqual([
      {
        field: 'category',
        operator: 'not like',
        value: '%abc%',
      },
    ]);
  });

  test('continuous zoom on datetime distinct includes date_part and date_mode', () => {
    const filters = convertFilterConfigsToFilters({
      dt: {
        fieldId: 'dt',
        columnName: 'dt',
        type: 'continuous',
        min: 1900,
        max: 2010,
        isZoomFilter: true,
        dateTimePart: 'year',
        dateTimeMode: 'distinct',
      } satisfies FilterConfig,
    });

    expect(filters).toEqual([
      {
        field: 'dt',
        operator: '>=',
        value: 1900,
        date_part: 'year',
        date_mode: 'distinct',
      },
      {
        field: 'dt',
        operator: '<=',
        value: 2010,
        date_part: 'year',
        date_mode: 'distinct',
      },
    ]);
  });

  test('skips discrete pattern mode when the pattern is empty', () => {
    const filters = convertFilterConfigsToFilters({
      category: {
        fieldId: 'category',
        columnName: 'category',
        type: 'discrete',
        matchMode: 'pattern',
        pattern: '   ',
        patternOperator: 'like',
        selectedValues: [],
      } satisfies FilterConfig,
    });

    expect(filters).toEqual([]);
  });
});

describe('buildQuery', () => {
  const measure = (columnName: string, aggregation: Field['aggregation'], id = columnName): Field =>
    field(columnName, {
      id,
      type: 'measure',
      flavour: 'continuous',
      dataType: 'float',
      aggregation,
    });

  test('uses planned aggregated query mode even when fields would otherwise infer raw', () => {
    const sales = field('sales', {
      type: 'measure',
      flavour: 'continuous',
      dataType: 'float',
    });

    const query = buildQuery({
      fields: [sales],
      selectedTable: 'orders',
      queryMode: 'aggregated',
    });

    expect(query?.dimensions).toEqual([]);
    expect(query?.measures).toEqual([
      { field: 'sales', aggregation: 'sum', alias: 'sales' },
    ]);
  });

  test('keeps a tooltip measure aggregation that differs from the same column on an axis', () => {
    const query = buildQuery({
      fields: [field('category'), measure('sales', 'sum', 'sales-axis')],
      tooltipFields: [measure('sales', 'avg', 'sales-tooltip')],
      selectedTable: 'orders',
      queryMode: 'aggregated',
    });

    expect(query?.measures).toEqual([
      { field: 'sales', aggregation: 'sum', alias: 'SUM(sales)' },
      { field: 'sales', aggregation: 'avg', alias: 'AVG(sales)' },
    ]);
  });

  test('does not duplicate a tooltip measure that already has the same aggregation', () => {
    const query = buildQuery({
      fields: [field('category'), measure('sales', 'sum', 'sales-axis')],
      tooltipFields: [measure('sales', 'sum', 'sales-tooltip')],
      selectedTable: 'orders',
      queryMode: 'aggregated',
    });

    expect(query?.measures).toEqual([
      { field: 'sales', aggregation: 'sum', alias: 'SUM(sales)' },
    ]);
  });

  test('keeps one row per stacked table when a measure × measure chart has no color', () => {
    const tbSize = measure('dlFdSchedData.tbSize', 'median', 'tb');
    const numOfPrb = measure('dlFdSchedData.numOfPrb', 'median', 'prb');
    const union: VirtualTableDefinition = {
      primary_table: 'dlFdSchedData',
      mode: 'union',
      joined_tables: [],
      union_tables: [{ table_name: 'dlFdSchedData', database: 'other_db' }],
    };

    const query = buildQuery({
      fields: [tbSize, numOfPrb],
      selectedTable: 'dlFdSchedData',
      selectedDatabase: 'tti_db',
      virtualTable: union,
      queryMode: 'aggregated',
      axes: { x: [tbSize], y: [numOfPrb] },
    });

    expect(query?.dimensions).toEqual([
      { field: '_source_database', flavour: 'discrete', axis: undefined },
    ]);
    expect(query?.orderBy).toEqual([{ field: '_source_database' }]);
    expect(query?.measures).toHaveLength(2);
  });

  test('does not split a single-measure union query into per-table rows', () => {
    const tbSize = measure('dlFdSchedData.tbSize', 'median', 'tb');
    const union: VirtualTableDefinition = {
      primary_table: 'dlFdSchedData',
      mode: 'union',
      joined_tables: [],
      union_tables: [{ table_name: 'dlFdSchedData', database: 'other_db' }],
    };

    const query = buildQuery({
      fields: [tbSize],
      selectedTable: 'dlFdSchedData',
      virtualTable: union,
      queryMode: 'aggregated',
      axes: { x: [tbSize], y: [] },
    });

    expect(query?.dimensions).toEqual([]);
  });

  test('keeps a tooltip-only measure aggregation', () => {
    const query = buildQuery({
      fields: [field('category'), measure('profit', 'sum', 'profit-axis')],
      tooltipFields: [measure('sales', 'avg', 'sales-tooltip')],
      selectedTable: 'orders',
      queryMode: 'aggregated',
    });

    expect(query?.measures).toEqual([
      { field: 'profit', aggregation: 'sum', alias: 'SUM(profit)' },
      { field: 'sales', aggregation: 'avg', alias: 'AVG(sales)' },
    ]);
  });

  test('orders a first-only table calculation by the day bucket and partitions by the other dimensions', () => {
    const day = field('modification_time', {
      dataType: 'datetime',
      dateTimePart: 'day',
      dateTimeMode: 'timeline',
    });
    const size = field('size', {
      type: 'measure',
      flavour: 'continuous',
      dataType: 'integer',
      aggregation: 'arg_min',
      aggregationArg: 'modification_time',
      windowCalc: 'first_only',
    });

    const query = buildQuery({
      fields: [day, size, field('database_name')],
      selectedTable: 'dbs',
      queryMode: 'aggregated',
    });

    expect(query?.measures).toEqual([
      {
        field: 'size',
        aggregation: 'arg_min',
        aggregation_arg: 'modification_time',
        alias: 'FIRST_ONLY(EARLIEST(size))',
        window_calc: {
          function: 'first_only',
          order_by_field: 'modification_time_day_timeline',
          partition_by: ['database_name'],
        },
      },
    ]);
  });
});
describe('buildQuery asks for box plot summaries only when the chart draws them', () => {
  const value = { id: 'v', columnName: 'v', type: 'dimension', flavour: 'continuous', dataType: 'integer', axis: 'x' } as any;
  const cat = { id: 'c', columnName: 'c', type: 'dimension', flavour: 'discrete', dataType: 'string', axis: 'y' } as any;
  const queryModeOf = (globalChartType: any) => buildQuery({
    fields: [value, cat],
    selectedTable: 't',
    axes: { x: [value], y: [cat] },
    globalChartType,
    distributionVariant: 'box-plot',
  })?.query_mode;

  it.each([undefined, 'tick'])('chart type %s', (chartType) => {
    expect(queryModeOf(chartType)).toBe('box_plot');
  });

  // The variant stays selected when the chart type changes.
  it.each(['density', 'gantt', 'heatmap', 'pie', 'map'])('not for %s', (chartType) => {
    expect(queryModeOf(chartType)).not.toBe('box_plot');
  });
});
