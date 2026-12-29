// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  createChartAffectingConfig,
  createQueryAffectingConfig,
  getQueryAffectingSingleFields,
} from './queryAffectingConfig';
import { Field, FilterConfig } from '../types';

const makeField = (columnName: string, overrides?: Partial<Field>): Field => ({
  id: `${columnName}-id`,
  columnName,
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
  ...overrides,
});

describe('createQueryAffectingConfig', () => {
  it('normalizes optional fields to stable defaults', () => {
    const config = createQueryAffectingConfig({
      xAxisFields: [],
      yAxisFields: [],
      appliedFilterConfigurations: {},
      colorField: null,
      sizeField: null,
    });

    expect(config.shapeField).toBeNull();
    expect(config.facetBackgroundField).toBeNull();
    expect(config.labelFields).toEqual([]);
    expect(config.tooltipFields).toEqual([]);
    expect(config.measureGroup).toBeNull();
  });

  it('includes facet background and measure group config in the normalized query config contract', () => {
    const facetBackgroundField = makeField('segment', { id: 'segment-bg' });
    const measureGroupField = makeField('MeasureValues', {
      id: 'mv-1',
      type: 'measure',
      flavour: 'continuous',
      dataType: 'float',
    });
    const filters: Record<string, FilterConfig> = {};

    const config = createQueryAffectingConfig({
      xAxisFields: [],
      yAxisFields: [],
      appliedFilterConfigurations: filters,
      colorField: null,
      sizeField: null,
      facetBackgroundField,
      measureGroup: { id: 'group-1', name: 'Measure Group', members: [measureGroupField] },
    });

    expect(config.facetBackgroundField?.columnName).toBe('segment');
    expect(config.measureGroup?.members).toHaveLength(1);
    expect(config.appliedFilterConfigurations).toBe(filters);
  });
});

describe('createChartAffectingConfig', () => {
  it('preserves chart-affecting settings while normalizing query-affecting fields', () => {
    const chartConfig = createChartAffectingConfig({
      xAxisFields: [],
      yAxisFields: [],
      appliedFilterConfigurations: {},
      colorField: null,
      sizeField: null,
      colorScheme: 'tableau10',
      colorBias: 1,
      manualColor: '#123456',
      sizeRange: [4, 20],
      manualSize: 8,
      labelsEnabled: true,
      labelSamplingStrategy: 'auto',
      labelSamplingThreshold: 300,
      labelSampleEvery: 2,
    });

    expect(chartConfig.colorScheme).toBe('tableau10');
    expect(chartConfig.colorBias).toBe(1);
    expect(chartConfig.manualColor).toBe('#123456');
    expect(chartConfig.sizeRange).toEqual([4, 20]);
    expect(chartConfig.manualSize).toBe(8);
    expect(chartConfig.labelFields).toEqual([]);
    expect(chartConfig.tooltipFields).toEqual([]);
  });
});

describe('getQueryAffectingSingleFields', () => {
  it('returns only configured single-field encodings in a stable order', () => {
    const colorField = makeField('species');
    const shapeField = makeField('category');
    const backgroundField = makeField('segment');

    const result = getQueryAffectingSingleFields(createQueryAffectingConfig({
      xAxisFields: [],
      yAxisFields: [],
      appliedFilterConfigurations: {},
      colorField,
      sizeField: null,
      shapeField,
      facetBackgroundField: backgroundField,
    }));

    expect(result.map(entry => entry.key)).toEqual([
      'colorField',
      'shapeField',
      'facetBackgroundField',
    ]);
    expect(result.map(entry => entry.field.columnName)).toEqual([
      'species',
      'category',
      'segment',
    ]);
  });
});
