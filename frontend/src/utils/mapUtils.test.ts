// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, VirtualColumnDefinition } from '../types';
import { binWidthOf, createBinnedFieldDefinition } from './binningUtils';
import {
  boundsToProjectionDomain,
  centreMapBins,
  computeGeoBounds,
  filterValidGeoRows,
  MAP_BIN_CENTRE_LAT,
  MAP_BIN_CENTRE_LON,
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
  roundedGeoBounds,
  binStartsCentredIn,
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

  describe('binned lon/lat', () => {
    const binnedDim = (name: string): Field => ({
      id: `${name}-id`,
      columnName: name,
      type: 'dimension',
      flavour: 'discrete',
      dataType: 'float',
      is_virtual: true,
    });
    const virtualColumns: VirtualColumnDefinition[] = [
      createBinnedFieldDefinition('longitude', 2, 'lon_bin'),
      createBinnedFieldDefinition('latitude', 1, 'lat_bin'),
      { name: 'ratio', expression: 'a / b', output_type: 'numeric' },
    ];

    test('binWidthOf reads the bin width of a binned virtual column only', () => {
      expect(binWidthOf(binnedDim('lon_bin'), virtualColumns)).toBe(2);
      expect(binWidthOf(binnedDim('ratio'), virtualColumns)).toBeNull();
      expect(binWidthOf(contDim('longitude'), virtualColumns)).toBeNull();
      expect(binWidthOf(binnedDim('lon_bin'))).toBeNull();
    });

    test('pickMapAxisFields accepts binned (discrete) fields, other discrete numbers not', () => {
      const lon = binnedDim('lon_bin');
      const lat = binnedDim('lat_bin');
      expect(pickMapAxisFields([lon], [lat], virtualColumns)).toEqual({ lonField: lon, latField: lat });
      expect(pickMapAxisFields([lon], [lat])).toBeNull();
      expect(pickMapAxisFields([binnedDim('ratio')], [lat], virtualColumns)).toBeNull();
      expect(isMapAllowed([lon], [lat], virtualColumns)).toBe(true);
    });

    test('centreMapBins positions each row at its bin centre and keeps the bin value', () => {
      const rows = [{ lon_bin: 10, lat_bin: 50, n: 3 }];
      const centred = centreMapBins(rows, 'lon_bin', 'lat_bin', 2, 1);
      expect(centred.lonColumn).toBe(MAP_BIN_CENTRE_LON);
      expect(centred.latColumn).toBe(MAP_BIN_CENTRE_LAT);
      expect(centred.rows).toEqual([
        { lon_bin: 10, lat_bin: 50, n: 3, [MAP_BIN_CENTRE_LON]: 11, [MAP_BIN_CENTRE_LAT]: 50.5 },
      ]);
      // Only the binned axis moves.
      expect(centreMapBins(rows, 'lon_bin', 'lat_bin', 2, null).rows[0][MAP_BIN_CENTRE_LAT]).toBe(50);
    });

    test('centreMapBins leaves an unbinned map alone', () => {
      const rows = [{ lon: 1, lat: 2 }];
      expect(centreMapBins(rows, 'lon', 'lat', null, null)).toEqual({ rows, lonColumn: 'lon', latColumn: 'lat' });
    });

    test('the null bin is dropped, not centred near 0°, 0°', () => {
      const centred = centreMapBins([{ lon_bin: null, lat_bin: null }], 'lon_bin', 'lat_bin', 2, 1);
      expect(filterValidGeoRows(centred.rows, centred.lonColumn, centred.latColumn)).toEqual([]);
    });
  });

  test('filterValidGeoRows drops null and blank coordinates instead of drawing them at 0°, 0°', () => {
    const rows = [
      { lon: null, lat: null },
      { lon: '', lat: '' },
      { lon: undefined, lat: 5 },
      { lon: 0, lat: 0 },
    ];
    expect(filterValidGeoRows(rows, 'lon', 'lat')).toEqual([{ lon: 0, lat: 0 }]);
    expect(computeGeoBounds([{ lon: null, lat: null }], 'lon', 'lat')).toBeNull();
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
    // Cut to the world: a frame wider than the world only shows blank beyond ±180°.
    expect(mapSpaceToGeoBounds([-200, -400, 200, 400])).toEqual([-180, -MAP_MAX_LATITUDE, 180, MAP_MAX_LATITUDE]);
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

  test('a facet map cell is named by its facet values, not its position', () => {
    const region = { id: 'region', columnName: 'region', type: 'dimension', flavour: 'discrete' } as Field;
    const cell = (value: unknown) => ({ rowFacetFields: [region], colFacetFields: [], rowValues: [value], colValues: [] });
    const east = formatMapPlotId({ row: 0, col: 0 }, true, cell('East'));
    expect(formatMapPlotId({ row: 3, col: 0 }, true, cell('East'))).toBe(east);
    expect(formatMapPlotId({ row: 0, col: 0 }, true, cell('West'))).not.toBe(east);
    // No value can break the column@cell viewport key.
    expect(formatMapPlotId({ row: 0, col: 0 }, true, cell('a@b'))).not.toContain('@');
  });
});

describe('binStartsCentredIn', () => {
  it('gives the bin starts whose centres, where the dots are drawn, lie in the range', () => {
    // The bin that starts at 8 is drawn at 8.5; the ones at 7 and 9 are outside.
    expect(binStartsCentredIn(8.3, 8.7, 1)).toEqual({ min: 7.8, max: 8.2 });
    expect(binStartsCentredIn(8.41, 12.01, 0.1)).toEqual({ min: 8.36, max: 11.96 });
  });

  it('leaves the range of an unbinned column alone', () => {
    expect(binStartsCentredIn(8.3, 8.7, null)).toEqual({ min: 8.3, max: 8.7 });
  });
});

describe('roundedGeoBounds', () => {
  const rounded = (bounds: [number, number, number, number], resolution: number) =>
    roundedGeoBounds(geoBoundsToMapSpace(bounds), resolution);

  it('rounds outwards to what a pixel can tell apart', () => {
    expect(rounded([8.41729, 47.31234, 11.98765, 53.55011], 0.02)).toEqual([8.41, 47.31, 11.99, 53.56]);
    expect(rounded([-74.2, -33.9, 18.7, 40.1], 2)).toEqual([-75, -34, 19, 41]);
  });

  it('stays inside the world', () => {
    expect(rounded([-179.99, -85.0511, 179.99, 85.0511], 1)).toEqual([-180, -86, 180, 86]);
  });
});
