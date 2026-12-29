// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { epochUnitToPreciseDate } from '../datetime/datetimeDisplayFormat';
import { asListedDates, dateFilterValueKey, deduplicateFilterValues, toFilterValues } from './filterValueKey';

describe('deduplicateFilterValues', () => {
  test('keeps one entry for values that the filter UI treats as identical', () => {
    expect(deduplicateFilterValues([
      'Alpha',
      'Alpha',
      1,
      '1',
      null,
      undefined,
      '2026-07-15T09:30:00',
      '2026-07-15 09:30:00',
    ])).toEqual([
      'Alpha',
      1,
      null,
      '2026-07-15T09:30:00',
    ]);
  });
});

describe('dates of a filter', () => {
  const picked = new Date('2025-01-02T00:00:00Z');

  test('the same moment has the same key, however it is written', () => {
    const keys = [picked, '2025-01-02T00:00:00.000Z', '2025-01-02T00:00:00', '2025-01-02 00:00:00', '2025-01-02'].map(dateFilterValueKey);
    expect(new Set(keys).size).toBe(1);
    expect(dateFilterValueKey('2025-01-02T00:00:01')).not.toBe(keys[0]);
    expect(dateFilterValueKey(null)).toBe(dateFilterValueKey(undefined));
  });

  test('are written as in the value list; those not in it stay as they are', () => {
    expect(asListedDates([picked, null, '2030-01-01T00:00:00.000Z'], ['2025-01-01', '2025-01-02', null]))
      .toEqual(['2025-01-02', null, '2030-01-01T00:00:00.000Z']);
  });
});

describe('timestamps with microseconds', () => {
  const picked = epochUnitToPreciseDate(Date.UTC(2024, 0, 18, 10, 0, 0, 123) * 1000 + 45, 'us')!;

  it('keeps the microseconds in the stored value', () => {
    expect(JSON.stringify(toFilterValues([picked, null, 'a', 1]))).toBe('["2024-01-18T10:00:00.123045Z",null,"a",1]');
  });

  it('leaves other dates as they are', () => {
    const date = new Date(Date.UTC(2024, 0, 18));
    expect(toFilterValues([date])[0]).toBe(date);
  });

  it('gives the same key in every form, and another one to its neighbours', () => {
    const texts = ['2024-01-18T10:00:00.123045Z', '2024-01-18T10:00:00.123045', '2024-01-18T10:00:00.123045+00:00'];
    texts.forEach((text) => expect(dateFilterValueKey(text)).toBe(dateFilterValueKey(picked)));
    ['2024-01-18T10:00:00.123046', '2024-01-18T10:00:00.123'].forEach((text) => {
      expect(dateFilterValueKey(text)).not.toBe(dateFilterValueKey(picked));
    });
    expect(dateFilterValueKey('2024-01-18T10:00:00.500000')).toBe(dateFilterValueKey('2024-01-18T10:00:00.5Z'));
  });
});
