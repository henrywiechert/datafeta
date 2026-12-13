// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field } from '../../types';
import { ChartGenerationContext } from '../types';
import { buildMapOptions, generateMapGrid } from './mapChart';
import { applyChartViewport, getViewportAxes } from '../viewport/chartViewport';
import { getBasemapLines } from '../../utils/mapBasemap';
import { latitudeToMapY } from '../../utils/mapUtils';

jest.mock('@observablehq/plot', () => ({
  geo: (data: any, opts: any) => ({ type: 'geo', data, opts }),
  dot: (data: any[], opts: any) => ({ type: 'dot', data, opts }),
  text: (data: any[], opts: any) => ({ type: 'text', data, opts }),
}));

function contDim(name: string): Field {
  return {
    id: `${name}-id`,
    columnName: name,
    type: 'dimension',
    flavour: 'continuous',
    dataType: 'float',
  } as Field;
}

const SAMPLE_ROWS = [
  { longitude: -74.006, latitude: 40.7128, city: 'NYC' },
  { longitude: -118.2437, latitude: 34.0522, city: 'LA' },
];

const COLOR = { field: null, scheme: '', bias: 0, reversed: false, manual: '' };

const baseInput = () => ({
  data: SAMPLE_ROWS,
  lonField: contDim('longitude'),
  latField: contDim('latitude'),
  color: COLOR,
});

describe('buildMapOptions', () => {
  test('uses a Mercator projection with geo outline and dot marks for valid coordinates', () => {
    const opts = buildMapOptions(baseInput());

    expect((opts.projection as any)?.type).toBe('mercator');
    expect((opts.projection as any)?.domain?.geometry?.type).toBe('MultiPoint');
    expect(opts.margin).toBe(0);
    const marks = opts.marks as any[];
    expect(marks.map((m) => m.type)).toEqual(['geo', 'text', 'dot']);
    expect(marks[0].data.type).toBe('MultiLineString');
    expect(marks[1].data.map((c: { name: string }) => c.name)).toContain('New York');
    expect(marks[1].opts.pointerEvents).toBe('none');
    expect(marks[2].data).toHaveLength(SAMPLE_ROWS.length);
    expect(opts.caption).toBeUndefined();
    expect((opts as any).__mapAspectRatio).toBeGreaterThan(0);
    expect((opts as any).__hideExternalAxes).toBe(true);
  });

  test('declares geo viewport axes in map space, keyed per cell, bounded by the world', () => {
    const opts = buildMapOptions({ ...baseInput(), plotId: 'map-r0-c1' });
    const axes = getViewportAxes(opts)!;
    const coords = (opts.projection as any).domain.geometry.coordinates;
    const [lonMin, latMin] = coords[0];
    const [lonMax, latMax] = coords[2];

    expect(axes.x).toMatchObject({ column: 'longitude@map-r0-c1', extent: [-180, 180] });
    expect(axes.y).toMatchObject({ column: 'latitude@map-r0-c1', extent: [-180, 180] });
    expect(axes.x!.geo!.home).toEqual({ min: lonMin, max: lonMax });
    expect(axes.y!.geo!.home).toEqual({ min: latitudeToMapY(latMin), max: latitudeToMapY(latMax) });
    expect(axes.x!.geo!.rendered).toEqual(axes.x!.geo!.home);
  });

  test('the axis ranges are exact: the view fills the frame it is fitted to', () => {
    const opts = buildMapOptions(baseInput());
    const geo = getViewportAxes(opts)!.x!.geo!;
    const aspect = (opts as any).__mapAspectRatio;
    const [x0, x1] = geo.svgRange(800, 800 * aspect)!;
    expect(x0).toBeCloseTo(0, 6);
    expect(x1).toBeCloseTo(800, 6);
  });

  test('shows message when no valid coordinates remain', () => {
    const opts = buildMapOptions({ ...baseInput(), data: [{ longitude: 999, latitude: 0 }] });
    const textMark = (opts.marks as any[])[0];
    expect(textMark.type).toBe('text');
    expect(textMark.opts.lineWidth).toBe(9);
    expect(textMark.data).toEqual(['No coordinates']);
    expect((opts as any).style?.overflow).toBe('hidden');
  });

  test('drops points Mercator cannot place near the poles', () => {
    const opts = buildMapOptions({
      ...baseInput(),
      data: [...SAMPLE_ROWS, { longitude: 0, latitude: 89, city: 'Pole' }],
    });
    expect((opts.marks as any[])[2].data).toHaveLength(SAMPLE_ROWS.length);
  });

  test('the cell viewport narrows the projection domain and keeps the home aspect ratio', () => {
    const base = { ...baseInput(), plotId: 'map-r0-c0' };
    const home = buildMapOptions(base);
    const opts = buildMapOptions({
      ...base,
      chartViewport: {
        'longitude@map-r0-c0': { min: -80, max: -70 },
        'latitude@map-r0-c0': { min: latitudeToMapY(38), max: latitudeToMapY(42) },
      },
    });

    const coords = (opts.projection as any)?.domain?.geometry?.coordinates;
    expect(coords[0][0]).toBeCloseTo(-80, 6);
    expect(coords[0][1]).toBeCloseTo(38, 6);
    expect(coords[2][0]).toBeCloseTo(-70, 6);
    expect(coords[2][1]).toBeCloseTo(42, 6);
    expect((opts as any).__mapAspectRatio).toBe((home as any).__mapAspectRatio);
    expect(getViewportAxes(opts)!.x!.geo!.rendered).toEqual({ min: -80, max: -70 });
    expect(getViewportAxes(opts)!.x!.geo!.home).toEqual(getViewportAxes(home)!.x!.geo!.home);
  });

  test('can zoom out beyond the data, up to the world', () => {
    const opts = buildMapOptions({
      ...baseInput(),
      plotId: 'map-r0-c0',
      chartViewport: {
        'longitude@map-r0-c1': { min: -6, max: 2 },
        'longitude@map-r0-c0': { min: -400, max: 400 },
        'latitude@map-r0-c0': { min: -400, max: 400 },
      },
    });
    const coords = (opts.projection as any)?.domain?.geometry?.coordinates;
    expect(coords[0][0]).toBe(-180);
    expect(coords[2][0]).toBe(180);
    expect(coords[0][1]).toBeCloseTo(-85.0511, 3);
    expect(coords[2][1]).toBeCloseTo(85.0511, 3);
  });

  test('ignores viewport entries of other cells', () => {
    const home = buildMapOptions({ ...baseInput(), plotId: 'map-r0-c0' });
    const opts = buildMapOptions({
      ...baseInput(),
      plotId: 'map-r0-c0',
      chartViewport: { 'longitude@map-r0-c1': { min: -6, max: 2 } },
    });
    expect((opts.projection as any).domain).toEqual((home.projection as any).domain);
  });

  test('draws only the basemap lines that can reach the visible region', () => {
    const worldRows = [
      { longitude: -170, latitude: -60 },
      { longitude: 170, latitude: 70 },
    ];
    const opts = buildMapOptions({
      ...baseInput(),
      data: worldRows,
      plotId: 'map-r0-c0',
      chartViewport: {
        'longitude@map-r0-c0': { min: -10, max: 30 },
        'latitude@map-r0-c0': { min: latitudeToMapY(35), max: latitudeToMapY(60) },
      },
    });
    const drawn = (opts.marks as any[])[0].data.coordinates.length;
    const all = getBasemapLines([-10, 35, 30, 60], null).coordinates.length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(all / 4);
  });
});

