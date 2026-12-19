// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field } from '../../types';
import { ChartGenerationContext } from '../types';
import { buildChoroplethOptions, CHOROPLETH_LOADING_NOTE, CHOROPLETH_SHAPES_MISSING_NOTE } from './mapChoropleth';
import { registerShapeSet, removeShapeSet } from '../../utils/mapShapeSets';
import { buildShapeSet, parseShapes } from '../../utils/shapeImport';
import { generateMapGrid } from './mapChart';
import { getViewportAxes } from '../viewport/chartViewport';
import { mapYToLatitude } from '../../utils/mapUtils';
import { pickMapRegionField } from '../../utils/mapUtils';

jest.mock('@observablehq/plot', () => ({
  geo: (data: any, opts: any) => ({ type: 'geo', data, opts }),
  dot: (data: any[], opts: any) => ({ type: 'dot', data, opts }),
  text: (data: any[], opts: any) => ({ type: 'text', data, opts }),
}));

const dim = (columnName: string, extra: Partial<Field> = {}): Field => ({
  id: `${columnName}-id`,
  columnName,
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
  ...extra,
});
const measure = (columnName: string): Field => ({
  id: `${columnName}-id`,
  columnName,
  type: 'measure',
  flavour: 'continuous',
  dataType: 'float',
  aggregation: 'sum',
});

const COLOR = { field: null, scheme: '', bias: 0, reversed: false, manual: '' };

/** Draws the cell's frame until its regions and shapes have loaded. */
async function drawSettled(options: any, width = 800, height = 600): Promise<any> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const frame = options.__forFrame(width, height);
    if (!frame.__redrawWhen) return frame;
    await frame.__redrawWhen;
  }
  throw new Error('still loading');
}

const geoMarks = (frame: any) => frame.marks.filter((mark: any) => mark.type === 'geo' && mark.opts.geometry);
const notes = (frame: any) => frame.marks.filter((mark: any) => mark.type === 'text').flatMap((mark: any) => mark.data);

describe('pickMapRegionField', () => {
  const year = dim('year', { dataType: 'integer' });
  const country = dim('Country');
  const product = dim('product');

  it('prefers a geographic name, wherever it is', () => {
    expect(pickMapRegionField([product], [country])).toBe(country);
    expect(pickMapRegionField([dim('state_name'), product], [])?.columnName).toBe('state_name');
    expect(pickMapRegionField([dim('isoCode')], [])?.columnName).toBe('isoCode');
  });

  it('else the innermost discrete field on X, then on Y', () => {
    expect(pickMapRegionField([product, dim('code')], [year])?.columnName).toBe('code');
    expect(pickMapRegionField([], [dim('code')])?.columnName).toBe('code');
  });

  it('uses the field the map setting names', () => {
    expect(pickMapRegionField([product], [country], 'product')).toBe(product);
    expect(pickMapRegionField([product], [country], 'gone')).toBe(country);
  });

  it('never picks continuous, float or date fields', () => {
    expect(pickMapRegionField([dim('country', { flavour: 'continuous' }), dim('lat', { dataType: 'float' })], [dim('day', { dataType: 'datetime' })])).toBeNull();
  });
});

