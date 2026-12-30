// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { createFieldFromColumn, normalizeTimelineData, getResultColumnName, processColumnsResponse } from './fieldUtils';
import { Field } from '../types';

describe('normalizeTimelineData', () => {
  const makeTimelineField = (columnName: string): Field => ({
    id: `${columnName}-id`,
    columnName,
    type: 'dimension',
    flavour: 'continuous', // Continuous = converted to Date
    dataType: 'datetime',
    dateTimePart: 'hour',
    dateTimeMode: 'timeline',
  });

  const makeDiscreteTimelineField = (columnName: string): Field => ({
    id: `${columnName}-id`,
    columnName,
    type: 'dimension',
    flavour: 'discrete', // Discrete timeline = NOT converted (used for faceting)
    dataType: 'datetime',
    dateTimePart: 'day',
    dateTimeMode: 'timeline',
  });

  const makeDistinctField = (columnName: string): Field => ({
    id: `${columnName}-id`,
    columnName,
    type: 'dimension',
    flavour: 'discrete',
    dataType: 'datetime',
    dateTimePart: 'hour',
    dateTimeMode: 'distinct',
  });

  const makeNonTimelineField = (columnName: string): Field => ({
    id: `${columnName}-id`,
    columnName,
    type: 'dimension',
    flavour: 'discrete',
    dataType: 'string',
  });

  // "Full DateTime": a datetime column with no part. The two shapes below are the
  // SAME state — one was never configured, the other had it set explicitly — and
  // must normalize identically. The unconfigured shape is the default produced by
  // createFieldFromColumn, so it is the common case, not an edge case.
  const makeUnconfiguredDateTimeField = (columnName: string): Field => ({
    id: `${columnName}-id`,
    columnName,
    type: 'dimension',
    flavour: 'continuous',
    dataType: 'datetime',
  });

  const makeFullDateTimeField = (columnName: string): Field => ({
    id: `${columnName}-id`,
    columnName,
    type: 'dimension',
    flavour: 'continuous',
    dataType: 'datetime',
    dateTimeMode: 'timeline',
  });

  it('should convert epoch seconds to Date for timeline fields', () => {
    const field = makeTimelineField('ts');
    const colName = getResultColumnName(field); // ts_hour_timeline
    const epochSeconds = 1703548800; // 2023-12-26T00:00:00Z
    const rows = [{ [colName]: epochSeconds, value: 10 }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result[0][colName]).toBeInstanceOf(Date);
    expect((result[0][colName] as Date).getUTCFullYear()).toBe(2023);
  });

  it('should convert epoch milliseconds to Date for timeline fields', () => {
    const field = makeTimelineField('ts');
    const colName = getResultColumnName(field);
    const epochMs = 1703548800000; // 2023-12-26T00:00:00Z in ms
    const rows = [{ [colName]: epochMs, value: 10 }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result[0][colName]).toBeInstanceOf(Date);
    expect((result[0][colName] as Date).toISOString()).toBe('2023-12-26T00:00:00.000Z');
  });

  it('should handle BigInt epoch values', () => {
    const field = makeTimelineField('ts');
    const colName = getResultColumnName(field);
    const epochMs = BigInt(1703548800000);
    const rows = [{ [colName]: epochMs, value: 10 }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result[0][colName]).toBeInstanceOf(Date);
    expect((result[0][colName] as Date).toISOString()).toBe('2023-12-26T00:00:00.000Z');
  });

  it('should parse ISO date strings', () => {
    const field = makeTimelineField('ts');
    const colName = getResultColumnName(field);
    const isoString = '2023-12-26T12:30:00Z';
    const rows = [{ [colName]: isoString, value: 10 }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result[0][colName]).toBeInstanceOf(Date);
    expect((result[0][colName] as Date).toISOString()).toBe('2023-12-26T12:30:00.000Z');
  });

  it('should leave Date objects as-is', () => {
    const field = makeTimelineField('ts');
    const colName = getResultColumnName(field);
    const dateObj = new Date('2023-12-26T00:00:00Z');
    const rows = [{ [colName]: dateObj, value: 10 }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result[0][colName]).toBe(dateObj);
  });

  it('should not modify non-timeline fields', () => {
    const field = makeNonTimelineField('category');
    const rows = [{ category: 'A', value: 10 }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result).toBe(rows); // Same reference (no transformation needed)
  });

  it('should NOT convert distinct datetime parts (hour 0-23 should remain as integers)', () => {
    const field = makeDistinctField('ts');
    // Use getResultColumnName to match what normalizeTimelineData uses internally
    const colName = getResultColumnName(field); // should be ts_hour_distinct
    expect(colName).toBe('ts_hour_distinct'); // verify column name format
    
    const rows = [
      { [colName]: 0, value: 10 },
      { [colName]: 12, value: 20 },
      { [colName]: 23, value: 30 },
    ];

    const result = normalizeTimelineData(rows, [field]);

    // Should return same reference (no transformation for distinct mode)
    expect(result).toBe(rows);
    // Values should remain as integers, not converted to dates
    expect(result[0][colName]).toBe(0);
    expect(result[1][colName]).toBe(12);
    expect(result[2][colName]).toBe(23);
  });

  it('should convert discrete timeline fields to Date (for readable facet labels)', () => {
    // Discrete timeline fields are also converted to Date for readable axis/facet labels
    // The categorical domain computation handles Date uniqueness by timestamp comparison
    const field = makeDiscreteTimelineField('ts');
    const colName = getResultColumnName(field); // should be ts_day_timeline
    expect(colName).toBe('ts_day_timeline');
    
    // Epoch values representing different days
    const day1 = 1703462400000; // 2023-12-25
    const day2 = 1703548800000; // 2023-12-26
    const rows = [
      { [colName]: day1, hour: 10 },
      { [colName]: day1, hour: 14 },
      { [colName]: day2, hour: 10 },
    ];

    const result = normalizeTimelineData(rows, [field]);

    // Values should be converted to Date objects
    expect(result[0][colName]).toBeInstanceOf(Date);
    expect(result[1][colName]).toBeInstanceOf(Date);
    expect(result[2][colName]).toBeInstanceOf(Date);
    // Same epoch should produce dates with same timestamp
    expect((result[0][colName] as Date).getTime()).toBe(day1);
    expect((result[1][colName] as Date).getTime()).toBe(day1);
    expect((result[2][colName] as Date).getTime()).toBe(day2);
  });

  it('should convert epoch MICROSECONDS to Date for a discrete year timeline field', () => {
    // Regression: a datetime column stored as VARCHAR and grouped by year(timeline)
    // comes back as a timestamp[us] column (epoch microseconds). The table grid
    // previously showed these as raw integers (e.g. 1704063600000000).
    const field: Field = {
      id: 'timestamp-id',
      columnName: 'timestamp',
      type: 'dimension',
      flavour: 'discrete',
      dataType: 'datetime',
      dateTimePart: 'year',
      dateTimeMode: 'timeline',
    };
    const colName = getResultColumnName(field); // timestamp_year_timeline
    expect(colName).toBe('timestamp_year_timeline');

    const usEpoch = 1704063600000000; // ~2024-01-01, in microseconds
    const rows = [{ [colName]: usEpoch }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result[0][colName]).toBeInstanceOf(Date);
    // Interpreted as microseconds (÷1000 → ms), NOT milliseconds (which would land
    // ~year 55000 and render as a huge integer).
    expect((result[0][colName] as Date).getTime()).toBe(usEpoch / 1000);
  });

  it('should return original rows when no timeline fields present', () => {
    const field = makeNonTimelineField('name');
    const rows = [{ name: 'test', count: 5 }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result).toBe(rows);
  });

  it('should handle null and undefined values gracefully', () => {
    const field = makeTimelineField('ts');
    const colName = getResultColumnName(field);
    const rows = [
      { [colName]: null, value: 1 },
      { [colName]: undefined, value: 2 },
      { [colName]: 1703548800000, value: 3 },
    ];

    const result = normalizeTimelineData(rows, [field]);

    expect(result[0][colName]).toBeNull();
    expect(result[1][colName]).toBeUndefined();
    expect(result[2][colName]).toBeInstanceOf(Date);
  });

  it('should handle microsecond epoch values', () => {
    const field = makeTimelineField('ts');
    const colName = getResultColumnName(field);
    // 1703548800 seconds = 1703548800000000 microseconds
    const epochUs = 1703548800000000;
    const rows = [{ [colName]: epochUs, value: 10 }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result[0][colName]).toBeInstanceOf(Date);
    expect((result[0][colName] as Date).toISOString()).toBe('2023-12-26T00:00:00.000Z');
  });

  it('should use the plain column name for Full DateTime (no derived alias)', () => {
    // Part-only alias rule, matching the backend's select_builder: only an
    // explicit part produces "<field>_<part>_<mode>".
    expect(getResultColumnName(makeUnconfiguredDateTimeField('ts'))).toBe('ts');
    expect(getResultColumnName(makeFullDateTimeField('ts'))).toBe('ts');
  });

  it('should convert epoch to Date for an unconfigured datetime field', () => {
    // Regression: this used to stay a raw epoch integer, so Observable Plot built
    // a linear scale and tooltips printed the number. Only the explicitly-ticked
    // "Full DateTime" shape below was converted.
    const field = makeUnconfiguredDateTimeField('ts');
    const colName = getResultColumnName(field);
    const rows = [{ [colName]: 1703548800, value: 10 }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result[0][colName]).toBeInstanceOf(Date);
    expect((result[0][colName] as Date).toISOString()).toBe('2023-12-26T00:00:00.000Z');
  });

  it('should convert identically whether Full DateTime is explicit or not', () => {
    const rows = [{ ts: 1703548800, value: 10 }];

    const unconfigured = normalizeTimelineData(rows, [makeUnconfiguredDateTimeField('ts')]);
    const explicit = normalizeTimelineData(rows, [makeFullDateTimeField('ts')]);

    expect((unconfigured[0].ts as Date).toISOString()).toBe(
      (explicit[0].ts as Date).toISOString(),
    );
  });

  it('should NOT convert distinct parts, which are small integers', () => {
    // Guard rail against over-correcting "all datetime is timeline".
    const field = makeDistinctField('ts');
    const colName = getResultColumnName(field);
    const rows = [{ [colName]: 14, value: 10 }];

    const result = normalizeTimelineData(rows, [field]);

    expect(result).toBe(rows); // Same reference (no transformation needed)
  });
});

