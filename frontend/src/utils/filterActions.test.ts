// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  addFieldAsContinuousFilter,
  updateExistingContinuousFilter,
  addFieldAsDiscreteZoomFilter,
  buildRangeFilterConfig,
  findRangeFilterFor,
} from './filterActions';
import { Field, FilterConfig } from '../types';

const makeField = (columnName: string, overrides?: Partial<Field>): Field => ({
  id: 'src-1',
  columnName,
  type: 'dimension',
  flavour: 'continuous',
  dataType: 'float',
  ...overrides,
});

describe('addFieldAsContinuousFilter', () => {
  it('dispatches SET_FILTER_FIELDS, SET_FILTER_CONFIGURATION, and APPLY_FILTERS', () => {
    const dispatch = jest.fn();
    const field = makeField('revenue', { type: 'measure' });
    const result = addFieldAsContinuousFilter(field, 10, 50, [], dispatch);

    expect(dispatch).toHaveBeenCalledTimes(3);

    // 1. SET_FILTER_FIELDS with new filter field
    expect(dispatch.mock.calls[0][0].type).toBe('SET_FILTER_FIELDS');
    expect(dispatch.mock.calls[0][0].payload).toHaveLength(1);
    expect(dispatch.mock.calls[0][0].payload[0].columnName).toBe('revenue');
    expect(dispatch.mock.calls[0][0].payload[0].flavour).toBe('continuous');
    expect(dispatch.mock.calls[0][0].payload[0].id).not.toBe('src-1');

    // 2. SET_FILTER_CONFIGURATION with continuous config
    const configAction = dispatch.mock.calls[1][0];
    expect(configAction.type).toBe('SET_FILTER_CONFIGURATION');
    expect(configAction.payload.config.type).toBe('continuous');
    expect(configAction.payload.config.min).toBe(10);
    expect(configAction.payload.config.max).toBe(50);
    expect(configAction.payload.config.isZoomFilter).toBe(true);

    // 3. APPLY_FILTERS
    expect(dispatch.mock.calls[2][0].type).toBe('APPLY_FILTERS');

    // Returns a new field with a different id
    expect(result.id).not.toBe('src-1');
    expect(result.columnName).toBe('revenue');
  });

  it('appends to existing filter fields', () => {
    const dispatch = jest.fn();
    const existing = makeField('other');
    const field = makeField('revenue');
    addFieldAsContinuousFilter(field, 0, 100, [existing], dispatch);

    const payload = dispatch.mock.calls[0][0].payload;
    expect(payload).toHaveLength(2);
    expect(payload[0].columnName).toBe('other');
    expect(payload[1].columnName).toBe('revenue');
  });
});

describe('updateExistingContinuousFilter', () => {
  it('dispatches SET_FILTER_CONFIGURATION and APPLY_FILTERS', () => {
    const dispatch = jest.fn();
    updateExistingContinuousFilter('filter-1', 'revenue', 20, 80, dispatch);

    expect(dispatch).toHaveBeenCalledTimes(2);

    const configAction = dispatch.mock.calls[0][0];
    expect(configAction.type).toBe('SET_FILTER_CONFIGURATION');
    expect(configAction.payload.fieldId).toBe('filter-1');
    expect(configAction.payload.config.type).toBe('continuous');
    expect(configAction.payload.config.min).toBe(20);
    expect(configAction.payload.config.max).toBe(80);
    expect(configAction.payload.config.isZoomFilter).toBe(true);

    expect(dispatch.mock.calls[1][0].type).toBe('APPLY_FILTERS');
  });

  it('keeps Keep NULL and the table choice of the filter it re-zooms', () => {
    const dispatch = jest.fn();
    updateExistingContinuousFilter('filter-1', 'rnti', 20, 80, dispatch, undefined, undefined, {
      fieldId: 'filter-1',
      columnName: 'rnti',
      type: 'continuous',
      min: 0,
      max: 100,
      includeNulls: true,
      unionTables: ['dlFdSchedData'],
      isZoomFilter: true,
    });

    expect(dispatch.mock.calls[0][0].payload.config).toEqual(expect.objectContaining({
      min: 20, max: 80, includeNulls: true, unionTables: ['dlFdSchedData'],
    }));
  });
});

