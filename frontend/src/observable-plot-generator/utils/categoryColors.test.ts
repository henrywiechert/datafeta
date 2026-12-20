// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { assignCategoryColors, categoryValueKey, NULL_CATEGORY_KEY } from './categoryColors';
import { deriveColorScaleInfo } from './colorSchemeUtils';
import { ColorChannel, Field } from '../../types';

const P = ['blue', 'orange', 'red'];
const ALL = ['a', 'b', 'c', 'd', 'e', 'f'];

describe('assignCategoryColors', () => {
  it('gives each value the color of its position among all values', () => {
    expect(assignCategoryColors(['b', 'c'], P, { manual: {}, allValues: ALL })).toEqual(['orange', 'red']);
  });

  it('keeps colors when other values are filtered out', () => {
    const all = assignCategoryColors(['a', 'b', 'c'], P, { manual: {}, allValues: ALL });
    const filtered = assignCategoryColors(['a', 'c'], P, { manual: {}, allValues: ALL });
    expect(filtered).toEqual([all[0], all[2]]);
  });

  it('moves the later of two visible values that share a palette slot', () => {
    // a (slot 0) and d (slot 3) both map to blue.
    expect(assignCategoryColors(['a', 'd'], P, { manual: {}, allValues: ALL })).toEqual(['blue', 'orange']);
  });

  it('lets the value on the first palette lap keep its color', () => {
    // d wraps onto blue, but a owns blue; a stays blue even though d is processed alongside.
    expect(assignCategoryColors(['a', 'b', 'd'], P, { manual: {}, allValues: ALL })).toEqual(['blue', 'orange', 'red']);
  });

  it('repeats colors only when visible values outnumber the palette', () => {
    expect(assignCategoryColors(ALL, P, { manual: {}, allValues: ALL })).toEqual(['blue', 'orange', 'red', 'blue', 'orange', 'red']);
  });

  it('uses manual colors and keeps automatic colors off them', () => {
    expect(assignCategoryColors(['a', 'b'], P, { manual: { b: 'blue' }, allValues: ALL })).toEqual(['orange', 'blue']);
  });

  it('keeps manual colors even when two values share one', () => {
    expect(assignCategoryColors(['a', 'b'], P, { manual: { a: '#123456', b: '#123456' }, allValues: ALL }))
      .toEqual(['#123456', '#123456']);
  });

  it('compares manual and palette colors case-insensitively', () => {
    expect(assignCategoryColors(['a', 'b'], ['#AABBCC', '#ddeeff'], { manual: { b: '#aabbcc' }, allValues: ALL }))
      .toEqual(['#ddeeff', '#aabbcc']);
  });

  it('falls back to positions among the visible values without allValues', () => {
    expect(assignCategoryColors(['d', 'e'], P, { manual: {}, allValues: null })).toEqual(['blue', 'orange']);
  });

  it('gives values missing from allValues the first free color', () => {
    expect(assignCategoryColors(['a', 'zz'], P, { manual: {}, allValues: ALL })).toEqual(['blue', 'orange']);
  });

  describe('with too many values to list (hashed slots)', () => {
    const PALETTE = ['#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8', '#9', '#10'];
    const visible = ['Austin', 'Boston', 'Chicago', 'Denver', 'Fresno'];
    const colorsOf = (values: string[]) => {
      const colors = assignCategoryColors(values, PALETTE, { manual: {}, allValues: 'too-many' });
      return Object.fromEntries(values.map((v, i) => [v, colors[i]]));
    };

    it('keeps the colors of the other values when one in the middle is removed', () => {
      const before = colorsOf(visible);
      const after = colorsOf(visible.filter((v) => v !== 'Chicago'));
      // A value whose slot collided with Chicago may take the freed color; all others stay.
      const moved = Object.keys(after).filter((v) => after[v] !== before[v]);
      expect(moved.length).toBeLessThanOrEqual(1);
    });

    it('gives visible values distinct colors while the palette has room', () => {
      expect(new Set(Object.values(colorsOf(visible))).size).toBe(visible.length);
    });

    it('is the same on every call', () => {
      expect(colorsOf(visible)).toEqual(colorsOf([...visible]));
    });
  });

  it('returns no colors for an empty palette', () => {
    expect(assignCategoryColors(['a'], [], { manual: {}, allValues: ALL })).toEqual([]);
  });
});

describe('categoryValueKey', () => {
  it('maps null and undefined to one key', () => {
    expect(categoryValueKey(null)).toBe(NULL_CATEGORY_KEY);
    expect(categoryValueKey(undefined)).toBe(NULL_CATEGORY_KEY);
  });

  it('treats a number and its string as the same value', () => {
    expect(categoryValueKey(3)).toBe(categoryValueKey('3'));
  });
});

describe('deriveColorScaleInfo with categories', () => {
  const field: Field = { id: 'r', columnName: 'region', type: 'dimension', flavour: 'discrete', dataType: 'string' };
  const channel = (over: Partial<ColorChannel>): ColorChannel => ({
    field, scheme: 'tableau10', bias: 0, reversed: false, manual: '', ...over,
  });
  const rows = [{ region: 'South' }, { region: 'North' }];

  it('keeps the palette as range without categories', () => {
    const info = deriveColorScaleInfo(rows, channel({}));
    expect(info?.domain).toEqual(['North', 'South']);
    expect(info?.range).toHaveLength(10);
  });

  it('returns one color per value with categories for the field', () => {
    const info = deriveColorScaleInfo(rows, channel({
      categories: { fieldKey: 'region', manual: { South: '#000000' }, allValues: ['East', 'North', 'South', 'West'] },
    }));
    expect(info?.domain).toEqual(['North', 'South']);
    expect(info?.range).toEqual(['#f28e2c', '#000000']);
  });

  it('ignores categories of another field', () => {
    const info = deriveColorScaleInfo(rows, channel({
      categories: { fieldKey: 'other', manual: { South: '#000000' }, allValues: null },
    }));
    expect(info?.range).toHaveLength(10);
  });
});
