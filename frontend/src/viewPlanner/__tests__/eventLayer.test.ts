// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, FilterConfig } from '../../types';
import type { Channels } from '../../types/channels';
import { encodingFieldsFromChannels } from '../../utils/encodingFields';
import { isEffectiveEventLayerChart } from '../../utils/effectiveChartType';
import { DEFAULT_EVENT_LAYER_PARAMS } from '../../observable-plot-generator/layers/types';
import { eventLayerFilterConfigurations, planEventLayer } from '../eventLayer';

const field = (columnName: string, overrides?: Partial<Field>): Field => ({
  id: `${columnName}-id`,
  columnName,
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
  ...overrides,
});

const ts = field('ts', { flavour: 'continuous', dataType: 'datetime' });
const name = field('name');
const device = field('device');
const temp = field('temp', { type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'avg' });

describe('planEventLayer', () => {
  it('puts the events on the continuous dimension of X, with the discrete axis fields as facets', () => {
    expect(planEventLayer(name, { x: [device, ts], y: [temp] })).toEqual({
      eventField: name, positionField: ts, axis: 'x', facetFields: [{ ...device, axis: 'x' }],
    });
  });

  it('falls back to a continuous dimension on Y (a vertical line chart)', () => {
    expect(planEventLayer(name, { x: [temp], y: [ts, device] })).toEqual({
      eventField: name, positionField: ts, axis: 'y', facetFields: [{ ...device, axis: 'y' }],
    });
  });

  it('is undefined without an Events field or without a continuous dimension on an axis', () => {
    expect(planEventLayer(null, { x: [ts], y: [temp] })).toBeUndefined();
    expect(planEventLayer(name, { x: [device], y: [temp] })).toBeUndefined();
    expect(planEventLayer(name, { x: [temp], y: [temp] })).toBeUndefined();
  });
});

describe('eventLayerFilterConfigurations', () => {
  const layer = { eventField: name, positionField: ts, axis: 'x' as const, facetFields: [device] };
  const filters: Record<string, FilterConfig> = {
    zoom: { fieldId: 'f1', columnName: 'ts', type: 'datetime', startDate: '2026-01-01', endDate: '2026-02-01', isZoomFilter: true },
    phase: { fieldId: 'f2', columnName: 'name', type: 'discrete', selectedValues: ['warmup'] },
    sensor: { fieldId: 'f3', columnName: 'sensor', type: 'discrete', selectedValues: ['A'] },
    device: { fieldId: 'f4', columnName: 'device', type: 'discrete', selectedValues: ['d1'] },
    tempRange: { fieldId: 'f5', columnName: 'temp', type: 'continuous', min: 0, max: 10 },
    avgTemp: { fieldId: 'f6', columnName: 'AVG(temp)', type: 'measure', min: 0, max: 10 },
  };

  it('keeps only the filters on the position and the Events column (not the facet column)', () => {
    expect(Object.keys(eventLayerFilterConfigurations(layer, filters)).sort()).toEqual(['phase', 'zoom']);
  });

  it('matches a dotted column name whole', () => {
    const dotted = { ...layer, positionField: field('m.ts', { flavour: 'continuous', dataType: 'datetime' }) };
    const dottedFilters: Record<string, FilterConfig> = {
      own: { fieldId: 'a', columnName: 'm.ts', type: 'continuous', min: 0, max: 1 },
      other: { fieldId: 'b', columnName: 'ts', type: 'continuous', min: 0, max: 1 },
    };
    expect(Object.keys(eventLayerFilterConfigurations(dotted, dottedFilters))).toEqual(['own']);
  });
});

describe('isEffectiveEventLayerChart', () => {
  const input = (globalChartType: any) => ({ globalChartType, xAxisFields: [ts], yAxisFields: [temp], colorField: null });

  it('offers the layer on line and scatter charts, chosen or auto-detected', () => {
    expect(isEffectiveEventLayerChart(input('line'))).toBe(true);
    expect(isEffectiveEventLayerChart(input('scatter'))).toBe(true);
    expect(isEffectiveEventLayerChart(input(null))).toBe(true);
    expect(isEffectiveEventLayerChart(input('bar'))).toBe(false);
  });
});

describe('main query input', () => {
  it('does not carry the Events field', () => {
    const channels = {
      color: { field: null }, size: { field: null }, shape: { field: null }, lineStyle: { field: null },
      region: { field: null }, regionFill: { field: null }, facetBackground: { field: null },
      event: { field: name, params: DEFAULT_EVENT_LAYER_PARAMS },
    } as unknown as Channels;
    expect(Object.values(encodingFieldsFromChannels(channels))).not.toContain(name);
  });
});
