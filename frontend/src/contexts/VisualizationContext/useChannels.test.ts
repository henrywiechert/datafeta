// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { renderHook } from '@testing-library/react';
import { useChannels } from './useChannels';
import { initialState } from './initialState';

let mockState: any;
jest.mock('./useVisualizationContext', () => ({
  useVisualizationContext: () => ({ state: mockState }),
}));

const country = { id: 'country-id', columnName: 'country', type: 'dimension', flavour: 'discrete', dataType: 'string' } as any;

describe('useChannels region field', () => {
  it('reaches the channels while the sheet renders as a map', () => {
    mockState = { ...initialState, globalChartType: 'map', regionField: country };
    expect(renderHook(() => useChannels()).result.current.region.field).toBe(country);
  });

  it('stays in state but is not applied by other chart types', () => {
    mockState = { ...initialState, globalChartType: 'bar', regionField: country };
    expect(renderHook(() => useChannels()).result.current.region.field).toBeNull();
  });
});

describe('useChannels region fill', () => {
  const pop = { id: 'pop-id', columnName: 'pop', type: 'measure', flavour: 'continuous', dataType: 'float' } as any;

  it('reaches the channels on a map with a region field, with its own palette', () => {
    mockState = { ...initialState, globalChartType: 'map', regionField: country, regionFillField: pop, regionFillScheme: 'greens' };
    const { regionFill } = renderHook(() => useChannels()).result.current;
    expect(regionFill.field).toBe(pop);
    expect(regionFill.scheme).toBe('greens');
  });

  it('is not applied without a region field or on other chart types', () => {
    mockState = { ...initialState, globalChartType: 'map', regionFillField: pop };
    expect(renderHook(() => useChannels()).result.current.regionFill.field).toBeNull();
    mockState = { ...initialState, globalChartType: 'bar', regionField: country, regionFillField: pop };
    expect(renderHook(() => useChannels()).result.current.regionFill.field).toBeNull();
  });
});

describe('useChannels background field', () => {
  const sales = { id: 'sales-id', columnName: 'sales', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum' } as any;

  it('takes a measure while the sheet renders as a table, chosen or automatic', () => {
    mockState = { ...initialState, globalChartType: 'table-refactor', facetBackgroundField: sales };
    expect(renderHook(() => useChannels()).result.current.facetBackground.field).toBe(sales);
    mockState = { ...initialState, yAxisFields: [country], facetBackgroundField: sales };
    expect(renderHook(() => useChannels()).result.current.facetBackground.field).toBe(sales);
  });

  it('keeps a measure in state but does not apply it in other chart types', () => {
    mockState = { ...initialState, globalChartType: 'bar', facetBackgroundField: sales };
    expect(renderHook(() => useChannels()).result.current.facetBackground.field).toBeNull();
  });

  it('applies a discrete field in every chart type', () => {
    mockState = { ...initialState, globalChartType: 'bar', facetBackgroundField: country };
    expect(renderHook(() => useChannels()).result.current.facetBackground.field).toBe(country);
  });
});
