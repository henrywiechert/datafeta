// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  addFieldAsContinuousFilter,
  updateExistingContinuousFilter,
  addFieldAsDiscreteZoomFilter,
  applyCategoryFilterAction,
  buildCategoryFilterConfig,
  buildRangeFilterConfig,
  findRangeFilterFor,
  valuesOfCategories,
} from './filterActions';
import { convertFilterConfigsToFilters } from '../queryBuilder/queryBuilder';
import { epochUnitToPreciseDate } from '../datetime/datetimeDisplayFormat';
import { DiscreteFilterConfig, Field, FilterConfig } from '../types';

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

describe('buildCategoryFilterConfig', () => {
  const target = { id: 'f', columnName: 'country' };
  const filter = (overrides: Partial<DiscreteFilterConfig> = {}): DiscreteFilterConfig => ({
    fieldId: 'f', columnName: 'country', type: 'discrete', selectedValues: [], ...overrides,
  });
  const excluding = (...excludedValues: any[]) =>
    expect.objectContaining({ selectedValues: [], excludedValues, selectionMode: 'exclude', matchMode: 'selection' });

  describe('keep', () => {
    it.each<[string, DiscreteFilterConfig | undefined]>([
      ['no filter', undefined],
      ['a selection', filter({ selectedValues: ['DE', 'FR'], totalAvailableCount: 5 })],
      ['an exclusion list', filter({ excludedValues: ['US'], selectionMode: 'exclude' })],
      ['a pattern', filter({ matchMode: 'pattern', pattern: 'D%' })],
    ])('replaces %s by the values', (_, existing) => {
      const config = buildCategoryFilterConfig(target, 'keep', ['IT', null], existing)!;
      expect(config.selectedValues).toEqual(['IT', null]);
      expect(config.matchMode).toBe('selection');
      expect(config.excludedValues).toBeUndefined();
      expect(config.selectionMode).toBeUndefined();
      expect(config.totalAvailableCount).toBeUndefined();
    });
  });

  describe('exclude', () => {
    it.each<[string, DiscreteFilterConfig | undefined]>([
      ['no filter', undefined],
      ['a filter without values', filter()],
      ['a filter with all values selected', filter({ selectedValues: ['DE', 'FR'], totalAvailableCount: 2 })],
      ['an empty pattern', filter({ matchMode: 'pattern', pattern: ' ', selectedValues: ['DE'] })],
    ])('stores an exclusion list for %s', (_, existing) => {
      expect(buildCategoryFilterConfig(target, 'exclude', ['DE', undefined], existing)).toEqual(excluding('DE', null));
    });

    it('adds to an exclusion list, also one saved without the exclude mode', () => {
      expect(buildCategoryFilterConfig(target, 'exclude', ['DE', 'US'], filter({ excludedValues: ['US'], selectionMode: 'exclude' })))
        .toEqual(excluding('US', 'DE'));
      expect(buildCategoryFilterConfig(target, 'exclude', ['DE'], filter({ excludedValues: ['US'] })))
        .toEqual(excluding('US', 'DE'));
    });

    it('takes the values out of a selection', () => {
      const config = buildCategoryFilterConfig(target, 'exclude', ['DE', null], filter({ selectedValues: ['DE', 'FR', null] }))!;
      expect(config.selectedValues).toEqual(['FR']);
      expect(config.selectionMode).toBeUndefined();
      expect(config.excludedValues).toBeUndefined();
    });

    it('keeps the stored rest of a selection complete, as the query may use it', () => {
      const config = buildCategoryFilterConfig(target, 'exclude', ['DE'], filter({
        selectedValues: ['DE', 'FR', 'IT', 'ES'], excludedValues: ['US'], totalAvailableCount: 5,
      }))!;
      expect(config.selectedValues).toEqual(['FR', 'IT', 'ES']);
      expect(convertFilterConfigsToFilters({ f: config })).toEqual([
        expect.objectContaining({ operator: 'not in', value: ['US', 'DE'] }),
      ]);
    });

    it('changes nothing when no selected value would remain', () => {
      expect(buildCategoryFilterConfig(target, 'exclude', ['DE'], filter({ selectedValues: ['DE'] }))).toBeNull();
    });

    it('selects the remaining visible values of a pattern filter', () => {
      const pattern = filter({ matchMode: 'pattern', pattern: 'D%' });
      const config = buildCategoryFilterConfig(target, 'exclude', ['DE'], pattern, ['DE', 'DK'])!;
      expect(config).toEqual(expect.objectContaining({ selectedValues: ['DK'], matchMode: 'selection' }));
      expect(config.excludedValues).toBeUndefined();
      // Without knowing the visible values, the pattern gives way to an exclusion list.
      expect(buildCategoryFilterConfig(target, 'exclude', ['DE'], pattern)).toEqual(excluding('DE'));
    });
  });
});

