// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field } from '../../types';
import { ChartGenerationContext } from '../types';
import { buildMapOptions, generateMapGrid, planMapFacets, mapBinNote, MAP_EMPTY_VIEW_NOTE, MAP_FACET_ZOOM_NOTE } from './mapChart';
import { applyChartViewport, getViewportAxes } from '../viewport/chartViewport';
import { getBasemapLines, loadBasemap } from '../../utils/mapBasemap';
import { loadCities } from '../../utils/mapCities';
import { latitudeToMapY, MAP_BIN_CENTRE_LON } from '../../utils/mapUtils';
import { createBinnedFieldDefinition } from '../../utils/binningUtils';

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

const forFrame = (opts: any, width: number, height: number) => opts.__forFrame(width, height);
const domainCorners = (projection: any) => projection.domain.geometry.coordinates;

describe('buildMapOptions before the basemap has loaded', () => {
  // Runs first in this file: nothing is loaded yet.
  test('draws the data, and asks for a redraw once outlines and city names have loaded', async () => {
    const framed = forFrame(buildMapOptions(baseInput()), 800, 600);
    expect(framed.marks.map((m: any) => m.type)).toEqual(['geo', 'dot']);
    expect(framed.marks[0].data.coordinates).toHaveLength(0);
    expect(framed.__redrawWhen).toBeInstanceOf(Promise);
    await framed.__redrawWhen;

    const redrawn = forFrame(buildMapOptions(baseInput()), 800, 600);
    expect(redrawn.marks.map((m: any) => m.type)).toEqual(['geo', 'text', 'dot']);
    expect(redrawn.__redrawWhen).toBeUndefined();
  });
});

