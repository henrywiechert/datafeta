// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { CategoryOrder } from '../../types';
import { compareCategoryValues, moveCategories, sortedUniqueValues } from './categoryOrder';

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

describe('sortedUniqueValues in the order of the sheet', () => {
  const rows = ['b', null, 10, 'a', 9].map((value) => ({ value }));
  const inOrder = (order: CategoryOrder) => sortedUniqueValues(rows, 'value', order);

  it('descending keeps empty values last', () => {
    expect(inOrder({ mode: 'desc' })).toEqual(['b', 'a', 10, 9, null]);
  });

  it('manual puts values that are not listed behind, ascending', () => {
    expect(inOrder({ mode: 'manual', values: ['a', '__NULL__', '10', 'gone'] })).toEqual(['a', null, 10, 9, 'b']);
  });

  it('a stored manual order does not count while another mode is active', () => {
    expect(inOrder({ mode: 'asc', values: ['b'] })).toEqual([9, 10, 'a', 'b', null]);
  });
});

describe('moveCategories', () => {
  const all = ['a', 'b', 'c', 'd', 'e'];
  const after = (moved: any[], to: number, extra: object = {}) =>
    moveCategories({ all, shown: all, moved, to, ...extra }).join('');

  it('moves before the category at a place on the scale', () => {
    expect([0, 1, 2, 3, 4, 5].map((to) => after(['b'], to)))
      .toEqual(['bacde', 'abcde', 'abcde', 'acbde', 'acdbe', 'acdeb']);
  });

  it('moves several as a block, in their order, also between them', () => {
    expect([0, 2, 3, 5].map((to) => after(['d', 'b'], to))).toEqual(['bdace', 'abdce', 'acbde', 'acebd']);
    expect(after(all, 3)).toBe('abcde');
  });

  it('moves next to a category of the scale, with others hidden in between', () => {
    const shown = ['a', 'c', 'd'];
    expect(after(['d'], 1, { shown })).toBe('abdce');
    expect(after(['a'], 3, { shown })).toBe('bcdae');
  });

  it('keeps categories hidden by a filter behind the one they followed', () => {
    const stored = ['x', 'a', 'y', 'z', 'b', 'c', 'd', 'e'];
    expect(after(['a'], 5, { stored })).toBe('xbcdeayz');
  });

  it('works on keys: empty values, and numbers like their text', () => {
    expect(moveCategories({ all: [9, 10, null], shown: [9, 10, null], moved: [null], to: 0, stored: ['10', '9'] }))
      .toEqual(['__NULL__', '9', '10']);
  });

  it('drops next to a bin that no row has', () => {
    const all = [0, 10, 40];
    const shown = [0, 10, 20, 30, 40];
    expect(moveCategories({ all, shown, moved: [0], to: 3 })).toEqual(moveCategories({ all, shown: all, moved: [0], to: 2 }));
    expect(moveCategories({ all, shown, moved: [40], to: 0 })).toEqual(moveCategories({ all, shown: all, moved: [40], to: 0 }));
  });
});
