// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { geoEqualEarth } from 'd3-geo';
import { getBasemapLines } from './mapBasemap';
import { computeProjectedAspectRatioForBounds, visibleGeoBounds } from './mapProjectionFit';
import { boundsToProjectionDomain } from './mapUtils';
import { MapViewBounds } from '../types';

describe('visibleGeoBounds (real d3-geo)', () => {
  const europe: MapViewBounds = [-10, 35, 30, 60];

  test('covers the view it was fitted to', () => {
    const visible = visibleGeoBounds(boundsToProjectionDomain(europe), computeProjectedAspectRatioForBounds(europe));
    expect(visible).not.toBeNull();
    const [lonMin, latMin, lonMax, latMax] = visible!;
    expect(lonMin).toBeLessThanOrEqual(europe[0]);
    expect(latMin).toBeLessThanOrEqual(europe[1]);
    expect(lonMax).toBeGreaterThanOrEqual(europe[2]);
    expect(latMax).toBeGreaterThanOrEqual(europe[3]);
    expect(lonMax - lonMin).toBeLessThan(90);
  });

  test('includes what a letterboxed frame shows beyond the view', () => {
    // A tall frame for a wide view: the latitude range grows well past the view.
    const wide: MapViewBounds = [-10, 45, 30, 50];
    const visible = visibleGeoBounds(boundsToProjectionDomain(wide), 1.5)!;
    expect(visible[3] - visible[1]).toBeGreaterThan(wide[3] - wide[1] + 10);
  });

  test('a whole-globe frame covers the whole world', () => {
    const visible = visibleGeoBounds({ type: 'Sphere' }, 0.5)!;
    expect(visible[0]).toBeLessThanOrEqual(-180);
    expect(visible[2]).toBeGreaterThanOrEqual(180);
    expect(visible[1]).toBeLessThanOrEqual(-90);
    expect(visible[3]).toBeGreaterThanOrEqual(90);
  });

  test('returns null without a usable frame ratio', () => {
    expect(visibleGeoBounds(boundsToProjectionDomain(europe), 0)).toBeNull();
  });
});

describe('culling the basemap to the visible bounds', () => {
  const cases: Array<[string, MapViewBounds, number | null]> = [
    ['Europe', [-10, 35, 30, 60], null],
    ['USA', [-125, 25, -65, 50], null],
    ['Fiji at the antimeridian', [175, -22, 180, -15], null],
    ['a wide view in a tall frame', [0, 45, 20, 50], 1.4],
  ];

  test.each(cases)('keeps every vertex inside the frame: %s', (_name, view, forcedRatio) => {
    const domain = boundsToProjectionDomain(view);
    const ratio = forcedRatio ?? computeProjectedAspectRatioForBounds(view);
    const width = 1000;
    const height = width * ratio;
    const projection = geoEqualEarth().fitExtent([[0, 0], [width, height]], domain);
    const verticesInFrame = (lines: { coordinates: number[][][] }) => {
      let count = 0;
      for (const line of lines.coordinates) {
        for (const point of line) {
          const p = projection(point as [number, number]);
          if (p && p[0] >= 0 && p[0] <= width && p[1] >= 0 && p[1] <= height) count += 1;
        }
      }
      return count;
    };

    const all = getBasemapLines(view, null);
    const culled = getBasemapLines(view, visibleGeoBounds(domain, ratio));
    expect(culled.coordinates.length).toBeLessThan(all.coordinates.length);
    expect(verticesInFrame(culled)).toBe(verticesInFrame(all));
  });
});
