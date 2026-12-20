// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { act, renderHook } from '@testing-library/react';
import { Field } from '../../../../types';
import { useViewportController } from './useViewportController';

function contDim(name: string): Field {
  return { id: `${name}-id`, columnName: name, type: 'dimension', flavour: 'continuous', dataType: 'float' } as Field;
}

const lon = contDim('longitude');
const lat = contDim('latitude');
const price = contDim('price');

function setup(initial: { xAxisFields: Field[]; yAxisFields: Field[]; globalChartType?: any }) {
  const hook = renderHook((props) => useViewportController(props), { initialProps: initial });
  const { controller } = hook.result.current;
  act(() => {
    controller.set({
      'longitude@map-r0-c0': { min: -10, max: 10 },
      'latitude@map-r0-c0': { min: 40, max: 50 },
      price: { min: 1, max: 2 },
    });
    controller.flush();
  });
  return { ...hook, controller };
}

describe('useViewportController', () => {
  test('keeps map cell keys of plotted columns and drops stale ones', () => {
    const { controller, rerender } = setup({ xAxisFields: [lon, price], yAxisFields: [lat], globalChartType: 'map' });

    rerender({ xAxisFields: [lon], yAxisFields: [lat], globalChartType: 'map' });

    expect(Object.keys(controller.getCommitted()).sort()).toEqual(['latitude@map-r0-c0', 'longitude@map-r0-c0']);

    rerender({ xAxisFields: [price], yAxisFields: [lat], globalChartType: 'map' });

    expect(Object.keys(controller.getCommitted())).toEqual(['latitude@map-r0-c0']);
  });

  test('switching away from a map drops its cell views; a plain view survives', () => {
    const { controller, rerender } = setup({ xAxisFields: [lon, price], yAxisFields: [lat], globalChartType: 'map' });

    rerender({ xAxisFields: [lon, price], yAxisFields: [lat], globalChartType: 'scatter' });

    expect(Object.keys(controller.getCommitted())).toEqual(['price']);
  });

  test('switching to a map drops plain views; its cell views stay', () => {
    const { controller, rerender } = setup({ xAxisFields: [lon, price], yAxisFields: [lat], globalChartType: 'scatter' });

    rerender({ xAxisFields: [lon, price], yAxisFields: [lat], globalChartType: 'map' });

    expect(Object.keys(controller.getCommitted()).sort()).toEqual(['latitude@map-r0-c0', 'longitude@map-r0-c0']);
  });
});
