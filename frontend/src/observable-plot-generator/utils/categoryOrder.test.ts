// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { CategoryOrder } from '../../types';
import { compareCategoryValues, moveCategories, sortedUniqueValues, type CategoryMove } from './categoryOrder';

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
  const after = (moved: any[], move: CategoryMove, extra: object = {}) =>
    moveCategories({ all, shown: all, moved, move, ...extra }).join('');

  it('moves one category', () => {
    expect((['start', 'back', 'forward', 'end'] as const).map((move) => after(['c'], move)))
      .toEqual(['cabde', 'acbde', 'abdce', 'abdec']);
  });

  it('stops at the ends', () => {
    expect([after(['a'], 'back'), after(['e'], 'forward')]).toEqual(['abcde', 'abcde']);
  });

  it('moves several as a block, in their order', () => {
    expect(after(['e', 'b'], 'start')).toBe('beacd');
    expect(after(['b', 'd'], 'back')).toBe('bdace');
    expect(after(['b', 'd'], 'forward')).toBe('acebd');
  });

  it('goes past the next category on the scale, not past hidden ones', () => {
    const shown = ['a', 'c', 'e'];
    expect(after(['c'], 'back', { shown })).toBe('cabde');
    expect(after(['c'], 'forward', { shown })).toBe('abdec');
  });

  it('moves before the category at a place on the scale', () => {
    expect([0, 1, 2, 3, 4, 5].map((to) => after(['b'], { to })))
      .toEqual(['bacde', 'abcde', 'abcde', 'acbde', 'acdbe', 'acdeb']);
  });

  it('drops a block, also between its own categories', () => {
    expect([0, 2, 3, 5].map((to) => after(['b', 'd'], { to }))).toEqual(['bdace', 'abdce', 'acbde', 'acebd']);
    expect(after(all, { to: 3 })).toBe('abcde');
  });

  it('drops next to a category of the scale, with others hidden in between', () => {
    const shown = ['a', 'c', 'd'];
    expect(after(['d'], { to: 1 }, { shown })).toBe('abdce');
    expect(after(['a'], { to: 3 }, { shown })).toBe('bcdae');
  });

  it('keeps categories hidden by a filter behind the one they followed', () => {
    const stored = ['x', 'a', 'y', 'z', 'b', 'c', 'd', 'e'];
    expect(after(['a'], 'end', { stored })).toBe('xbcdeayz');
  });

  it('works on keys: empty values, and numbers like their text', () => {
    expect(moveCategories({ all: [9, 10, null], shown: [9, 10, null], moved: [null], move: 'start', stored: ['10', '9'] }))
      .toEqual(['__NULL__', '9', '10']);
  });
});
