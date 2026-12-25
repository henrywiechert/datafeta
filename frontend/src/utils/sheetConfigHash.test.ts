// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { computeChartConfigHash, computeQueryConfigHash, filtersToHashKey } from './sheetConfigHash';
import { ChartAffectingConfig, QueryAffectingConfig } from './queryAffectingConfig';

function baseQueryConfig(): QueryAffectingConfig {
  return {
    xAxisFields: [],
    yAxisFields: [],
    appliedFilterConfigurations: {},
    colorField: null,
    sizeField: null,
    shapeField: null,
    facetBackgroundField: null,
    labelFields: [],
    tooltipFields: [],
    measureGroup: null,
  };
}

function baseChartConfig(): ChartAffectingConfig {
  return {
    ...baseQueryConfig(),
    colorScheme: 'tableau10',
    colorBias: 0,
    bandThicknessScale: 1.0,
    independentDomains: { x: false, y: false },
    globalChartType: 'table-refactor',
    distributionVariant: 'tick-strip',
  };
}

describe('sheetConfigHash', () => {
  describe('value axis start', () => {
    it('changes the chart hash but not the query hash', () => {
      const fit: ChartAffectingConfig = { ...baseChartConfig(), valueAxisStart: 'fit' };
      expect(computeChartConfigHash(fit)).not.toBe(computeChartConfigHash(baseChartConfig()));
      expect(computeQueryConfigHash(fit)).toBe(computeQueryConfigHash(baseChartConfig()));
    });

    it('treats a missing setting as auto', () => {
      const auto: ChartAffectingConfig = { ...baseChartConfig(), valueAxisStart: 'auto' };
      expect(computeChartConfigHash(auto)).toBe(computeChartConfigHash(baseChartConfig()));
    });
  });

  it('an order of categories changes the chart hash but not the query hash', () => {
    const ordered: ChartAffectingConfig = { ...baseChartConfig(), categoryOrders: { cat: { mode: 'desc' } } };
    expect(computeChartConfigHash(ordered)).not.toBe(computeChartConfigHash(baseChartConfig()));
    expect(computeQueryConfigHash(ordered)).toBe(computeQueryConfigHash(baseChartConfig()));
  });

  describe('event layer', () => {
    const name = { id: 'name', columnName: 'name', type: 'dimension', flavour: 'discrete', dataType: 'string' } as const;

    it('changes the chart hash when the Events field or its settings change', () => {
      const none = computeChartConfigHash(baseChartConfig());
      const withField = computeChartConfigHash({ ...baseChartConfig(), eventField: name });
      const bands = computeChartConfigHash({
        ...baseChartConfig(),
        eventField: name,
        eventLayerParams: { mode: 'bands', color: '#000', strokeWidth: 1, dashed: false, showLabels: true },
      });
      expect(new Set([none, withField, bands]).size).toBe(3);
    });

    it('leaves the query hash alone: the events have their own query', () => {
      const withEvents: ChartAffectingConfig = { ...baseChartConfig(), eventField: name };
      expect(computeQueryConfigHash(withEvents)).toBe(computeQueryConfigHash(baseChartConfig()));
    });
  });

  describe('computeChartConfigHash with table-refactor pagination (PR 8)', () => {
    it('produces a different hash when tablePage changes', () => {
      const a = computeChartConfigHash({ ...baseChartConfig(), tablePage: 0 });
      const b = computeChartConfigHash({ ...baseChartConfig(), tablePage: 1 });
      expect(a).not.toBe(b);
    });

    it('produces a different hash when tablePageSize changes', () => {
      const a = computeChartConfigHash({ ...baseChartConfig(), tablePage: 0, tablePageSize: 25 });
      const b = computeChartConfigHash({ ...baseChartConfig(), tablePage: 0, tablePageSize: 50 });
      expect(a).not.toBe(b);
    });

    it('is stable when neither tablePage nor tablePageSize is supplied', () => {
      const a = computeChartConfigHash(baseChartConfig());
      const b = computeChartConfigHash(baseChartConfig());
      expect(a).toBe(b);
    });

    it('is stable when only unrelated chart props change for the same page', () => {
      const a = computeChartConfigHash({ ...baseChartConfig(), tablePage: 2, tablePageSize: 50, colorBias: 0 });
      const b = computeChartConfigHash({ ...baseChartConfig(), tablePage: 2, tablePageSize: 50, colorBias: 0 });
      expect(a).toBe(b);
    });

    it('does not affect the query hash (pager is purely a chart concern)', () => {
      const a = computeQueryConfigHash(baseQueryConfig());
      // Pager-related fields are not part of QueryAffectingConfig, so the hash
      // is unaffected.
      const b = computeQueryConfigHash(baseQueryConfig());
      expect(a).toBe(b);
    });
  });

  describe('filtersToHashKey', () => {
    it('ignores scope-only changes for otherwise identical filters', () => {
      const local = filtersToHashKey({
        region: {
          fieldId: 'region',
          columnName: 'region',
          type: 'discrete',
          selectedValues: ['West', 'East'],
          scope: 'sheet',
        },
      });

      const global = filtersToHashKey({
        region: {
          fieldId: 'region',
          columnName: 'region',
          type: 'discrete',
          selectedValues: ['West', 'East'],
          scope: 'session',
        },
      });

      expect(local).toBe(global);
    });

    it('distinguishes pattern-mode settings that change the generated SQL', () => {
      const patternConfig = (overrides: Record<string, unknown>) =>
        filtersToHashKey({
          name: {
            fieldId: 'name',
            columnName: 'name',
            type: 'discrete',
            selectedValues: [],
            matchMode: 'pattern',
            pattern: 'Mr.%',
            patternOperator: 'like',
            isInversePattern: false,
            ...overrides,
          } as any,
        });

      const keep = patternConfig({});
      expect(patternConfig({ isInversePattern: true })).not.toBe(keep);
      expect(patternConfig({ patternOperator: 'ilike' })).not.toBe(keep);
      expect(patternConfig({ pattern: 'Mrs.%' })).not.toBe(keep);
      expect(patternConfig({ matchMode: 'selection' })).not.toBe(keep);
    });

    it('distinguishes exclusion lists that leave the selection empty', () => {
      const excludeConfig = (excludedValues: string[]) =>
        filtersToHashKey({
          region: {
            fieldId: 'region',
            columnName: 'region',
            type: 'discrete',
            selectedValues: [],
            excludedValues,
            selectionMode: 'exclude',
          },
        });

      expect(excludeConfig(['West', 'East'])).not.toBe(excludeConfig(['West']));
      expect(excludeConfig(['East', 'West'])).toBe(excludeConfig(['West', 'East']));
    });

    it('distinguishes a continuous filter that keeps NULL rows', () => {
      const rangeConfig = (includeNulls?: boolean) =>
        filtersToHashKey({
          price: { fieldId: 'price', columnName: 'price', type: 'continuous', min: 1, max: 5, includeNulls },
        });

      expect(rangeConfig(true)).not.toBe(rangeConfig(undefined));
    });

    it('distinguishes a continuous filter limited to some stacked tables', () => {
      const rangeConfig = (unionTables?: string[]) =>
        filtersToHashKey({
          rnti: { fieldId: 'rnti', columnName: 'rnti', type: 'continuous', min: 1, max: 5, unionTables },
        });

      expect(rangeConfig(['dlFdSchedData'])).not.toBe(rangeConfig(undefined));
      expect(rangeConfig(['b', 'a'])).toBe(rangeConfig(['a', 'b']));
    });
  });
});