describe('buildChoroplethOptions', () => {
  const region = dim('country');
  const rows = [
    { country: 'Germany', 'SUM(pop)': 83 },
    { country: 'FRA', 'SUM(pop)': 68 },
    { country: 'Narnia', 'SUM(pop)': 1 },
    { country: 'DE', 'SUM(pop)': 5 },
  ];
  const build = (extra: any = {}) =>
    buildChoroplethOptions({ rows, allRows: rows, regionField: region, color: COLOR, tiles: null, ...extra });

  it('draws a loading note while the regions load, then fills them', async () => {
    const options: any = build();
    const first = options.__forFrame(800, 600);
    expect(first.__redrawWhen).toBeInstanceOf(Promise);
    expect(notes(first)).toContain(CHOROPLETH_LOADING_NOTE);

    const frame = await drawSettled(options);
    const [fills] = geoMarks(frame);
    expect(fills.data.map((item: any) => item.region.id)).toEqual(['Germany', 'France']);
    // The tooltip resolves shapes by index into the same array.
    expect(options.__customTooltip.data).toBe(fills.data);
  });

  it('notes values without a region and further rows of a shown region, listing them on hover', async () => {
    const frame = await drawSettled(build());
    const note = frame.marks.find((mark: any) => mark.type === 'text' && String(mark.data[0]).startsWith('country:'));
    expect(note.data[0]).toBe('country: 1 not matched · 1 more in a shown region');
    const title = note.opts.title();
    expect(title).toContain('Not matched as countries: Narnia');
    expect(title).toContain('DE (as Germany)');
  });

  it('opens on the matched regions', async () => {
    const options: any = build();
    await drawSettled(options);
    const axes = getViewportAxes(options)!;
    const x = axes.x!.geo!.home(800, 800);
    const y = axes.y!.geo!.home(800, 800);
    expect(x.min).toBeGreaterThan(-12);
    expect(x.max).toBeLessThan(25);
    expect(mapYToLatitude(y.min)).toBeGreaterThan(30);
    expect(mapYToLatitude(y.max)).toBeLessThan(65);
  });

  it('opens on the matched regions in the very first draw once the tables are loaded', async () => {
    await drawSettled(build()); // loads the tables
    const options: any = build(); // e.g. the colour field was added: a new chart, tables cached
    const first = options.__forFrame(800, 600);
    expect(first.__redrawWhen).toBeUndefined();
    const lons = first.projection.domain.geometry.coordinates.map((point: number[]) => point[0]);
    expect(Math.min(...lons)).toBeGreaterThan(-30);
    expect(Math.max(...lons)).toBeLessThan(40);
  });

  it('after a resize, the live view of a stored viewport is what the frame draws, so the preview does not squeeze it', async () => {
    // A viewport set in a square frame; the frame then becomes wide.
    const x = { min: 5, max: 15 };
    const y = { min: 60, max: 70 };
    const options: any = build({ plotId: 'map', chartViewport: { 'country@map:x': x, 'country@map:y': y } });
    await drawSettled(options, 1200, 600);
    const axes = getViewportAxes(options)!;
    for (const axis of ['x', 'y'] as const) {
      const fitted = axes[axis]!.geo!.fit!(1200, 600, x, y);
      const drawn = axes[axis]!.geo!.drawn(1200, 600);
      expect(fitted.min).toBeCloseTo(drawn.min);
      expect(fitted.max).toBeCloseTo(drawn.max);
    }
    // The stored x range alone is narrower than the wide frame shows.
    const wide = axes.x!.geo!.fit!(1200, 600, x, y);
    expect(wide.max - wide.min).toBeGreaterThan(x.max - x.min);
  });

  it('keys its view by the region column and cell', () => {
    const options: any = build({ plotId: 'map' });
    expect(getViewportAxes(options)?.x?.column).toBe('country@map:x');
    expect(getViewportAxes(options)?.y?.column).toBe('country@map:y');
  });

  it('colours by the colour field, and names the region in the tooltip when the value is a code', async () => {
    const pop = measure('pop');
    const options: any = build({ color: { ...COLOR, field: pop, scheme: 'blues' } });
    const [fills] = geoMarks(await drawSettled(options));
    const colours = fills.data.map((item: any) => fills.opts.fill(item));
    expect(new Set(colours).size).toBe(2);

    const france = fills.data.find((item: any) => item.region.id === 'France');
    const fields = options.__customTooltip.getFields(france);
    expect(fields.map((field: any) => [field.label, field.value])).toEqual(
      expect.arrayContaining([['country', 'FRA'], ['Region', 'France']]),
    );
  });

  it('leaves out shapes that cannot reach the frame', async () => {
    const options: any = build({
      plotId: 'map',
      chartViewport: { 'country@map:x': { min: -170, max: -60 }, 'country@map:y': { min: 0, max: 80 } },
    });
    const [fills] = geoMarks(await drawSettled(options));
    expect(fills.data.filter(fills.opts.filter)).toHaveLength(0);
  });

  it('matches states when the values are states', async () => {
    const states = [{ st: 'California' }, { st: 'Nevada' }, { st: 'Oregon' }];
    const options: any = buildChoroplethOptions({ rows: states, allRows: states, regionField: dim('st'), color: COLOR, tiles: null });
    const [fills] = geoMarks(await drawSettled(options));
    expect(fills.data.map((item: any) => item.region.id)).toEqual(['US-CA', 'US-NV', 'US-OR']);
  });
});

