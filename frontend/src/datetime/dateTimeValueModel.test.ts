// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { normalizeDateTimeForBand, originalValue } from './dateTimeValueModel';

describe('normalizeDateTimeForBand', () => {
  it('normalizes date-like domain and rows and returns tick formatter', () => {
    const domain = [new Date('2024-01-01T12:34:00Z'), '2024-01-01T12:35:00Z'];
    const rows = [
      { cat: new Date('2024-01-01T12:34:00Z'), value: 1 },
      { cat: '2024-01-01T12:35:00Z', value: 2 },
    ];

    const result = normalizeDateTimeForBand({ domain, rows, categoryColumn: 'cat' });

    expect(result.hasDateLike).toBe(true);
    expect(result.tickFormat).toBeInstanceOf(Function);
    expect(result.domain).toEqual(['2024-01-01 12:34:00', '2024-01-01 12:35:00']);
    expect(result.rows[0].cat).toEqual('2024-01-01 12:34:00');
    expect(result.rows[1].cat).toEqual('2024-01-01 12:35:00');
  });

  it('keeps milliseconds apart, and the dates behind the labels', () => {
    const rows = ['2024-01-01T00:00:00Z', '2024-01-01T00:00:00.5Z', '2024-01-01T12:34:00.123Z']
      .map((text, value) => ({ cat: new Date(text), value }));

    const result = normalizeDateTimeForBand({ rows, categoryColumn: 'cat' });

    expect(result.rows.map((row) => row.cat)).toEqual(['2024-01-01', '2024-01-01 00:00:00.500', '2024-01-01 12:34:00.123']);
    expect(result.rows.map((row) => originalValue({ ...row }, 'cat'))).toEqual(rows.map((row) => row.cat));
    expect(originalValue(result.rows[1], 'value')).toBe(1);
    expect(originalValue({ cat: 'a' }, 'cat')).toBe('a');
  });

  it('leaves non-date values untouched and omits tick formatter', () => {
    const domain = ['a', 'b'];
    const rows = [{ cat: 'a', value: 1 }];

    const result = normalizeDateTimeForBand({ domain, rows, categoryColumn: 'cat' });

    expect(result.hasDateLike).toBe(false);
    expect(result.tickFormat).toBeUndefined();
    expect(result.domain).toEqual(domain);
    expect(result.rows).toBe(rows); // same reference when unchanged
  });
});
