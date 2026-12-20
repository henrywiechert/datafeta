import { act, renderHook } from '@testing-library/react';
import { createViewportController } from '../../ChartGrid/viewport/viewportController';
import { latitudeToMapY } from '../../../../utils/mapUtils';
import type { Field } from '../../../../types';
import { useMapViewBinning } from './useMapViewBinning';

const dim = (columnName: string): Field => ({
  id: columnName, columnName, type: 'dimension', flavour: 'continuous', dataType: 'float',
});
const binning = { lonField: dim('lon'), latField: dim('lat'), width: null };

describe('useMapViewBinning', () => {
  const zoomTo = (controller: ReturnType<typeof createViewportController>, lon: [number, number], lat: [number, number]) =>
    act(() => {
      controller.set({
        'lon@map': { min: lon[0], max: lon[1] },
        'lat@map': { min: latitudeToMapY(lat[0]), max: latitudeToMapY(lat[1]) },
      });
      controller.flush();
    });

  it('follows committed zooms of a single-cell map and drops back at home', () => {
    const controller = createViewportController();
    const { result } = renderHook(() =>
      useMapViewBinning({ viewportController: controller, binning, homeWidth: 1, faceted: false }),
    );
    expect(result.current).toBeNull();

    zoomTo(controller, [0, 4], [50, 52]);
    expect(result.current?.width).toBe(0.1);
    const first = result.current;

    zoomTo(controller, [0.5, 4.5], [50.2, 52.2]);
    expect(result.current).toBe(first); // same width, inside the region: no new query

    act(() => controller.clear());
    expect(result.current).toBeNull();
  });

  it('does not follow the zoom with facets or without an automatic home width', () => {
    const controller = createViewportController();
    const faceted = renderHook(() =>
      useMapViewBinning({ viewportController: controller, binning, homeWidth: 1, faceted: true }),
    );
    const fixed = renderHook(() =>
      useMapViewBinning({ viewportController: controller, binning, homeWidth: null, faceted: false }),
    );
    zoomTo(controller, [0, 4], [50, 52]);
    expect(faceted.result.current).toBeNull();
    expect(fixed.result.current).toBeNull();
  });
});
