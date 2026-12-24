// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { compareCategoryValues, sortedUniqueValues } from './categoryOrder';

describe('compareCategoryValues', () => {
  test.each([
    ['negative numbers', ['-5', '3', '-10'], ['-10', '-5', '3']],
    ['numbers next to an empty value', [3, null, -5, -10], [-10, -5, 3, null]],
    ['numbers next to text', ['x', '1.5', '1.25'], ['1.25', '1.5', 'x']],
    ['text in natural order', ['item10', 'item2', 'Item1'], ['Item1', 'item2', 'item10']],
    ['empty values last', ['west', null, 'alpha', 'north'], ['alpha', 'north', 'west', null]],
    ['not-a-number after numbers', [2, NaN, -10, 1], [-10, 1, 2, NaN]],
  ] as Array<[string, any[], any[]]>)('%s', (_name, values, expected) => {
    expect([...values].sort(compareCategoryValues)).toEqual(expected);
  });

  test('dates chronologically', () => {
    const [friday, monday] = [new Date('2026-01-02'), new Date('2026-01-05')];
    expect([monday, friday].sort(compareCategoryValues)).toEqual([friday, monday]);
  });
});

test('sortedUniqueValues lists each value once, dates by time', () => {
  const rows = [new Date('2026-01-05'), new Date('2026-01-02'), new Date('2026-01-05'), null].map((day) => ({ day }));
  expect(sortedUniqueValues(rows, 'day')).toEqual([new Date('2026-01-02'), new Date('2026-01-05'), null]);
});
