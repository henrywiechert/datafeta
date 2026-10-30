// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field } from '../../types';
import { ChartGenerationContext } from '../types';
import { buildMapOptions, generateMapGrid } from './mapChart';
import { applyChartViewport, getViewportAxes } from '../viewport/chartViewport';

jest.mock('d3-geo', () => ({
  geoEqualEarth: () => {
    const projection: any = ([lon, lat]: [number, number]): [number, number] => [400 + lon * 2, 300 - lat * 3];
    projection.fitExtent = () => projection;
    projection.fitWidth = () => projection;
    return projection;
  },
  geoPath: () => ({
    bounds: () => [[0, 0], [100, 55]] as [[number, number], [number, number]],
  }),
}));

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

describe('buildMapOptions', () => {
  test('uses projection with geo outline and dot marks for valid coordinates', () => {
    const opts = buildMapOptions({
      data: SAMPLE_ROWS,
      lonField: contDim('longitude'),
      latField: contDim('latitude'),
      color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
    });

    expect((opts.projection as any)?.type).toBe('equal-earth');
    expect((opts.projection as any)?.domain?.geometry?.type).toBe('MultiPoint');
    const marks = opts.marks as any[];
    expect(marks.map((m) => m.type)).toEqual(['geo', 'text', 'dot']);
    expect(marks[1].data.map((c: { name: string }) => c.name)).toContain('New York');
    expect(marks[1].opts.pointerEvents).toBe('none');
    expect(marks[2].data).toHaveLength(SAMPLE_ROWS.length);
    expect(opts.caption).toBeUndefined();
    expect((opts as any).__mapAspectRatio).toBeGreaterThan(0);
    expect((opts as any).__hideExternalAxes).toBe(true);
  });

  test('declares geo viewport axes keyed per cell, spanning the home bounds', () => {
    const opts = buildMapOptions({
      data: SAMPLE_ROWS,
      lonField: contDim('longitude'),
      latField: contDim('latitude'),
      color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
      plotId: 'map-r0-c1',
    });
    const axes = getViewportAxes(opts)!;
    const coords = (opts.projection as any).domain.geometry.coordinates;
    const [lonMin, latMin] = coords[0];
    const [lonMax, latMax] = coords[2];

    expect(axes.x).toMatchObject({ column: 'longitude@map-r0-c1', extent: [lonMin, lonMax] });
    expect(axes.y).toMatchObject({ column: 'latitude@map-r0-c1', extent: [latMin, latMax] });
    expect(axes.x!.geo!.rendered).toEqual({ min: lonMin, max: lonMax });
    expect(axes.x!.geo!.svgRange(800, 600)).toEqual([400 + lonMin * 2, 400 + lonMax * 2]);
  });

  test('world mode declares the full globe as pan/zoom bounds', () => {
    const opts = buildMapOptions({
      data: SAMPLE_ROWS,
      lonField: contDim('longitude'),
      latField: contDim('latitude'),
      color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
      extentMode: 'world',
    });
    const axes = getViewportAxes(opts)!;
    expect(axes.x!.extent).toEqual([-180, 180]);
    expect(axes.y!.extent).toEqual([-90, 90]);
  });

  test('shows message when no valid coordinates remain', () => {
    const opts = buildMapOptions({
      data: [{ longitude: 999, latitude: 0 }],
      lonField: contDim('longitude'),
      latField: contDim('latitude'),
      color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
    });
    const textMark = (opts.marks as any[])[0];
    expect(textMark.type).toBe('text');
    expect(textMark.opts.lineWidth).toBe(9);
    expect(textMark.data).toEqual(['No coordinates']);
    expect((opts as any).style?.overflow).toBe('hidden');
  });

  test('uses Sphere domain and world aspect ratio in world extent mode', () => {
    const opts = buildMapOptions({
      data: SAMPLE_ROWS,
      lonField: contDim('longitude'),
      latField: contDim('latitude'),
      color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
      extentMode: 'world',
    });

    expect((opts.projection as any)?.domain).toEqual({ type: 'Sphere' });
    expect((opts as any).__mapAspectRatio).toBeCloseTo(2.6347 / 5.4133, 4);
  });

  test('the cell viewport narrows the projection domain and keeps the home aspect ratio', () => {
    const base = {
      data: SAMPLE_ROWS,
      lonField: contDim('longitude'),
      latField: contDim('latitude'),
      color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
      extentMode: 'world' as const,
      plotId: 'map-r0-c0',
    };
    const home = buildMapOptions(base);
    const opts = buildMapOptions({
      ...base,
      chartViewport: {
        'longitude@map-r0-c0': { min: -6, max: 2 },
        'latitude@map-r0-c0': { min: 50, max: 58 },
      },
    });

    expect((opts.projection as any)?.domain?.geometry?.coordinates).toEqual([
      [-6, 50],
      [2, 50],
      [2, 58],
      [-6, 58],
    ]);
    expect((opts as any).__mapAspectRatio).toBe((home as any).__mapAspectRatio);
    expect(getViewportAxes(opts)!.x!.geo!.rendered).toEqual({ min: -6, max: 2 });
  });

  test('ignores viewport entries of other cells and clamps to home bounds', () => {
    const opts = buildMapOptions({
      data: SAMPLE_ROWS,
      lonField: contDim('longitude'),
      latField: contDim('latitude'),
      color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
      extentMode: 'world',
      plotId: 'map-r0-c0',
      chartViewport: {
        'longitude@map-r0-c1': { min: -6, max: 2 },
        'latitude@map-r0-c0': { min: 50, max: 120 },
      },
    });
    const coords = (opts.projection as any)?.domain?.geometry?.coordinates;
    expect(coords[0]).toEqual([-180, 50]);
    expect(coords[2]).toEqual([180, 90]);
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
      mapExtentMode: 'world',
      chartViewport: { 'longitude@map': { min: -6, max: 2 }, 'latitude@map': { min: 50, max: 58 } },
    } as ChartGenerationContext;
    const result = generateMapGrid(context);
    const domain = (result.plots[0].options as any).projection.domain;
    expect(domain.geometry?.coordinates).toEqual([
      [-6, 50],
      [2, 50],
      [2, 58],
      [-6, 58],
    ]);
  });

  test('applyChartViewport fills geo bounds but leaves the projection domain alone', () => {
    const context = {
      xFields: [contDim('longitude')],
      yFields: [contDim('latitude')],
      queryResult: { rows: SAMPLE_ROWS, columns: [], row_count: 2 },
      tooltipFields: [],
      labelFields: [],
      mapExtentMode: 'world',
    } as ChartGenerationContext;
    const result = generateMapGrid(context);
    const options = result.plots[0].options as any;
    applyChartViewport(result.plots, { 'longitude@map': { min: -6, max: 2 } });

    expect(getViewportAxes(options)?.x?.bounds).toEqual({ min: -180, max: 180 });
    expect(getViewportAxes(options)?.x?.natural).toEqual({ min: -180, max: 180 });
    expect(options.projection.domain).toEqual({ type: 'Sphere' });
    expect(options.x).toBeUndefined();
  });
});
