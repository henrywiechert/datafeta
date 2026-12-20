import type { Field } from '../../types';
import {
  MAP_BIN_LAT_COLUMN,
  MAP_BIN_LON_COLUMN,
  mapBinField,
  mapBinningFields,
  mapBinVirtualColumns,
  usesMapBinColumns,
  autoBinWidthForExtent,
  mapRegionFilters,
  mapRegionKey,
  nextMapViewBinning,
} from '../mapBinning';

const dim = (columnName: string, flavour: Field['flavour'] = 'continuous'): Field => ({
  id: columnName,
  columnName,
  type: 'dimension',
  flavour,
  dataType: 'float',
});

const base = { globalChartType: 'map' as const, xAxisFields: [dim('lon')], yAxisFields: [dim('lat')], aggregates: true };

describe('mapBinningFields', () => {
  it('picks continuous lon/lat of an aggregating map', () => {
    expect(mapBinningFields(base)).toEqual({ lonField: base.xAxisFields[0], latField: base.yAxisFields[0] });
  });
  it.each([
    ['not a map', { globalChartType: 'scatter' as const }],
    ['points chosen', { mapParams: { binning: 'points' as const, binWidth: null, basemap: 'tiles' as const } }],
    ['no aggregation', { aggregates: false }],
    ['discrete (user-binned) lon', { xAxisFields: [dim('lon_bin', 'discrete')] }],
  ])('is undefined: %s', (_name, patch) => {
    expect(mapBinningFields({ ...base, ...patch })).toBeUndefined();
  });
});

describe('bin columns', () => {
  const binning = { lonField: dim('lon'), latField: dim('lat'), width: 0.5 };
  it('defines both hidden columns once the width is known', () => {
    const cols = mapBinVirtualColumns(binning);
    expect(cols.map((c) => c.name)).toEqual([MAP_BIN_LON_COLUMN, MAP_BIN_LAT_COLUMN]);
    expect(cols[0].expression).toBe('FLOOR("lon" / 0.5) * 0.5');
    expect(mapBinVirtualColumns({ ...binning, width: null })).toEqual([]);
  });
  it('replaces the field but keeps its id', () => {
    const f = mapBinField('lon', binning.lonField);
    expect(f).toMatchObject({ id: 'lon', columnName: MAP_BIN_LON_COLUMN, flavour: 'discrete', is_virtual: true });
  });
  it('detects bin columns in a query', () => {
    expect(usesMapBinColumns(mapBinVirtualColumns(binning))).toBe(true);
    expect(usesMapBinColumns([])).toBe(false);
    expect(usesMapBinColumns(undefined)).toBe(false);
  });
});

describe('autoBinWidthForExtent', () => {
  it('rounds the step up to a nice number, at most 64 bins on the longer side', () => {
    expect(autoBinWidthForExtent(360, 170)).toBe(10); // 5.6 -> 10
    expect(autoBinWidthForExtent(2, 1)).toBe(0.05); // 0.03125 -> 0.05
  });
  it('is null without an extent', () => {
    expect(autoBinWidthForExtent(0, 0)).toBeNull();
    expect(autoBinWidthForExtent(NaN, 1)).toBeNull();
  });
});

describe('nextMapViewBinning (bin width following the zoom)', () => {
  // Home: the data spans 40°, so 1° bins.
  const home = 1;

  it('bins the whole data at home and when the view would not get finer bins', () => {
    expect(nextMapViewBinning(null, null, home)).toBeNull();
    expect(nextMapViewBinning(null, [-10, 35, 30, 60], home)).toBeNull(); // 40° view → 1°
    expect(nextMapViewBinning(null, [-100, 0, 100, 60], home)).toBeNull(); // zoomed out
    expect(nextMapViewBinning(null, [0, 50, 4, 52], null)).toBeNull(); // home width unknown
  });

  it('zoomed in: finer bins, a region of the view plus a margin, on bin edges', () => {
    const next = nextMapViewBinning(null, [0, 50, 4, 52], home)!; // 4° view → 0.1°
    expect(next.width).toBe(0.1);
    expect(next.region).toEqual([-1, 49.5, 5, 52.5]);
  });

  it('keeps its bins while the view stays inside the region at the same width', () => {
    const current = nextMapViewBinning(null, [0, 50, 4, 52], home)!;
    expect(nextMapViewBinning(current, [0.5, 50.2, 4.5, 52.2], home)).toBe(current);
    const panned = nextMapViewBinning(current, [2, 50, 6, 52], home)!;
    expect(panned).not.toBe(current);
    expect(panned.region[2]).toBeGreaterThanOrEqual(6);
    const zoomed = nextMapViewBinning(current, [1, 50.5, 2, 51], home)!;
    expect(zoomed.width).toBe(0.02);
  });

  it('stays inside the world', () => {
    const next = nextMapViewBinning(null, [-179, -80, -170, -75], 10)!;
    expect(next.region[0]).toBe(-180);
    expect(next.region[1]).toBeGreaterThanOrEqual(-90);
  });
});