describe('buildChoroplethOptions with own shapes', () => {
  const square = (lon: number, lat: number) => [[lon, lat], [lon + 1, lat], [lon + 1, lat + 1], [lon, lat + 1], [lon, lat]];
  const feature = (code: string, lon: number, lat: number) => ({
    type: 'Feature', properties: { code, name: `Area ${code}` }, geometry: { type: 'Polygon', coordinates: [square(lon, lat)] },
  });
  const set = buildShapeSet(
    parseShapes(JSON.stringify({ type: 'FeatureCollection', features: [feature('A1', 10, 50), feature('B2', 12, 50), feature('C3', 14, 50)] })),
    { name: 'Sales areas', source: 'Sales dept', codeProperty: 'code', nameProperty: 'name' },
  );
  const rows = [{ area: 'A1', 'SUM(x)': 1 }, { area: 'B2', 'SUM(x)': 2 }, { area: 'Z9', 'SUM(x)': 3 }];
  const build = (extra: any = {}) =>
    buildChoroplethOptions({
      rows, allRows: rows, regionField: dim('area'), color: COLOR, tiles: null,
      regionSetting: 'custom', shapeSetId: set.id, ...extra,
    });

  beforeEach(() => registerShapeSet(set));
  afterEach(() => removeShapeSet(set.id));

  it('fills the matched regions, draws all of the set\'s borders, credits the source, and notes what did not match', async () => {
    const frame = await drawSettled(build());
    const [fills] = geoMarks(frame);
    expect(fills.data.map((item: any) => item.region.id)).toEqual(['A1', 'B2']);

    const borders = frame.marks.find((mark: any) => mark.type === 'geo' && !mark.opts.geometry && mark.data.length === 3);
    expect(borders.opts.fill).toBe('none');
    expect(notes(frame)).toContain('Sales dept');
    const note = frame.marks.find((mark: any) => mark.type === 'text' && String(mark.data[0]).startsWith('area:'));
    expect(note.data[0]).toBe('area: 1 not matched');
    expect(note.opts.title()).toContain('Not matched as regions of "Sales areas": Z9');
  });

  it('opens on the matched regions', async () => {
    const options: any = build();
    await drawSettled(options);
    const x = getViewportAxes(options)!.x!.geo!.home(800, 800);
    expect(x.min).toBeGreaterThan(8);
    expect(x.max).toBeLessThan(15);
  });

  it('says so, and draws no fills, when the set is not loaded', async () => {
    removeShapeSet(set.id);
    const options: any = build();
    const frame = options.__forFrame(800, 600);
    expect(notes(frame)).toContain(CHOROPLETH_SHAPES_MISSING_NOTE);
    expect(geoMarks(frame)).toHaveLength(0);
    expect(frame.__redrawWhen).toBeUndefined();
  });
});

describe('generateMapGrid with a region field', () => {
  const rows = [
    { country: 'Germany', year: 2020 },
    { country: 'France', year: 2020 },
    { country: 'Germany', year: 2021 },
  ];

  it('draws a choropleth when there is no lon/lat pair', () => {
    const result = generateMapGrid({
      xFields: [dim('country')],
      yFields: [],
      queryResult: { rows, columns: [], row_count: rows.length },
      tooltipFields: [],
      labelFields: [],
    } as unknown as ChartGenerationContext);
    expect(result.plots).toHaveLength(1);
    expect(getViewportAxes(result.plots[0].options)?.x?.column).toBe('country@map:x');
  });

  it('other discrete fields facet it; the region field does not', () => {
    const result = generateMapGrid({
      xFields: [dim('country')],
      yFields: [dim('year', { dataType: 'integer' })],
      queryResult: { rows, columns: [], row_count: rows.length },
      tooltipFields: [],
      labelFields: [],
    } as unknown as ChartGenerationContext);
    const mapCells = result.plots.filter((plot: any) => getViewportAxes(plot.options)?.x?.column?.startsWith('country@'));
    expect(mapCells).toHaveLength(2); // one per year
  });
});