describe('applyCategoryFilterAction', () => {
  const country = makeField('country', { flavour: 'discrete', dataType: 'string' });

  it('adds a filter with its config, then applies it once', () => {
    const dispatch = jest.fn();
    const beforeChange = jest.fn(() => expect(dispatch).not.toHaveBeenCalled());
    applyCategoryFilterAction({
      sourceField: country, action: 'exclude', values: ['DE'], filterFields: [], filterConfigurations: {}, dispatch, beforeChange,
    });

    expect(beforeChange).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls.map(([action]) => action.type)).toEqual([
      'SET_FILTER_FIELDS', 'SET_FILTER_CONFIGURATION', 'APPLY_FILTERS',
    ]);
    const created = dispatch.mock.calls[0][0].payload[0];
    expect(created.id).not.toBe(country.id);
    expect(dispatch.mock.calls[1][0].payload).toEqual({
      fieldId: created.id,
      config: expect.objectContaining({ fieldId: created.id, excludedValues: ['DE'], selectionMode: 'exclude' }),
    });
  });

  it('applies the date mode of converted values to an existing filter too', () => {
    const dispatch = jest.fn();
    const month = makeField('day', { id: 'f', flavour: 'discrete', dateTimePart: 'month', dateTimeMode: 'timeline' });
    applyCategoryFilterAction({
      sourceField: month,
      action: 'keep',
      values: [3],
      dateTimeMode: 'distinct',
      filterFields: [month],
      filterConfigurations: { f: { fieldId: 'f', columnName: 'day', type: 'discrete', selectedValues: [] } },
      dispatch,
    });
    expect(dispatch.mock.calls[0][0].payload.config).toEqual(expect.objectContaining({
      selectedValues: [3], dateTimePart: 'month', dateTimeMode: 'distinct',
    }));
  });
});

describe('whole dates, which a filter may hold as text', () => {
  const day = makeField('day', { dataType: 'datetime', flavour: 'discrete' });
  const picked = (date: string) => new Date(`${date}T00:00:00Z`);
  const config = (extra: Partial<DiscreteFilterConfig>): DiscreteFilterConfig =>
    ({ fieldId: day.id, columnName: 'day', type: 'discrete', selectedValues: [], ...extra });

  it('takes a picked date out of a selection made in the panel', () => {
    const existing = config({ selectedValues: ['2025-01-01', '2025-01-02'] });
    expect(buildCategoryFilterConfig(day, 'exclude', [picked('2025-01-02')], existing)?.selectedValues).toEqual(['2025-01-01']);
    expect(buildCategoryFilterConfig(day, 'exclude', [picked('2025-01-01'), picked('2025-01-02')], existing)).toBeNull();
  });

  it('does not list an excluded date twice', () => {
    const existing = config({ selectionMode: 'exclude', excludedValues: ['2025-01-02T00:00:00.000Z'] });
    expect(buildCategoryFilterConfig(day, 'exclude', [picked('2025-01-02')], existing)?.excludedValues)
      .toEqual(['2025-01-02T00:00:00.000Z']);
  });

  it('keeps each date once, although every row has its own Date', () => {
    const rows = [picked('2025-01-01'), picked('2025-01-01'), picked('2025-01-02')];
    expect(buildCategoryFilterConfig(day, 'keep', rows)?.selectedValues).toEqual([rows[0], rows[2]]);
  });
});

describe('timestamps with microseconds', () => {
  const ts = makeField('ts', { dataType: 'datetime', flavour: 'discrete' });
  const at = (micros: number) => epochUnitToPreciseDate(Date.UTC(2024, 0, 18, 10) * 1000 + micros, 'us')!;

  it('excludes the picked one, not others in the same millisecond', () => {
    const first = buildCategoryFilterConfig(ts, 'exclude', [at(123456)])!;
    const both = buildCategoryFilterConfig(ts, 'exclude', [at(123789)], first)!;

    expect(first.excludedValues).toEqual(['2024-01-18T10:00:00.123456Z']);
    expect(both.excludedValues).toEqual(['2024-01-18T10:00:00.123456Z', '2024-01-18T10:00:00.123789Z']);
  });

  it('takes all of them for a category that stands for a millisecond', () => {
    const rows = [at(123456), at(123789), at(123456), at(124000), null].map((value) => ({ ts: value }));

    expect(valuesOfCategories([at(123456)], rows, 'ts').map(Number)).toEqual([at(123456), at(123789)].map(Number));
    expect(valuesOfCategories(['a'], [{ ts: 'a' }], 'ts')).toEqual(['a']);
  });

  it('takes the picked one out of a selection from the value list', () => {
    const existing: DiscreteFilterConfig = {
      fieldId: 'src-1', columnName: 'ts', type: 'discrete',
      selectedValues: ['2024-01-18T10:00:00.123456', '2024-01-18T10:00:00.123789'],
    };

    expect(buildCategoryFilterConfig(ts, 'exclude', [at(123456)], existing)?.selectedValues)
      .toEqual(['2024-01-18T10:00:00.123789']);
  });
});
