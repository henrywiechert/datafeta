// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { computeProjectedAspectRatioForBounds, projectedViewAxisRange, visibleGeoBounds } from './mapProjectionFit';
import { getBasemapLines } from './mapBasemap';
import { latitudeToMapY } from './mapUtils';
import { MapViewBounds } from '../types';

const EUROPE: MapViewBounds = [-10, 35, 30, 60];

/** Plot's Mercator fit of `view` into width×height (checked against Plot's own output). */
function project(view: MapViewBounds, width: number, height: number) {
  const dx = view[2] - view[0];
  const dy = latitudeToMapY(view[3]) - latitudeToMapY(view[1]);
  const scale = Math.min(width / dx, height / dy);
  const cx = (view[0] + view[2]) / 2;
  const cy = (latitudeToMapY(view[1]) + latitudeToMapY(view[3])) / 2;
  return ([lon, lat]: number[]): [number, number] => [
    width / 2 + scale * (lon - cx),
    height / 2 - scale * (latitudeToMapY(lat) - cy),
  ];
}

describe('computeProjectedAspectRatioForBounds', () => {
  test('is the height÷width of the bbox on the Mercator map', () => {
    const expected = (latitudeToMapY(60) - latitudeToMapY(35)) / 40;
    expect(computeProjectedAspectRatioForBounds(EUROPE)).toBeCloseTo(expected, 8);
  });

  test('is clamped for extreme bboxes', () => {
    expect(computeProjectedAspectRatioForBounds([0, 10, 120, 10.5])).toBe(0.2);
    expect(computeProjectedAspectRatioForBounds([0, -80, 5, 80])).toBe(5);
  });
});

describe('projectedViewAxisRange', () => {
  test('a view fills the frame whose aspect ratio it has', () => {
    const ratio = computeProjectedAspectRatioForBounds(EUROPE);
    const [x0, x1] = projectedViewAxisRange(EUROPE, 'x', 800, 800 * ratio)!;
    const [y0, y1] = projectedViewAxisRange(EUROPE, 'y', 800, 800 * ratio)!;
    expect([x0, x1]).toEqual([expect.closeTo(0, 6), expect.closeTo(800, 6)]);
    expect([y0, y1]).toEqual([expect.closeTo(800 * ratio, 6), expect.closeTo(0, 6)]);
  });

  test('matches the projection of the view corners, letterboxed in a taller frame', () => {
    const [x0, x1] = projectedViewAxisRange(EUROPE, 'x', 400, 700)!;
    const [y0, y1] = projectedViewAxisRange(EUROPE, 'y', 400, 700)!;
    const p = project(EUROPE, 400, 700);
    expect(x0).toBeCloseTo(p([-10, 47.5])[0], 8);
    expect(x1).toBeCloseTo(p([30, 47.5])[0], 8);
    expect(y0).toBeCloseTo(p([0, 35])[1], 8);
    expect(y1).toBeCloseTo(p([0, 60])[1], 8);
    expect(x0).toBe(0);
    expect(y1).toBeGreaterThan(0);
  });

  test('is linear in map space: the middle of the span is the middle of the range', () => {
    const [y0, y1] = projectedViewAxisRange(EUROPE, 'y', 800, 600)!;
    const midLat = (mapY: number) => (2 * Math.atan(Math.exp((mapY * Math.PI) / 180)) - Math.PI / 2) * (180 / Math.PI);
    const midMapY = (latitudeToMapY(35) + latitudeToMapY(60)) / 2;
    const p = project(EUROPE, 800, 600);
    expect(p([0, midLat(midMapY)])[1]).toBeCloseTo((y0 + y1) / 2, 6);
  });

  test('is null for an unsized plot or an empty view', () => {
    expect(projectedViewAxisRange(EUROPE, 'x', 0, 600)).toBeNull();
    expect(projectedViewAxisRange([1, 2, 1, 3], 'x', 800, 600)).toBeNull();
  });
});

describe('visibleGeoBounds', () => {
  test('is the view itself, plus a hair, when the frame has the view aspect ratio', () => {
    const visible = visibleGeoBounds(EUROPE, computeProjectedAspectRatioForBounds(EUROPE));
    expect(visible[0]).toBeLessThan(EUROPE[0]);
    expect(visible[0]).toBeGreaterThan(EUROPE[0] - 1);
    expect(visible[2]).toBeGreaterThan(EUROPE[2]);
    expect(visible[1]).toBeLessThan(EUROPE[1]);
    expect(visible[3]).toBeGreaterThan(EUROPE[3]);
  });

  test('grows along the letterboxed axis', () => {
    const wide: MapViewBounds = [-10, 45, 30, 50];
    const visible = visibleGeoBounds(wide, 1.5);
    expect(visible[3] - visible[1]).toBeGreaterThan(wide[3] - wide[1] + 10);
    expect(visible[0]).toBeCloseTo(wide[0], 0);
  });

  test('stays inside the Mercator world', () => {
    const [lonMin, latMin, lonMax, latMax] = visibleGeoBounds([-170, -80, 170, 80], 3);
    expect(lonMin).toBeGreaterThanOrEqual(-180);
    expect(lonMax).toBeLessThanOrEqual(180);
    expect(latMin).toBeGreaterThanOrEqual(-85.06);
    expect(latMax).toBeLessThanOrEqual(85.06);
  });
});

describe('culling the basemap to the visible bounds', () => {
  const cases: Array<[string, MapViewBounds, number | null]> = [
    ['Europe', EUROPE, null],
    ['USA', [-125, 25, -65, 50], null],
    ['Fiji at the antimeridian', [175, -22, 180, -15], null],
    ['a wide view in a tall frame', [0, 45, 20, 50], 1.4],
    ['a tall view in a wide frame', [10, -35, 20, 20], 0.4],
  ];

  test.each(cases)('keeps every vertex inside the frame: %s', (_name, view, forcedRatio) => {
    const ratio = forcedRatio ?? computeProjectedAspectRatioForBounds(view);
    const width = 1000;
    const height = width * ratio;
    const projection = project(view, width, height);
    const verticesInFrame = (lines: { coordinates: number[][][] }) => {
      let count = 0;
      for (const line of lines.coordinates) {
        for (const point of line) {
          const [x, y] = projection(point);
          if (x >= 0 && x <= width && y >= 0 && y <= height) count += 1;
        }
      }
      return count;
    };

    const all = getBasemapLines(view, null);
    const culled = getBasemapLines(view, visibleGeoBounds(view, ratio));
    expect(culled.coordinates.length).toBeLessThan(all.coordinates.length);
    expect(verticesInFrame(culled)).toBe(verticesInFrame(all));
  });
});
