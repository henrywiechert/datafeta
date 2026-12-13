// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { fitViewToFrame } from './mapProjectionFit';
import { getBasemapLines, loadBasemap } from './mapBasemap';
import { geoBoundsToMapSpace, latitudeToMapY, mapSpaceToGeoBounds, MapSpaceBounds } from './mapUtils';
import { MapViewBounds } from '../types';

const EUROPE = geoBoundsToMapSpace([-10, 35, 30, 60]);
const aspectOf = ([x0, y0, x1, y1]: MapSpaceBounds) => (y1 - y0) / (x1 - x0);

describe('fitViewToFrame', () => {
  test('widens the view around its centre to the frame aspect ratio', () => {
    const wide = fitViewToFrame(EUROPE, 0.3);
    expect(aspectOf(wide)).toBeCloseTo(0.3, 9);
    expect(wide[1]).toBeCloseTo(EUROPE[1], 9);
    expect(wide[3]).toBeCloseTo(EUROPE[3], 9);
    expect((wide[0] + wide[2]) / 2).toBeCloseTo((EUROPE[0] + EUROPE[2]) / 2, 9);

    const tall = fitViewToFrame(EUROPE, 2);
    expect(aspectOf(tall)).toBeCloseTo(2, 9);
    expect(tall[0]).toBeCloseTo(EUROPE[0], 9);
    expect(tall[2]).toBeCloseTo(EUROPE[2], 9);
  });

  test('moves the widened view back inside the world', () => {
    const nearPole: MapSpaceBounds = [0, 150, 20, 175];
    const [, y0, , y1] = fitViewToFrame(nearPole, 2);
    expect(y1).toBe(180);
    expect(y1 - y0).toBeCloseTo(40, 9);
  });

  test('centres an axis wider than the world on it', () => {
    const [x0, y0, x1, y1] = fitViewToFrame([-180, -60, 180, 60], 2);
    expect([x0, x1]).toEqual([-180, 180]);
    expect(y1 - y0).toBeCloseTo(720, 9);
    expect(y0 + y1).toBeCloseTo(0, 9);
  });

  test('returns the view for an unsized frame', () => {
    expect(fitViewToFrame(EUROPE, 0)).toEqual(EUROPE);
    expect(fitViewToFrame(EUROPE, Infinity)).toEqual(EUROPE);
  });
});

describe('culling the basemap to the frame', () => {
  beforeAll(() => Promise.all([loadBasemap('110m'), loadBasemap('50m')]));

  /** Plot's Mercator fit of a lon/lat bbox into width×height (checked against Plot's own output). */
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

  const cases: Array<[string, MapViewBounds, number]> = [
    ['Europe in a wide cell', [-10, 35, 30, 60], 0.4],
    ['USA in a tall cell', [-125, 25, -65, 50], 1.6],
    ['Fiji at the antimeridian', [175, -22, 180, -15], 0.6],
    ['southern Africa', [10, -36, 40, -15], 1],
  ];

  test.each(cases)('keeps every vertex inside the frame: %s', (_name, view, aspect) => {
    const frame = mapSpaceToGeoBounds(fitViewToFrame(geoBoundsToMapSpace(view), aspect));
    const width = 1000;
    const height = width * aspect;
    const projection = project(frame, width, height);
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

    const all = getBasemapLines(frame, null);
    const culled = getBasemapLines(frame, frame);
    expect(culled.coordinates.length).toBeLessThan(all.coordinates.length);
    expect(verticesInFrame(culled)).toBe(verticesInFrame(all));
  });
});
