// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { asListedDates, dateFilterValueKey, deduplicateFilterValues } from './filterValueKey';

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
