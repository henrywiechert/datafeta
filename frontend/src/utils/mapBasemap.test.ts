// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { BASEMAP_FINE_MAX_SPAN_DEG, getBasemapLines, pickBasemapDetail } from './mapBasemap';
import { MapViewBounds } from '../types';

const WORLD: MapViewBounds = [-180, -90, 180, 90];
const EUROPE: MapViewBounds = [-10, 35, 30, 60];

const countPoints = (lines: { coordinates: number[][][] }) =>
  lines.coordinates.reduce((sum, line) => sum + line.length, 0);

describe('mapBasemap', () => {
  test('wide views use the coarse topology, regional views the fine one', () => {
    expect(pickBasemapDetail(WORLD)).toBe('110m');
    expect(pickBasemapDetail([0, 0, BASEMAP_FINE_MAX_SPAN_DEG + 1, 10])).toBe('110m');
    expect(pickBasemapDetail(EUROPE)).toBe('50m');
  });

  test('keeps every line when the visible region is unknown', () => {
    const all = getBasemapLines(WORLD, null);
    expect(all.type).toBe('MultiLineString');
    expect(all.coordinates.length).toBeGreaterThan(100);
  });

  test('a regional view only returns lines that can reach the visible region', () => {
    const all = getBasemapLines(EUROPE, null);
    const culled = getBasemapLines(EUROPE, EUROPE);
    expect(culled.coordinates.length).toBeGreaterThan(0);
    expect(countPoints(culled)).toBeLessThan(countPoints(all) / 2);
    for (const line of culled.coordinates) {
      const lons = line.map(([lon]) => lon);
      const lats = line.map(([, lat]) => lat);
      expect(Math.max(...lons)).toBeGreaterThanOrEqual(EUROPE[0]);
      expect(Math.min(...lons)).toBeLessThanOrEqual(EUROPE[2]);
      expect(Math.max(...lats)).toBeGreaterThanOrEqual(EUROPE[1]);
      expect(Math.min(...lats)).toBeLessThanOrEqual(EUROPE[3]);
    }
  });

  test('does not draw the topology cut along the antimeridian', () => {
    const { coordinates } = getBasemapLines(WORLD, null);
    const seam = coordinates.filter((line) => line.every(([lon]) => Math.abs(Math.abs(lon) - 180) < 1e-6));
    expect(seam).toHaveLength(0);
  });
});
