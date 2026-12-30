// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { csvFileName, csvValueText, rowsToCsv } from './csvExport';

describe('rowsToCsv', () => {
  it('writes a header line and one line per row, in column order', () => {
    expect(rowsToCsv(['a', 'b'], [{ b: 2, a: 1 }, { a: 3, b: 4 }])).toBe('a,b\r\n1,2\r\n3,4\r\n');
  });

  it('quotes fields with a comma, a quote or a line break, also in the header', () => {
    expect(rowsToCsv(['name, full'], [{ 'name, full': 'He said "hi"' }, { 'name, full': 'two\nlines' }]))
      .toBe('"name, full"\r\n"He said ""hi"""\r\n"two\nlines"\r\n');
  });

  it('leaves NULL and a missing column empty', () => {
    expect(rowsToCsv(['a', 'b'], [{ a: null }])).toBe('a,b\r\n,\r\n');
  });

  it('writes only the header for no rows', () => {
    expect(rowsToCsv(['a'], [])).toBe('a\r\n');
  });
});

describe('csvValueText', () => {
  it('keeps numbers plain, so they read back as numbers', () => {
    expect(csvValueText(1234567.5)).toBe('1234567.5');
    expect(csvValueText(BigInt('9007199254740993'))).toBe('9007199254740993');
    expect(csvValueText(false)).toBe('false');
  });

  it('writes lists and structs as JSON', () => {
    expect(csvValueText([1, 'a'])).toBe('[1,"a"]');
    expect(csvValueText({ id: BigInt(7) })).toBe('{"id":"7"}');
  });

  it('writes a date as ISO text', () => {
    expect(csvValueText(new Date(Date.UTC(2025, 2, 1, 12)))).toBe('2025-03-01T12:00:00.000Z');
  });
});

describe('csvFileName', () => {
  it('ends in .csv once and has no path characters', () => {
    expect(csvFileName('orders')).toBe('orders.csv');
    expect(csvFileName('flights.CSV')).toBe('flights.csv');
    expect(csvFileName('shop/orders 2025')).toBe('shop_orders_2025.csv');
    expect(csvFileName(null)).toBe('export.csv');
  });
});
