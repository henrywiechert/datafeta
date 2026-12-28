// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  AGGREGATIONS,
  AGGREGATION_NAMES,
  Aggregation,
  aggregationAliasPrefix,
  aggregationLabel,
  getAggregationSpec,
  isAggregation,
  menuAggregations,
} from './index';

describe('aggregation registry', () => {
  test('every entry is fully specified', () => {
    for (const name of AGGREGATION_NAMES) {
      const spec = AGGREGATIONS[name];
      expect(spec.label).toBeTruthy();
      expect(spec.aliasPrefix).toBe(spec.aliasPrefix.toUpperCase());
    }
  });

  test('aggregations that need an ordering column cannot be rolled up', () => {
    for (const name of AGGREGATION_NAMES) {
      const spec = AGGREGATIONS[name];
      if (spec.needsOrderingColumn) expect(spec.rollup).toBeNull();
    }
  });

  test('unknown names are rejected rather than resolved', () => {
    expect(isAggregation('stddev')).toBe(false);
    expect(getAggregationSpec('stddev')).toBeUndefined();
    expect(getAggregationSpec(undefined)).toBeUndefined();
  });

  test('median is registered', () => {
    expect(isAggregation('median')).toBe(true);
    // A median of per-group medians is not the median.
    expect(AGGREGATIONS.median.rollup).toBeNull();
    // MEDIAN of a datetime column is still a timestamp.
    expect(AGGREGATIONS.median.preservesColumnType).toBe(true);
  });
});

describe('menuAggregations', () => {
  test('numeric fields get the full plain list, in menu order', () => {
    expect(menuAggregations(true)).toEqual([
      'sum',
      'avg',
      'median',
      'min',
      'max',
      'count',
      'count_distinct',
    ]);
  });

  test('non-numeric fields drop the aggregations that need numbers', () => {
    // Median included: per the product decision it is numeric-only.
    expect(menuAggregations(false)).toEqual(['min', 'max', 'count', 'count_distinct']);
  });

  test('ordering-column aggregations are never in the plain list', () => {
    // They are offered through a dedicated "Latest/Earliest value by …" submenu,
    // because they are meaningless without a chosen ordering column.
    for (const isNumeric of [true, false]) {
      expect(menuAggregations(isNumeric)).not.toContain('arg_max');
      expect(menuAggregations(isNumeric)).not.toContain('arg_min');
    }
  });
});

describe('labels and aliases', () => {
  test.each<[Aggregation, string, string]>([
    ['sum', 'sum', 'SUM'],
    ['count_distinct', 'count_distinct', 'COUNT_DISTINCT'],
    ['arg_max', 'latest', 'LATEST'],
    ['arg_min', 'earliest', 'EARLIEST'],
  ])('%s displays as "%s" and aliases as %s(...)', (name, label, prefix) => {
    expect(aggregationLabel(name)).toBe(label);
    expect(aggregationAliasPrefix(name)).toBe(prefix);
  });

  test('an unregistered name still yields a usable alias', () => {
    // Result columns are parsed by alias elsewhere; degrading to the uppercased
    // name keeps a stale saved config readable instead of throwing while rendering.
    expect(aggregationAliasPrefix('stddev')).toBe('STDDEV');
    expect(aggregationLabel('stddev')).toBe('stddev');
  });
});

describe('roll-up exactness', () => {
  test.each<[Aggregation, boolean]>([
    ['sum', true],
    ['count', true],
    ['min', true],
    ['max', true],
    // Averaging averages ignores group sizes.
    ['avg', false],
    // Distinct counts double-count values shared between groups.
    ['count_distinct', false],
  ])('%s roll-up exact=%s', (name, exact) => {
    expect(AGGREGATIONS[name].rollup?.exact).toBe(exact);
  });

  test('combine functions match their aggregation', () => {
    const values = [1, 2, 3, 4];
    expect(AGGREGATIONS.sum.rollup.combine(values)).toBe(10);
    expect(AGGREGATIONS.count.rollup.combine(values)).toBe(10);
    expect(AGGREGATIONS.min.rollup.combine(values)).toBe(1);
    expect(AGGREGATIONS.max.rollup.combine(values)).toBe(4);
    expect(AGGREGATIONS.avg.rollup.combine(values)).toBe(2.5);
  });
});
