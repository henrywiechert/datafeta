// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { renderHook, waitFor } from '@testing-library/react';
import type { Field, FilterConfig } from '../../../../types';
import { apiService } from '../../../../apiService';
import type { MapRegionLayerSpec } from '../../../../viewPlanner/mapRegionLayer';
import { buildMapRegionLayerQuery, useMapRegionLayer } from './useMapRegionLayer';
import { clearLayerQueryCache as clearMapRegionLayerCache } from './useLayerQuery';

jest.mock('../../../../apiService', () => ({
  apiService: { executeQueryArrow: jest.fn() },
}));

const executeQuery = apiService.executeQueryArrow as jest.Mock;

const country: Field = { id: 'country', columnName: 'country', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const year: Field = { id: 'year', columnName: 'year', type: 'dimension', flavour: 'discrete', dataType: 'integer' };
const population: Field = {
  id: 'population', columnName: 'population', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum',
};
const layer: MapRegionLayerSpec = {
  coordinateColumns: ['lon', 'lat'], regionField: country, colorField: population, xFacetFields: [], yFacetFields: [year],
};
const filters: Record<string, FilterConfig> = {
  continent: { fieldId: 'continent', columnName: 'continent', type: 'discrete', selectedValues: ['Europe'] } as FilterConfig,
};

describe('buildMapRegionLayerQuery', () => {
  it('is the choropleth query: grouped by the region and facet fields, with the colour measure and the filters', () => {
    const query = buildMapRegionLayerQuery({
      layer, selectedTable: 't', selectedDatabase: null, filterConfigurations: filters, virtualTable: null, virtualColumns: [],
    })!;
    expect(query.dimensions?.map((d) => d.field).sort()).toEqual(['country', 'year']);
    expect(query.measures?.map((m) => [m.field, m.aggregation])).toEqual([['population', 'sum']]);
    expect(query.filters?.map((f) => f.field)).toEqual(['continent']);
  });

  it('leaves out a zoom to a part of the map, but not a coordinate filter of the user or another zoom', () => {
    const range = (columnName: string, isZoomFilter: boolean) =>
      ({ fieldId: columnName, columnName, type: 'continuous', min: 1, max: 2, isZoomFilter }) as FilterConfig;
    const query = buildMapRegionLayerQuery({
      layer,
      selectedTable: 't',
      selectedDatabase: null,
      filterConfigurations: { a: range('lon', true), b: range('lat', true), c: range('lat', false), d: range('depth', true) },
      virtualTable: null,
      virtualColumns: [],
    })!;
    expect(query.filters?.map((f) => f.field)).toEqual(['lat', 'lat', 'depth', 'depth']);
  });
});

describe('useMapRegionLayer', () => {
  const props = {
    layer, selectedTable: 't', selectedDatabase: null, filterConfigurations: filters, virtualTable: null, virtualColumns: [],
  };
  const rows = [{ country: 'Germany', year: 2020, 'SUM(population)': 83 }];

  beforeEach(() => {
    clearMapRegionLayerCache();
    executeQuery.mockReset();
    executeQuery.mockResolvedValue({ rows, columns: [], row_count: rows.length });
  });

  it('is null without a layer', () => {
    const { result } = renderHook(() => useMapRegionLayer({ ...props, layer: undefined }));
    expect(result.current).toBeNull();
    expect(executeQuery).not.toHaveBeenCalled();
  });

  it('loads the rows once, and has them in the first render of a later use', async () => {
    const { result } = renderHook(() => useMapRegionLayer(props));
    expect(result.current).toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current?.status).toBe('ready'));
    expect((result.current as any).rows).toEqual(rows);

    // An equal layer (a new view spec after a zoom) is the same query.
    const again = renderHook(() => useMapRegionLayer({ ...props, layer: { ...layer } }));
    expect(again.result.current?.status).toBe('ready');
    expect(executeQuery).toHaveBeenCalledTimes(1);
  });

  it('queries again after a data refresh', async () => {
    const first = renderHook(() => useMapRegionLayer(props));
    await waitFor(() => expect(first.result.current?.status).toBe('ready'));
    clearMapRegionLayerCache();
    const { result } = renderHook(() => useMapRegionLayer(props));
    expect(result.current).toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current?.status).toBe('ready'));
    expect(executeQuery).toHaveBeenCalledTimes(2);
  });

  it('says so when the query fails', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    executeQuery.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useMapRegionLayer(props));
    await waitFor(() => expect(result.current).toEqual({ status: 'failed' }));
  });
});
