// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { FilterTierManager } from './filterTierManager';
import { columnCacheManager } from './columnCacheManager';

jest.mock('./columnCacheManager', () => ({
  columnCacheManager: {
    getCachedColumns: jest.fn(() => []),
  },
}));

describe('FilterTierManager.categorizeFilters', () => {
  const cacheContext = { sourceTable: 'dlFdSchedData' };

  test('applies a cached continuous column locally', () => {
    (columnCacheManager.getCachedColumns as jest.Mock).mockReturnValueOnce(['rnti']);
    const config = { columnName: 'rnti', type: 'continuous', min: 1, max: 5 };

    const { baseFilters, refinementFilters } = new FilterTierManager()
      .categorizeFilters({ rnti: config }, cacheContext);

    expect(baseFilters).toEqual({});
    expect(refinementFilters).toEqual({ rnti: config });
  });

  test('sends a filter limited to some stacked tables to the backend even when cached', () => {
    (columnCacheManager.getCachedColumns as jest.Mock).mockReturnValueOnce(['rnti']);
    const config = { columnName: 'rnti', type: 'continuous', min: 1, max: 5, unionTables: ['dlFdSchedData'] };

    const { baseFilters, refinementFilters } = new FilterTierManager()
      .categorizeFilters({ rnti: config }, cacheContext);

    expect(baseFilters).toEqual({ rnti: config });
    expect(refinementFilters).toEqual({});
  });
});

describe('FilterTierManager.buildRefinementWhereClause', () => {
  test('builds LIKE SQL for discrete pattern mode', () => {
    const manager = new FilterTierManager();

    const sql = manager.buildRefinementWhereClause({
      category: {
        columnName: 'category',
        type: 'discrete',
        matchMode: 'pattern',
        pattern: '%Books%',
        patternOperator: 'like',
      },
    });

    expect(sql).toBe('CAST("category" AS VARCHAR) LIKE \'%Books%\'');
  });

  test('builds inverse ILIKE SQL for discrete pattern mode', () => {
    const manager = new FilterTierManager();

    const sql = manager.buildRefinementWhereClause({
      category: {
        columnName: 'category',
        type: 'discrete',
        matchMode: 'pattern',
        pattern: '%books%',
        patternOperator: 'ilike',
        isInversePattern: true,
      },
    });

    expect(sql).toBe('CAST("category" AS VARCHAR) NOT ILIKE \'%books%\'');
  });

  test('keeps NULL rows when a NOT IN exclusion does not list NULL', () => {
    const sql = new FilterTierManager().buildRefinementWhereClause({
      category: {
        columnName: 'category',
        type: 'discrete',
        selectedValues: [],
        excludedValues: ['Books'],
      },
    });

    expect(sql).toBe('("category" NOT IN (\'Books\') OR "category" IS NULL)');
  });

  test.each([
    [['Books', null], '("category" IN (\'Books\') OR "category" IS NULL)'],
    [[null], '"category" IS NULL'],
    [['Books', 'NULL'], '"category" IN (\'Books\', \'NULL\')'],
  ])('matches NULL rows only when NULL is selected: %j', (selectedValues, expected) => {
    const sql = new FilterTierManager().buildRefinementWhereClause({
      category: { columnName: 'category', type: 'discrete', selectedValues },
    });

    expect(sql).toBe(expected);
  });

  test('skips discrete pattern mode when the pattern is empty', () => {
    const manager = new FilterTierManager();

    const sql = manager.buildRefinementWhereClause({
      category: {
        columnName: 'category',
        type: 'discrete',
        matchMode: 'pattern',
        pattern: '   ',
        patternOperator: 'like',
      },
    });

    expect(sql).toBe('');
  });

  test('builds BETWEEN for a closed continuous range', () => {
    const manager = new FilterTierManager();

    const sql = manager.buildRefinementWhereClause({
      price: { columnName: 'price', type: 'continuous', min: 1, max: 5 },
    });

    expect(sql).toBe('"price" BETWEEN 1 AND 5');
  });

  test('builds a single comparison when one end of a continuous range is unbounded', () => {
    const manager = new FilterTierManager();

    expect(manager.buildRefinementWhereClause({
      price: { columnName: 'price', type: 'continuous', min: null, max: 5 },
    })).toBe('"price" <= 5');
    expect(manager.buildRefinementWhereClause({
      price: { columnName: 'price', type: 'continuous', min: 1, max: null },
    })).toBe('"price" >= 1');
  });

  test('skips a continuous range with both ends unbounded', () => {
    const manager = new FilterTierManager();

    const sql = manager.buildRefinementWhereClause({
      price: { columnName: 'price', type: 'continuous', min: null, max: null, includeNulls: true },
    });

    expect(sql).toBe('');
  });

  test('keeps NULL rows when a continuous filter includes NULLs', () => {
    const manager = new FilterTierManager();

    expect(manager.buildRefinementWhereClause({
      price: { columnName: 'price', type: 'continuous', min: 1, max: 5, includeNulls: true },
    })).toBe('("price" BETWEEN 1 AND 5 OR "price" IS NULL)');
    expect(manager.buildRefinementWhereClause({
      price: { columnName: 'price', type: 'continuous', min: null, max: 5, includeNulls: true },
    })).toBe('("price" <= 5 OR "price" IS NULL)');
  });
});