describe('buildMapOptions', () => {
  beforeAll(() => Promise.all([loadBasemap('110m'), loadBasemap('50m'), loadCities()]));

  test('a Mercator map with data marks, and basemap and city names fitted to the frame', () => {
    const opts: any = buildMapOptions(baseInput());

    expect(opts.projection.type).toBe('mercator');
    expect(opts.margin).toBe(0);
    expect(opts.marks.map((m: any) => m.type)).toEqual(['dot']);
    expect(opts.marks[0].data).toHaveLength(SAMPLE_ROWS.length);
    expect(opts.__hideExternalAxes).toBe(true);

    const framed = forFrame(opts, 800, 600);
    expect(framed.projection.type).toBe('mercator');
    expect(framed.marks.map((m: any) => m.type)).toEqual(['geo', 'text', 'dot']);
    expect(framed.marks[0].data.type).toBe('MultiLineString');
    expect(framed.marks[1].data.map((c: { name: string }) => c.name)).toContain('Los Angeles');
    expect(framed.marks[1].opts.pointerEvents).toBe('none');
    expect(framed.marks[2]).toBe(opts.marks[0]);
  });

  test('the frame domain is the view widened to the frame aspect ratio', () => {
    const opts: any = buildMapOptions(baseInput());
    const [[lonMin, latMin], , [lonMax, latMax]] = domainCorners(opts.projection);

    for (const [width, height] of [[1200, 400], [400, 1200]]) {
      const [[fx0, fy0], , [fx1, fy1]] = domainCorners(forFrame(opts, width, height).projection);
      const aspect = (latitudeToMapY(fy1) - latitudeToMapY(fy0)) / (fx1 - fx0);
      expect(aspect).toBeCloseTo(height / width, 9);
      expect(fx0).toBeLessThanOrEqual(lonMin + 1e-9);
      expect(fx1).toBeGreaterThanOrEqual(lonMax - 1e-9);
      expect(fy0).toBeLessThanOrEqual(latMin + 1e-9);
      expect(fy1).toBeGreaterThanOrEqual(latMax - 1e-9);
    }
  });

  test('declares geo viewport axes in map space, keyed per cell, bounded by the world', () => {
    const opts: any = buildMapOptions({ ...baseInput(), plotId: 'map-r0-c1' });
    const axes = getViewportAxes(opts)!;
    const [[fx0, fy0], , [fx1, fy1]] = domainCorners(forFrame(opts, 800, 600).projection);

    expect(axes.x).toMatchObject({ column: 'longitude@map-r0-c1', extent: [-180, 180] });
    expect(axes.y).toMatchObject({ column: 'latitude@map-r0-c1', extent: [-180, 180] });
    // What the frame shows end to end, in map space.
    expect(axes.x!.geo!.drawn(800, 600)).toEqual({ min: expect.closeTo(fx0, 9), max: expect.closeTo(fx1, 9) });
    expect(axes.y!.geo!.drawn(800, 600)).toEqual({
      min: expect.closeTo(latitudeToMapY(fy0), 9),
      max: expect.closeTo(latitudeToMapY(fy1), 9),
    });
    expect(axes.x!.geo!.home(800, 600)).toEqual(axes.x!.geo!.drawn(800, 600));
  });

  test('shows message when no valid coordinates remain', () => {
    const opts = buildMapOptions({ ...baseInput(), data: [{ longitude: 999, latitude: 0 }] });
    const textMark = (opts.marks as any[])[0];
    expect(textMark.type).toBe('text');
    expect(textMark.opts.lineWidth).toBe(9);
    expect(textMark.data).toEqual(['No coordinates']);
    expect((opts as any).style?.overflow).toBe('hidden');
  });

  test('zoomed into an area without data: draws that view, pannable, with a note', () => {
    const opts: any = buildMapOptions({
      ...baseInput(),
      data: [],
      plotId: 'map',
      chartViewport: {
        'longitude@map': { min: -80, max: -70 },
        'latitude@map': { min: latitudeToMapY(38), max: latitudeToMapY(42) },
      },
    });
    const [[x0, , ], , [x1]] = domainCorners(opts.projection);
    expect([x0, x1]).toEqual([-80, -70]);
    expect(getViewportAxes(opts)?.x?.geo).toBeDefined();
    const texts = (opts.marks as any[]).filter((m) => m.type === 'text').flatMap((m) => m.data);
    expect(texts).toContain(MAP_EMPTY_VIEW_NOTE);
  });

  test('no data and no view: the message stays', () => {
    const opts = buildMapOptions({ ...baseInput(), data: [] });
    expect((opts.marks as any[])[0].data).toEqual(['No coordinates']);
  });

  test('drops points Mercator cannot place near the poles', () => {
    const opts = buildMapOptions({
      ...baseInput(),
      data: [...SAMPLE_ROWS, { longitude: 0, latitude: 89, city: 'Pole' }],
    });
    expect((opts.marks as any[])[0].data).toHaveLength(SAMPLE_ROWS.length);
  });

  test('the cell viewport sets the view; home stays the data fit', () => {
    const base = { ...baseInput(), plotId: 'map-r0-c0' };
    const home: any = buildMapOptions(base);
    const opts: any = buildMapOptions({
      ...base,
      chartViewport: {
        'longitude@map-r0-c0': { min: -80, max: -70 },
        'latitude@map-r0-c0': { min: latitudeToMapY(38), max: latitudeToMapY(42) },
      },
    });

    const [[x0, y0], , [x1, y1]] = domainCorners(opts.projection);
    expect([x0, y0, x1, y1]).toEqual([-80, expect.closeTo(38, 6), -70, expect.closeTo(42, 6)]);
    const geo = getViewportAxes(opts)!.x!.geo!;
    expect(geo.drawn(800, 600).min).toBeGreaterThan(-81);
    expect(geo.home(800, 600)).toEqual(getViewportAxes(home)!.x!.geo!.home(800, 600));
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

  test('a frame wider than the world is cut to it', () => {
    const opts: any = buildMapOptions({
      ...baseInput(),
      plotId: 'map',
      chartViewport: { 'longitude@map': { min: -180, max: 180 }, 'latitude@map': { min: -60, max: 60 } },
    });
    const [[x0, y0], , [x1, y1]] = domainCorners(forFrame(opts, 400, 1200).projection);
    expect([x0, x1]).toEqual([-180, 180]);
    expect(y0).toBeCloseTo(-85.0511, 3);
    expect(y1).toBeCloseTo(85.0511, 3);
  });

  test('draws only the basemap lines that can reach the frame', () => {
    const opts: any = buildMapOptions({
      ...baseInput(),
      plotId: 'map',
      chartViewport: {
        'longitude@map': { min: -10, max: 30 },
        'latitude@map': { min: latitudeToMapY(35), max: latitudeToMapY(60) },
      },
    });
    const drawn = forFrame(opts, 800, 600).marks[0].data.coordinates.length;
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

  test('draws binned lon/lat at the bin centres, keyed and labelled by the binned fields', () => {
    const binnedDim = (name: string): Field => ({
      id: `${name}-id`,
      columnName: name,
      type: 'dimension',
      flavour: 'discrete',
      dataType: 'float',
      is_virtual: true,
    });
    const context = {
      xFields: [binnedDim('lon_bin')],
      yFields: [binnedDim('lat_bin')],
      queryResult: {
        rows: [
          { lon_bin: 10, lat_bin: 50 },
          { lon_bin: null, lat_bin: null },
        ],
        columns: [],
        row_count: 2,
      },
      virtualColumns: [
        createBinnedFieldDefinition('longitude', 2, 'lon_bin'),
        createBinnedFieldDefinition('latitude', 1, 'lat_bin'),
      ],
      tooltipFields: [],
      labelFields: [],
    } as ChartGenerationContext;

    const options: any = generateMapGrid(context).plots[0].options;
    const dot = options.marks[0];
    expect(dot.opts.x).toBe(MAP_BIN_CENTRE_LON);
    expect(dot.data).toHaveLength(1);
    expect(dot.data[0][MAP_BIN_CENTRE_LON]).toBe(11);
    // Tooltips show the bin, as other binned charts do.
    expect(dot.opts.channels.lon_bin.value).toBe('lon_bin');
    expect(getViewportAxes(options)?.x?.column).toBe('lon_bin@map');
  });

  describe('bins from the map query', () => {
    const binnedContext = (rows: any[]) => ({
      xFields: [contDim('longitude')],
      yFields: [contDim('latitude')],
      queryResult: { rows, columns: [], row_count: rows.length },
      viewSpec: {
        mapBinning: { lonField: contDim('longitude'), latField: contDim('latitude'), width: 0.5 },
        panePartition: { rows: [], columns: [] },
      },
      tooltipFields: [],
      labelFields: [],
    } as unknown as ChartGenerationContext);

    test('draws the hidden bin columns at bin centres, keyed by the lon/lat fields, with a note', () => {
      const options: any = generateMapGrid(binnedContext([{ __map_bin_lon: 10, __map_bin_lat: 50 }])).plots[0].options;
      const dot = options.marks[0];
      expect(dot.opts.x).toBe(MAP_BIN_CENTRE_LON);
      expect(dot.data[0][MAP_BIN_CENTRE_LON]).toBe(10.25);
      expect(getViewportAxes(options)?.x?.column).toBe('longitude@map');
      const note = options.marks.find((m: any) => m.type === 'text');
      expect(note.data).toEqual(['Binned 0.5°']);
    });

    test('rows from before the switch to bins are drawn as points', () => {
      const options: any = generateMapGrid(binnedContext(SAMPLE_ROWS)).plots[0].options;
      expect(options.marks[0].opts.x).toBe('longitude');
      expect(options.marks.some((m: any) => m.type === 'text')).toBe(false);
    });
  });

  test('mapBinNote names the width, per axis when they differ', () => {
    expect(mapBinNote(0.30000000000000004, 0.30000000000000004)).toBe('Binned 0.3°');
    expect(mapBinNote(2, null)).toBe('Binned lon 2°');
    expect(mapBinNote(null, null)).toBeUndefined();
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
    const [[x0, y0], , [x1, y1]] = domainCorners((result.plots[0].options as any).projection);
    expect([x0, y0, x1, y1]).toEqual([-6, expect.closeTo(50, 6), 2, expect.closeTo(58, 6)]);
  });

  test('applyChartViewport fills geo bounds but leaves the projection domain alone', () => {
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

    expect(getViewportAxes(options)?.x?.bounds).toEqual({ min: -180, max: 180 });
    expect(JSON.stringify(options.projection.domain)).toBe(domainBefore);
    expect(options.x).toBeUndefined();
  });
});

describe('raster tiles', () => {
  const tiles = { url: 'https://t.example/{z}/{x}/{y}.png', attribution: '© Example', maxZoom: 19 };

  test('draw under the data instead of outlines and city names, with the attribution', () => {
    const framed = forFrame(buildMapOptions({ ...baseInput(), tiles }), 800, 600);
    expect(typeof framed.marks[0]).toBe('function');
    expect(framed.marks.map((m: any) => m.type ?? 'tiles')).toEqual(['tiles', 'dot', 'text']);
    expect(framed.marks[2].data).toEqual(['© Example']);
    expect(framed.__redrawWhen).toBeUndefined();
    const images = framed.marks[0]().querySelectorAll('image');
    expect(images.length).toBeGreaterThan(0);
    expect(images[0].getAttribute('href')).toMatch(/^https:\/\/t\.example\/\d+\/\d+\/\d+\.png$/);
  });

  test('are not drawn without a tile config', () => {
    const framed = forFrame(buildMapOptions({ ...baseInput(), tiles: null }), 800, 600);
    expect(framed.marks.some((m: any) => typeof m === 'function')).toBe(false);
  });
});

describe('zoomed facet cells', () => {
  beforeAll(() => Promise.all([loadBasemap('110m'), loadBasemap('50m'), loadCities()]));

  const noteTexts = (opts: any) => opts.marks.filter((m: any) => m.type === 'text').flatMap((m: any) => m.data);
  // A view far inside the home view of the sample (New York to Los Angeles).
  const zoomed = {
    'longitude@map': { min: -75, max: -73 },
    'latitude@map': { min: latitudeToMapY(40), max: latitudeToMapY(41.5) },
  };
  const build = (extra: object) => buildMapOptions({ ...baseInput(), plotId: 'map', ...extra });

  test('say a zoom does not refine the data, when zoomed in', () => {
    expect(noteTexts(build({ faceted: true, chartViewport: zoomed }))).toContain(MAP_FACET_ZOOM_NOTE);
  });

  test('are silent at the home view, and in a map that is not faceted', () => {
    expect(noteTexts(build({ faceted: true }))).not.toContain(MAP_FACET_ZOOM_NOTE);
    expect(noteTexts(build({ faceted: false, chartViewport: zoomed }))).not.toContain(MAP_FACET_ZOOM_NOTE);
  });
});

describe('a map faceted by a field filtered down to one value', () => {
  const facet: Field = { id: 'country-id', columnName: 'country', type: 'dimension', flavour: 'discrete', dataType: 'string' } as Field;
  const context = (rows: any[]) => ({
    xFields: [facet, contDim('longitude')],
    yFields: [contDim('latitude')],
    queryResult: { rows, columns: [], row_count: rows.length },
    tooltipFields: [],
    labelFields: [],
  } as unknown as ChartGenerationContext);
  const axisKeys = (rows: any[]) =>
    generateMapGrid(context(rows)).plots.map((plot) => getViewportAxes(plot.options)?.x?.column);

  test('is a plain map (key `longitude@map`) when one cell is left, so it zooms like one', () => {
    const rows = SAMPLE_ROWS.map((row) => ({ ...row, country: 'US' }));
    expect(axisKeys(rows)).toEqual(['longitude@map']);
  });

  test('keeps a key per cell while there are several', () => {
    const rows = [{ ...SAMPLE_ROWS[0], country: 'US' }, { ...SAMPLE_ROWS[1], country: 'CA' }];
    const keys = axisKeys(rows);
    expect(keys).toHaveLength(2);
    keys.forEach((key) => expect(key).not.toBe('longitude@map'));
  });

  test('planMapFacets leaves out the fields the map draws itself', () => {
    const rows = SAMPLE_ROWS.map((row) => ({ ...row, country: 'US' }));
    const plan = planMapFacets(context(rows));
    expect([...(plan?.rowFacetFields ?? []), ...(plan?.colFacetFields ?? [])].map((f) => f.columnName)).toEqual(['country']);
  });
});

test('a shape field gives a value the same symbol in every facet, as in the legend', () => {
  const dimension = (name: string) =>
    ({ id: name, columnName: name, type: 'dimension', flavour: 'discrete', dataType: 'string' }) as Field;
  const rows = [['US', 'port'], ['US', 'airport'], ['MX', 'port'], ['MX', 'station']].map(([country, kind], i) => ({
    country, kind, longitude: -100 + i, latitude: 30 + i,
  }));
  const result = generateMapGrid({
    xFields: [dimension('country'), contDim('longitude')],
    yFields: [contDim('latitude')],
    color: COLOR,
    shapeField: dimension('kind'),
    globalChartType: 'map',
    queryResult: { columns: [], rows, row_count: rows.length },
  } as unknown as ChartGenerationContext);

  const symbols = result.plots.flatMap((plot) => {
    const dots = (plot.options as any).marks.find((mark: any) => mark.type === 'dot');
    return dots.data.map((row: any) => [row.country, row.kind, dots.opts.symbol(row)].join(' '));
  });
  // "port" is the most frequent value; the others follow alphabetically.
  expect(symbols.sort()).toEqual(['MX port circle', 'MX station diamond', 'US airport square', 'US port circle']);
});
