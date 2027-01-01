// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { columnInExpression, inferredTypeOf } from './virtualColumnExpression';

describe('columnInExpression', () => {
  it.each([
    ['price', 'price'],
    ['orders.amount', 'orders.amount'],
    ['rows__sum', 'rows__sum'],
    ['Body mass (g)', '"Body mass (g)"'],
    ['orders.City name', '"orders.City name"'],
    ['my-col', '"my-col"'],
    ['2024', '"2024"'],
    ['Größe', '"Größe"'],
    ['end', '"end"'],
    ['update', '"update"'],
    ['say "hi"', '"say ""hi"""'],
  ])('writes %s as %s', (name, expected) => {
    expect(columnInExpression(name)).toBe(expected);
  });
});

describe('inferredTypeOf', () => {
  it.each([
    ['DOUBLE', 'numeric'],
    ['DECIMAL(18,3)', 'numeric'],
    ['BIGINT', 'numeric'],
    ['Nullable(Float64)', 'numeric'],
    ['VARCHAR', 'text'],
    ['LowCardinality(String)', 'text'],
    ['BOOLEAN', 'text'],
    ['INTERVAL', 'text'],
    ['TIMESTAMP', 'datetime'],
    ['Nullable(DateTime64(3))', 'datetime'],
  ])('reads %s as %s', (databaseType, expected) => {
    expect(inferredTypeOf(databaseType)).toBe(expected);
  });
});
