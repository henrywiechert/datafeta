// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { Field } from '../types';
import { createValueFormatMarker, formatPercent } from './valueFormat';

const change: Field = {
  id: 'v', columnName: 'v', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum', windowCalc: 'percent_difference',
};
const day: Field = { id: 'd', columnName: 'd', type: 'dimension', flavour: 'continuous', dataType: 'integer' };

describe('formatPercent', () => {
  test.each([
    [0.05, '5%'],
    [-0.0525, '-5.25%'],
    [0.123456, '12.35%'],
    [0.00123, '0.123%'],
    [1.125, '112.5%'],
    [12.5, '1,250%'],
    [0, '0%'],
    [-0, '0%'],
    [0.000001, '1e-4%'],
    [null, ''],
    [NaN, ''],
  ])('%s is %s', (value, text) => {
    expect(formatPercent(value)).toBe(text);
  });

  test('neighbouring axis ticks stay apart', () => {
    expect([1, 1.025, 1.05].map(formatPercent)).toEqual(['100%', '102.5%', '105%']);
  });
});

describe('createValueFormatMarker', () => {
  test('marks % Difference when it runs', () => {
    expect(createValueFormatMarker([change, day])(change).valueFormat).toBe('percent');
  });

  test('without an ordering dimension the column holds the plain sum, so it is not marked', () => {
    expect(createValueFormatMarker([change])(change)).toBe(change);
    expect(createValueFormatMarker([change, { ...day, disabled: true }])(change)).toBe(change);
  });

  test('% of Total needs no ordering dimension', () => {
    const share: Field = { ...change, windowCalc: 'percent_of_total' };
    expect(createValueFormatMarker([share])(share).valueFormat).toBe('percent');
  });

  test('leaves other fields as they are', () => {
    const mark = createValueFormatMarker([change, day]);
    const difference: Field = { ...change, windowCalc: 'difference' };
    expect(mark(difference)).toBe(difference);
    expect(mark(day)).toBe(day);
    expect(mark(null)).toBeNull();
  });
});
