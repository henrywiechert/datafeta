// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field } from '../types';
import {
  boundsToProjectionDomain,
  computeGeoBounds,
  fitMapDimensions,
  isMapAllowed,
  isValidGeoCoordinate,
  formatMapPlotId,
  geoBoundsToMapSpace,
  isMappableCoordinate,
  latitudeToMapY,
  MAP_MAX_LATITUDE,
  mapSpaceToGeoBounds,
  mapYToLatitude,
  pickMapAxisFields,
  shouldWarnGeoScatter,
} from './mapUtils';

function contDim(name: string, axis?: 'x' | 'y'): Field {
  return {
    id: `${name}-id`,
    columnName: name,
    type: 'dimension',
    flavour: 'continuous',
    dataType: 'float',
    axis,
  };
}

describe('mapUtils', () => {
  test('pickMapAxisFields uses innermost continuous numeric dims', () => {
    const region = {
      id: 'region-id',
      columnName: 'region',
      type: 'dimension' as const,
      flavour: 'discrete' as const,
      dataType: 'string' as const,
    };
    const lon = contDim('longitude');
    const lat = contDim('latitude');
    expect(pickMapAxisFields([region, lon], [region, lat])).toEqual({ lonField: lon, latField: lat });
  });

  test('isMapAllowed rejects measure on both axes', () => {
    const lon = contDim('longitude');
    const lat = contDim('latitude');
    const revenue = {
      id: 'rev-id',
      columnName: 'revenue',
      type: 'measure' as const,
      flavour: 'continuous' as const,
      dataType: 'float' as const,
      aggregation: 'sum' as const,
    };
    expect(isMapAllowed([lon], [lat])).toBe(true);
    expect(isMapAllowed([lon, revenue], [lat, revenue])).toBe(false);
  });

  test('shouldWarnGeoScatter only when names look geo and chart type is not map', () => {
    const lon = contDim('longitude');
    const lat = contDim('latitude');
    expect(shouldWarnGeoScatter(null, [lon], [lat])).toBe(true);
    expect(shouldWarnGeoScatter('scatter', [lon], [lat])).toBe(true);
    expect(shouldWarnGeoScatter('map', [lon], [lat])).toBe(false);
    expect(shouldWarnGeoScatter(null, [contDim('x_value')], [contDim('y_value')])).toBe(false);
  });

  test('computeGeoBounds pads single-point facets', () => {
    const bounds = computeGeoBounds([{ lon: 10, lat: 20 }], 'lon', 'lat');
    expect(bounds).not.toBeNull();
    expect(bounds![0]).toBeLessThan(10);
    expect(bounds![2]).toBeGreaterThan(10);
    expect(bounds![1]).toBeLessThan(20);
    expect(bounds![3]).toBeGreaterThan(20);
  });

  test('boundsToProjectionDomain uses MultiPoint corners (Polygon breaks Plot domain fit)', () => {
    const domain = boundsToProjectionDomain([-6, 50, 2, 58]);
    expect(domain.geometry.type).toBe('MultiPoint');
    expect(domain.geometry.coordinates).toHaveLength(4);
  });

  test('boundsToProjectionDomain adds equator points when bounds span the equator', () => {
    const domain = boundsToProjectionDomain([-60, -30, 40, 20]);
    expect(domain.geometry.coordinates).toEqual([[-60, -30], [40, -30], [40, 20], [-60, 20]]);
  });

  test('fitMapDimensions preserves the aspect ratio and fills the limiting axis', () => {
    const wide = fitMapDimensions(800, 400, 0.5);
    expect(wide.width).toBe(800);
    expect(wide.height).toBe(400);

    const tall = fitMapDimensions(400, 800, 0.5);
    expect(tall.width).toBe(400);
    expect(tall.height).toBe(200);
  });

  test('isValidGeoCoordinate rejects out-of-range values', () => {
    expect(isValidGeoCoordinate(0, 0)).toBe(true);
    expect(isValidGeoCoordinate(181, 0)).toBe(false);
    expect(isValidGeoCoordinate(0, 91)).toBe(false);
    expect(isValidGeoCoordinate(Number.NaN, 0)).toBe(false);
  });

  test('Mercator y is symmetric, linear in degrees at the equator, and 180 at the world edge', () => {
    expect(latitudeToMapY(0)).toBeCloseTo(0, 10);
    expect(latitudeToMapY(MAP_MAX_LATITUDE)).toBeCloseTo(180, 6);
    expect(latitudeToMapY(-MAP_MAX_LATITUDE)).toBeCloseTo(-180, 6);
    expect(latitudeToMapY(0.01)).toBeCloseTo(0.01, 6);
    expect(latitudeToMapY(60)).toBeGreaterThan(60);
    expect(latitudeToMapY(90)).toBeCloseTo(180, 6);
  });

  test('latitude and map y round-trip, and map y is clamped to the world', () => {
    for (const lat of [-80, -33.3, 0, 12.5, 51.5, 84]) {
      expect(mapYToLatitude(latitudeToMapY(lat))).toBeCloseTo(lat, 8);
    }
    // Exactly the limit, not past it: a hair beyond makes Mercator project to infinity.
    expect(mapYToLatitude(500)).toBe(MAP_MAX_LATITUDE);
    expect(mapYToLatitude(-500)).toBe(-MAP_MAX_LATITUDE);
    const bounds: [number, number, number, number] = [-10, 35, 30, 60];
    const back = mapSpaceToGeoBounds(geoBoundsToMapSpace(bounds));
    back.forEach((v, i) => expect(v).toBeCloseTo(bounds[i], 8));
  });

  test('isMappableCoordinate excludes the poles Mercator cannot show', () => {
    expect(isMappableCoordinate(10, 85)).toBe(true);
    expect(isMappableCoordinate(10, 86)).toBe(false);
    expect(isMappableCoordinate(200, 0)).toBe(false);
  });

  test('formatMapPlotId matches facet grid id convention', () => {
    expect(formatMapPlotId({ row: 0, col: 0 }, false)).toBe('map');
    expect(formatMapPlotId({ row: 1, col: 2 }, true)).toBe('map-r1-c2');
  });
});
