// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { projectedViewAxisRange } from './mapProjectionFit';

const mockFitExtent = jest.fn();

jest.mock('d3-geo', () => ({
  geoEqualEarth: () => {
    const projection: any = ([lon, lat]: [number, number]): [number, number] => [400 + lon * 2, 300 - lat * 3];
    projection.fitExtent = (...args: unknown[]) => {
      mockFitExtent(...args);
      return projection;
    };
    projection.fitWidth = () => projection;
    return projection;
  },
  geoPath: () => ({
    bounds: () => [[0, 0], [100, 55]] as [[number, number], [number, number]],
  }),
}));

describe('projectedViewAxisRange', () => {
  const view: [number, number, number, number] = [-10, 40, 20, 60];
  const domain = { type: 'Sphere' };

  beforeEach(() => mockFitExtent.mockClear());

  test('fits the projection to the rendered domain in the plot frame', () => {
    projectedViewAxisRange(domain, view, 'x', 800, 600);
    expect(mockFitExtent).toHaveBeenCalledWith([[0, 0], [800, 600]], domain);
  });

  test('x spans the view longitudes at its middle latitude', () => {
    expect(projectedViewAxisRange(domain, view, 'x', 800, 600)).toEqual([380, 440]);
  });

  test('y runs from the min latitude (bottom) to the max latitude (top)', () => {
    expect(projectedViewAxisRange(domain, view, 'y', 800, 600)).toEqual([180, 120]);
  });

  test('returns null for an unsized plot', () => {
    expect(projectedViewAxisRange(domain, view, 'x', 0, 600)).toBeNull();
  });
});
