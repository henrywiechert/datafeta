// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  findMatchingColumn,
  fromPairs,
  hasHalfFilledPair,
  normalizeRelationship,
  orientFrom,
  replaceRelationship,
  toPairs,
} from './relationshipControls';
import type { ForeignKeyRelationship } from '../../../types';

const rel = (overrides: Partial<ForeignKeyRelationship> = {}): ForeignKeyRelationship => ({
  from_table: 'orders',
  from_columns: ['customer_id'],
  to_table: 'customers',
  to_columns: ['id'],
  relationship_type: 'many_to_one',
  ...overrides,
});

describe('key pairs', () => {
  it('pairs columns by position, and back', () => {
    const pairs = toPairs(['a', 'b'], ['x', 'y']);
    expect(pairs).toEqual([{ left: 'a', right: 'x' }, { left: 'b', right: 'y' }]);
    expect(fromPairs(pairs)).toEqual({ left: ['a', 'b'], right: ['x', 'y'] });
  });

  it('offers one empty pair for a relationship without keys', () => {
    expect(toPairs([], [])).toEqual([{ left: '', right: '' }]);
  });

  // An unbalanced key loaded from an older config shows up as a half-filled pair.
  it('pads an unbalanced key into a half-filled pair', () => {
    expect(toPairs(['a', 'b'], ['x'])).toEqual([{ left: 'a', right: 'x' }, { left: 'b', right: '' }]);
    expect(hasHalfFilledPair(rel({ from_columns: ['a', 'b'], to_columns: ['x'] }))).toBe(true);
    expect(hasHalfFilledPair(rel({ from_columns: ['a', ''], to_columns: ['x', ''] }))).toBe(false);
  });
});

describe('findMatchingColumn', () => {
  const cols = [
    { name: 'id', data_type: 'UInt64' },
    { name: 'Customer_ID', data_type: 'UInt64' },
    { name: 'customer_id', data_type: 'UInt64' },
  ];

  it('prefers the exact name, then ignores case', () => {
    expect(findMatchingColumn('customer_id', cols)).toBe('customer_id');
    expect(findMatchingColumn('ID', cols)).toBe('id');
  });

  it('returns an empty string when no column has that name', () => {
    expect(findMatchingColumn('sku', cols)).toBe('');
    expect(findMatchingColumn('id', [])).toBe('');
  });
});

describe('normalizeRelationship', () => {
  it('drops empty pairs', () => {
    expect(normalizeRelationship(rel({ from_columns: ['a', ''], to_columns: ['x', ''] })))
      .toEqual(rel({ from_columns: ['a'], to_columns: ['x'] }));
  });

  it('returns null without a complete pair or a table', () => {
    expect(normalizeRelationship(rel({ from_columns: [''], to_columns: [''] }))).toBeNull();
    expect(normalizeRelationship(rel({ to_table: '' }))).toBeNull();
  });
});

describe('orientFrom', () => {
  it('keeps a relationship already read from that table', () => {
    const r = rel();
    expect(orientFrom(r, 'orders')).toBe(r);
  });

  it('swaps the sides and flips the cardinality', () => {
    expect(orientFrom(rel(), 'customers')).toEqual({
      from_table: 'customers',
      from_columns: ['id'],
      to_table: 'orders',
      to_columns: ['customer_id'],
      relationship_type: 'one_to_many',
    });
  });
});

describe('replaceRelationship', () => {
  it('replaces every relationship between the two tables, in either direction', () => {
    const other = rel({ from_table: 'orders', to_table: 'products', from_columns: ['sku'], to_columns: ['sku'] });
    const reversed = orientFrom(rel(), 'customers');
    const edited = rel({ from_columns: ['cust_no'], to_columns: ['no'] });

    expect(replaceRelationship([rel(), other, reversed], edited)).toEqual([other, edited]);
  });

  it('appends when the tables had no relationship', () => {
    expect(replaceRelationship([], rel())).toEqual([rel()]);
  });
});