describe('addFieldAsDiscreteZoomFilter', () => {
  it('dispatches correct actions with isZoomFilter tag', () => {
    const dispatch = jest.fn();
    const field = makeField('category', { flavour: 'discrete' });
    const result = addFieldAsDiscreteZoomFilter(field, ['A', 'B'], [], dispatch);

    expect(dispatch).toHaveBeenCalledTimes(3);

    // SET_FILTER_FIELDS
    expect(dispatch.mock.calls[0][0].type).toBe('SET_FILTER_FIELDS');
    expect(dispatch.mock.calls[0][0].payload[0].flavour).toBe('discrete');

    // SET_FILTER_CONFIGURATION
    const configAction = dispatch.mock.calls[1][0];
    expect(configAction.payload.config.type).toBe('discrete');
    expect(configAction.payload.config.selectedValues).toEqual(['A', 'B']);
    expect(configAction.payload.config.isZoomFilter).toBe(true);

    // APPLY_FILTERS
    expect(dispatch.mock.calls[2][0].type).toBe('APPLY_FILTERS');

    expect(result.columnName).toBe('category');
  });
});

describe('findRangeFilterFor', () => {
  const revenueSum = makeField('revenue', { type: 'measure', aggregation: 'sum' });
  const fields = [
    makeField('revenue', { id: 'f-discrete', flavour: 'discrete' }),
    makeField('revenue', { id: 'f-range' }),
    makeField('revenue', { id: 'f-measure', type: 'measure', aggregation: 'sum' }),
  ];
  const configs: Record<string, FilterConfig> = {
    'f-discrete': { fieldId: 'f-discrete', columnName: 'revenue', type: 'discrete', selectedValues: [1] },
    'f-range': { fieldId: 'f-range', columnName: 'revenue', type: 'continuous', min: 0, max: 10 },
    'f-measure': { fieldId: 'f-measure', columnName: 'SUM(revenue)', type: 'measure', min: 5, max: null },
  };

  it('matches a continuous filter on the column for a dimension', () => {
    expect(findRangeFilterFor(makeField('revenue'), fields, configs)?.id).toBe('f-range');
  });

  it('matches a measure filter on the alias for an aggregated measure', () => {
    expect(findRangeFilterFor(revenueSum, fields, configs)?.id).toBe('f-measure');
  });

  it('does not match a measure filter with another aggregation', () => {
    const revenueAvg = makeField('revenue', { type: 'measure', aggregation: 'avg' });
    expect(findRangeFilterFor(revenueAvg, fields, configs)).toBeUndefined();
  });
});

describe('buildRangeFilterConfig', () => {
  const existing = {
    fieldId: 'f-1',
    columnName: 'rnti',
    type: 'continuous' as const,
    min: 10,
    max: 100,
    includeNulls: true,
    unionTables: ['dlFdSchedData'],
  };

  it('moves only the upper bound for lte and keeps the rest of the filter', () => {
    expect(buildRangeFilterConfig('f-1', makeField('rnti'), 'lte', 40, existing)).toEqual({
      ...existing,
      max: 40,
    });
  });

  it('moves only the lower bound for gte', () => {
    expect(buildRangeFilterConfig('f-1', makeField('rnti'), 'gte', 40, existing)).toEqual(
      expect.objectContaining({ min: 40, max: 100 }),
    );
  });

  it('sets both bounds for eq', () => {
    expect(buildRangeFilterConfig('f-1', makeField('rnti'), 'eq', 40, existing)).toEqual(
      expect.objectContaining({ min: 40, max: 40 }),
    );
  });

  it('leaves the other bound open on a new filter', () => {
    expect(buildRangeFilterConfig('f-2', makeField('rnti'), 'gte', 7, undefined)).toEqual({
      fieldId: 'f-2',
      columnName: 'rnti',
      type: 'continuous',
      min: 7,
      max: null,
    });
  });

  it('builds a measure filter on the alias for an aggregated measure', () => {
    const revenueSum = makeField('revenue', { type: 'measure', aggregation: 'sum' });
    expect(buildRangeFilterConfig('f-3', revenueSum, 'lte', 500, undefined)).toEqual({
      fieldId: 'f-3',
      columnName: 'SUM(revenue)',
      type: 'measure',
      min: null,
      max: 500,
    });
  });
});