describe('generateMapGrid', () => {
  test('returns message chart when axes are not geo-capable', () => {
    const context = {
      xFields: [],
      yFields: [contDim('latitude')],
      queryResult: { rows: SAMPLE_ROWS, columns: [], row_count: 2 },
    } as ChartGenerationContext;
    const result = generateMapGrid(context);
    expect(result.plots[0].id).toBe('map-message');
  });

  test('renders a single map cell for lon/lat axes', () => {
    const context = {
      xFields: [contDim('longitude')],
      yFields: [contDim('latitude')],
      queryResult: { rows: SAMPLE_ROWS, columns: [], row_count: 2 },
      tooltipFields: [],
      labelFields: [],
    } as ChartGenerationContext;
    const result = generateMapGrid(context);
    expect(result.plots[0].id).toBe('map');
    expect(result.layout.columnSizes).toEqual(['fr']);
    expect(result.layout.rowSizes).toEqual(['fr']);
    expect(getViewportAxes(result.plots[0].options)?.x?.column).toBe('longitude@map');
  });

  test('applies the chart viewport of its cell to the projection domain', () => {
    const context = {
      xFields: [contDim('longitude')],
      yFields: [contDim('latitude')],
      queryResult: { rows: SAMPLE_ROWS, columns: [], row_count: 2 },
      tooltipFields: [],
      labelFields: [],
      chartViewport: {
        'longitude@map': { min: -6, max: 2 },
        'latitude@map': { min: latitudeToMapY(50), max: latitudeToMapY(58) },
      },
    } as ChartGenerationContext;
    const result = generateMapGrid(context);
    const coords = (result.plots[0].options as any).projection.domain.geometry.coordinates;
    expect(coords[0][0]).toBeCloseTo(-6, 6);
    expect(coords[0][1]).toBeCloseTo(50, 6);
    expect(coords[2][0]).toBeCloseTo(2, 6);
    expect(coords[2][1]).toBeCloseTo(58, 6);
  });

  test('applyChartViewport fills geo bounds and home but leaves the projection domain alone', () => {
    const context = {
      xFields: [contDim('longitude')],
      yFields: [contDim('latitude')],
      queryResult: { rows: SAMPLE_ROWS, columns: [], row_count: 2 },
      tooltipFields: [],
      labelFields: [],
    } as ChartGenerationContext;
    const result = generateMapGrid(context);
    const options = result.plots[0].options as any;
    const domainBefore = JSON.stringify(options.projection.domain);
    applyChartViewport(result.plots, { 'longitude@map': { min: -6, max: 2 } });

    const x = getViewportAxes(options)?.x;
    expect(x?.bounds).toEqual({ min: -180, max: 180 });
    expect(x?.natural).toEqual(x?.geo?.home);
    expect(JSON.stringify(options.projection.domain)).toBe(domainBefore);
    expect(options.x).toBeUndefined();
  });
});
