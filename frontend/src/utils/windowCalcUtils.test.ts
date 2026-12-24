// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, WindowCalcType } from '../types';
import { getResultColumnName } from './fieldUtils';
import { WINDOW_CALCS, WINDOW_CALC_OPTIONS, getWindowCalcSpec, isWindowCalcAlias, planWindowCalc } from './windowCalcUtils';

const names = Object.keys(WINDOW_CALCS) as WindowCalcType[];

describe('window calc registry', () => {
  test('every entry is fully specified', () => {
    for (const name of names) {
      const spec = WINDOW_CALCS[name];
      expect(spec.label).toBeTruthy();
      expect(spec.glyph).toBeTruthy();
      expect(spec.aliasPrefix).toBe(spec.aliasPrefix.toUpperCase());
    }
  });

  test('alias prefixes are unique, so result columns of different calcs never collide', () => {
    const prefixes = names.map((name) => WINDOW_CALCS[name].aliasPrefix);
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  test('unknown names are rejected rather than resolved', () => {
    expect(getWindowCalcSpec('moving_average')).toBeUndefined();
    expect(getWindowCalcSpec('toString')).toBeUndefined();
    expect(getWindowCalcSpec(undefined)).toBeUndefined();
  });

  test('a calculation is recognised by its result column', () => {
    expect(isWindowCalcAlias('DIFF(SUM(weight))')).toBe(true);
    expect(isWindowCalcAlias('FIRST_ONLY(EARLIEST(size))')).toBe(true);
    expect(isWindowCalcAlias('SUM(weight)')).toBe(false);
  });

  test('menu options follow registry order', () => {
    expect(WINDOW_CALC_OPTIONS).toEqual([
      { value: 'difference', label: 'Difference', needsOrdering: true },
      { value: 'percent_difference', label: '% Difference', needsOrdering: true },
      { value: 'running_sum', label: 'Running Sum', needsOrdering: true },
      { value: 'first_only', label: 'First Only', needsOrdering: true },
      { value: 'rank', label: 'Rank', needsOrdering: false },
      { value: 'percent_of_total', label: '% of Total', needsOrdering: false },
    ]);
  });

  test.each([
    ['difference', 'DIFF(SUM(weight))'],
    ['percent_difference', 'PCT_DIFF(SUM(weight))'],
    ['running_sum', 'RUNNING_SUM(SUM(weight))'],
    ['first_only', 'FIRST_ONLY(SUM(weight))'],
    ['rank', 'RANK(SUM(weight))'],
    ['percent_of_total', 'PCT_TOTAL(SUM(weight))'],
  ] as [WindowCalcType, string][])('%s wraps the aggregation alias as %s', (windowCalc, expected) => {
    const field: Field = {
      id: 'weight-id',
      columnName: 'weight',
      type: 'measure',
      flavour: 'continuous',
      dataType: 'float',
      aggregation: 'sum',
      windowCalc,
    };
    expect(getResultColumnName(field)).toBe(expected);
  });

  test('a stale unknown calc leaves the aggregation alias unwrapped', () => {
    const field = {
      id: 'weight-id',
      columnName: 'weight',
      type: 'measure',
      flavour: 'continuous',
      dataType: 'float',
      aggregation: 'sum',
      windowCalc: 'removed_calc',
    } as unknown as Field;
    expect(getResultColumnName(field)).toBe('SUM(weight)');
  });
});

describe('planWindowCalc', () => {
  test('calculations along a dimension run separately for all others', () => {
    expect(planWindowCalc('difference', 'day', ['day', 'product', 'site'])).toEqual({
      function: 'difference', order_by_field: 'day', partition_by: ['product', 'site'],
    });
    expect(planWindowCalc('difference', undefined, ['product'])).toBeUndefined();
  });

  test.each(['rank', 'percent_of_total'])('%s compares the marks of each day', (calc) => {
    expect(planWindowCalc(calc, 'day', ['day', 'product', 'site'])).toEqual({ function: calc, partition_by: ['day'] });
  });

  test.each(['rank', 'percent_of_total'])('%s compares all marks when there is no day, or only the day', (calc) => {
    expect(planWindowCalc(calc, undefined, ['product', 'site'])).toEqual({ function: calc, partition_by: [] });
    expect(planWindowCalc(calc, 'day', ['day'])).toEqual({ function: calc, partition_by: [] });
  });

  test('unknown calculations are not sent', () => {
    expect(planWindowCalc('removed_calc', 'day', ['day'])).toBeUndefined();
    expect(planWindowCalc(undefined, 'day', ['day'])).toBeUndefined();
  });
});