describe('default role of a column', () => {
  const fieldOf = (column: Parameters<typeof createFieldFromColumn>[0]) => {
    const { type, flavour, aggregation } = createFieldFromColumn(column);
    return { type, flavour, aggregation };
  };

  it('makes a number a continuous measure and text a discrete dimension', () => {
    expect(fieldOf({ name: 'amount', data_type: 'INTEGER' })).toEqual({ type: 'measure', flavour: 'continuous', aggregation: 'sum' });
    expect(fieldOf({ name: 'price', data_type: 'DOUBLE' })).toEqual({ type: 'measure', flavour: 'continuous', aggregation: 'sum' });
    expect(fieldOf({ name: 'name', data_type: 'VARCHAR' })).toEqual({ type: 'dimension', flavour: 'discrete', aggregation: undefined });
  });

  it('makes an integer with few distinct values a discrete dimension', () => {
    expect(fieldOf({ name: 'year', data_type: 'INTEGER', few_distinct_values: true }))
      .toEqual({ type: 'dimension', flavour: 'discrete', aggregation: undefined });
    // The data type stays: the field can be turned into a measure again.
    expect(createFieldFromColumn({ name: 'year', data_type: 'INTEGER', few_distinct_values: true }).dataType).toBe('integer');
  });

  it('leaves other types alone, whatever the hint says', () => {
    expect(fieldOf({ name: 'price', data_type: 'DOUBLE', few_distinct_values: true }).type).toBe('measure');
    expect(fieldOf({ name: 'amount', data_type: 'INTEGER', few_distinct_values: null }).type).toBe('measure');
  });
});

describe('processColumnsResponse', () => {
  const columns = [
    { name: 'year', data_type: 'INTEGER', few_distinct_values: true },
    { name: 'amount', data_type: 'INTEGER' },
    { name: 'name', data_type: 'VARCHAR' },
  ];

  it('still counts a numeric column that starts as a dimension as a possible measure', () => {
    // A saved sheet may hold it in a measure group, e.g. the average of a rating.
    expect(processColumnsResponse(columns).validMeasureNames).toEqual(['year', 'amount']);
  });

  it('offers Measure Names and Measure Values also when every number starts as a dimension', () => {
    const { allFields } = processColumnsResponse([columns[0], columns[2]]);
    expect(allFields.filter((field) => field.isSynthetic)).toHaveLength(2);
  });
});

