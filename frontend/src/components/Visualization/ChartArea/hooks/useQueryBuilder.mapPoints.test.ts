// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { act, renderHook } from '@testing-library/react';
import { createViewportController } from '../../ChartGrid/viewport/viewportController';
import { latitudeToMapY } from '../../../../utils/mapUtils';
import type { Field } from '../../../../types';
import { useQueryBuilder } from './useQueryBuilder';

const dim = (columnName: string): Field => ({
  id: columnName, columnName, type: 'dimension', flavour: 'continuous', dataType: 'float',
});

describe('useQueryBuilder: points map limited to its view', () => {
  const controller = createViewportController();
  const props: any = {
    selectedTable: 't', selectedDatabase: null,
    xAxisFields: [dim('lon')], yAxisFields: [dim('lat')],
    encodingFields: {}, filterConfigurations: {}, labelFields: [], tooltipFields: [],
    virtualTable: null, virtualColumns: [],
    additionalColorFields: [], additionalSizeFields: [], additionalLabelFields: [],
    measureGroupMembers: [], measureValuesSourceFields: [], fieldOverrides: {},
    globalChartType: 'map', mapParams: { binning: 'auto', binWidth: null, basemap: 'tiles' },
    viewportController: controller,
  };

  it('filters to the zoomed-in region, with a query that is stable between renders', () => {
    const { result, rerender } = renderHook(() => useQueryBuilder(props));
    expect(result.current.mapRegionKey).toBe('');

    act(() => {
      controller.set({
        'lon@map': { min: 0, max: 4 },
        'lat@map': { min: latitudeToMapY(50), max: latitudeToMapY(52) },
      });
      controller.flush();
    });
    expect(result.current.mapRegionKey).not.toBe('');
    expect(result.current.queryDescription?.filters?.map((f) => f.field)).toEqual(['lon', 'lon', 'lat', 'lat']);

    // A new query object on every render re-renders the chart without end.
    const query = result.current.queryDescription;
    rerender();
    expect(result.current.queryDescription).toBe(query);
  });
});