describe('mapRegionFilters', () => {
  const binning = { lonField: dim('lon'), latField: dim('lat'), width: 0.1 };

  it('limits a zoomed-in query to its region, lower edges included', () => {
    expect(mapRegionFilters({ ...binning, region: [-1, 49.5, 5, 52.5] })).toEqual([
      { field: 'lon', operator: '>=', value: -1 },
      { field: 'lon', operator: '<', value: 5 },
      { field: 'lat', operator: '>=', value: 49.5 },
      { field: 'lat', operator: '<', value: 52.5 },
    ]);
  });

  it('adds nothing without a region, and leaves out edges at the world limits', () => {
    expect(mapRegionFilters(binning)).toEqual([]);
    expect(mapRegionFilters(undefined)).toEqual([]);
    expect(mapRegionFilters({ ...binning, region: [-180, -90, 5, 52.5] }).map((f) => f.operator)).toEqual(['<', '<']);
  });

  it('keys only a zoomed-in map', () => {
    expect(mapRegionKey(binning)).toBe('');
    expect(mapRegionKey({ ...binning, region: [-1, 49.5, 5, 52.5] })).not.toBe('');
  });
});

describe('buildViewSpec with a zoomed-in map', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { buildViewSpec } = require('../buildViewSpec');
  const input = {
    xAxisFields: [dim('lon')],
    yAxisFields: [dim('lat')],
    colorField: null,
    sizeField: { ...dim('id'), type: 'measure', aggregation: 'count', dataType: 'integer' } as Field,
    globalChartType: 'map' as const,
    mapAutoBinWidth: 1,
    mapViewBinning: { width: 0.1, region: [-1, 49.5, 5, 52.5] as [number, number, number, number] },
  };

  it('uses the view width and region for an automatic width', () => {
    expect(buildViewSpec(input).mapBinning).toMatchObject({ width: 0.1, region: [-1, 49.5, 5, 52.5] });
  });

  it('ignores the view for a fixed width', () => {
    const spec = buildViewSpec({ ...input, mapParams: { binning: 'auto', binWidth: 2 } });
    expect(spec.mapBinning.width).toBe(2);
    expect(spec.mapBinning.region).toBeUndefined();
  });
});

describe('points map region (buildViewSpec)', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { buildViewSpec } = require('../buildViewSpec');
  const input = { globalChartType: 'map' as const, xAxisFields: [dim('lon')], yAxisFields: [dim('lat')] };

  it('carries lon/lat of an unbinned map, without a region until zoomed in', () => {
    const spec = buildViewSpec(input);
    expect(spec.mapBinning).toBeUndefined();
    expect(spec.mapPoints).toMatchObject({ width: null });
    expect(mapRegionFilters(spec.mapPoints)).toEqual([]);
  });

  it('limits the query to the zoomed-in view', () => {
    const view = nextMapViewBinning(null, [0, 50, 4, 52], 10)!;
    const spec = buildViewSpec({ ...input, mapViewBinning: view });
    expect(spec.mapPoints.region).toEqual(view.region);
    expect(mapRegionFilters(spec.mapPoints).length).toBeGreaterThan(0);
    expect(mapRegionKey(spec.mapPoints)).not.toBe('');
  });

  it('is absent for other charts and binned maps', () => {
    expect(buildViewSpec({ ...input, globalChartType: 'scatter' }).mapPoints).toBeUndefined();
  });
});
