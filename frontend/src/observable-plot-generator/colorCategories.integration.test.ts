// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * A click on a color legend entry dims every mark except those stamped with its
 * category. Chart types with a grid generator of their own (map, CDF, density, heatmap)
 * have to stamp their marks too. Drawn with the real Plot library, which binds
 * the rows to the marks.
 */
import * as Plot from '@observablehq/plot';
import { stampColorCategories } from '../components/Visualization/stampColorCategories';
import { Field, UserChartType } from '../types';
import { generatePlot } from './observablePlotGenerator';
import { OVERLAY_NO_HIGHLIGHT_CLASS } from './overlays/types';
import { ChartGenerationContext } from './types';

// The ES module builds need a transform that Jest does not apply to node_modules; the
// UMD build of Plot asks for d3 under this name.
jest.mock('d3@7.9.2/dist/d3.min.js', () => jest.requireActual('../../node_modules/d3/dist/d3.js'), { virtual: true });
jest.mock('d3', () => jest.requireActual('../../node_modules/d3/dist/d3.js'));
jest.mock('@observablehq/plot', () => jest.requireActual('../../node_modules/@observablehq/plot/dist/plot.umd.js'));

const discrete = (columnName: string): Field =>
  ({ id: columnName, columnName, type: 'dimension', flavour: 'discrete', dataType: 'string' });
const continuous = (columnName: string, type: Field['type'] = 'dimension'): Field =>
  ({ id: columnName, columnName, type, flavour: 'continuous', dataType: 'float' });

const lon = continuous('lon');
const lat = continuous('lat');
const kind = discrete('kind');
const country = discrete('country');

const places = [
  { lon: 2, lat: 48, kind: 'a', country: 'France' },
  // Not drawn: the marks' rows are then not the query's rows.
  { lon: null, lat: null, kind: 'b', country: 'France' },
  { lon: 10, lat: 51, kind: 'b', country: 'Germany' },
  { lon: 12, lat: 42, kind: 'a', country: 'Italy' },
];

/** The drawn and stamped cells, once everything they load on demand is there. */
async function draw(globalChartType: UserChartType, rows: any[], extra: Partial<ChartGenerationContext>): Promise<SVGSVGElement[]> {
  const model = generatePlot({
    xFields: [],
    yFields: [],
    color: { field: kind, scheme: 'tableau10', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    globalChartType,
    queryResult: { columns: [], rows, row_count: rows.length },
    ...extra,
  } as ChartGenerationContext);
  const svgs: SVGSVGElement[] = [];
  for (const cell of model.cells) {
    if (cell.content.kind !== 'plot') continue;
    const options = (cell.content as any).options;
    let frame = options.__forFrame?.(400, 300) ?? {};
    while (frame.__redrawWhen) {
      await frame.__redrawWhen;
      frame = options.__forFrame(400, 300);
    }
    const svg = Plot.plot({ ...options, ...frame, width: 400, height: 300 }) as SVGSVGElement;
    stampColorCategories(svg, options);
    svgs.push(svg);
  }
  return svgs;
}

const categories = (svg: SVGSVGElement, selector: string) =>
  Array.from(svg.querySelectorAll(selector)).map((mark) => mark.getAttribute('data-cat')).sort();

describe('marks carry the category a color legend entry highlights', () => {
  test('dots of a map', async () => {
    const [svg] = await draw('map', places, { xFields: [lon], yFields: [lat] });
    expect(categories(svg, '[aria-label="dot"] circle')).toEqual(['a', 'a', 'b']);
  });

  test('symbols of a map', async () => {
    const [svg] = await draw('map', places, { xFields: [lon], yFields: [lat], shapeField: country });
    expect(categories(svg, '[aria-label="dot"] path')).toEqual(['a', 'a', 'b']);
  });

  test('dots of a faceted map', async () => {
    const svgs = await draw('map', places, { xFields: [country, lon], yFields: [lat] });
    expect(svgs.map((svg) => categories(svg, '[aria-label="dot"] circle')).sort()).toEqual([['a'], ['a'], ['b']]);
  });

  test('regions of a map', async () => {
    const rows = [{ country: 'France', kind: 'a' }, { country: 'Germany', kind: 'b' }];
    const [svg] = await draw('map', rows, { regionField: country });
    expect(categories(svg, '[aria-label="geo"] path[fill]')).toEqual(['a', 'b']);
  });

  test('regions under the dots of a map stay as they are', async () => {
    const [svg] = await draw('map', places, {
      xFields: [lon],
      yFields: [lat],
      regionField: country,
      mapRegionLayer: { status: 'ready', rows: [{ country: 'France' }, { country: 'Germany' }] } as any,
    });
    expect(categories(svg, '[aria-label="dot"] circle')).toEqual(['a', 'a', 'b']);
    const regions = Array.from(svg.querySelectorAll('[aria-label="geo"] path[fill]'));
    expect(regions).toHaveLength(2);
    regions.forEach((region) => expect(region.closest(`.${OVERLAY_NO_HIGHLIGHT_CLASS}`)).not.toBeNull());
  });

  test('curves of a CDF', async () => {
    const value = continuous('value', 'measure');
    const rows = ['a', 'b'].flatMap((k) => [1, 2, 3].map((v) => ({ value: v, kind: k, value__cdf: v / 3 })));
    const [svg] = await draw('cdf', rows, { xFields: [value] });
    expect(categories(svg, '[aria-label="line"] path')).toEqual(['a', 'b']);
  });

  test('curves of a density chart, filled or not', async () => {
    const rows = ['a', 'b'].flatMap((k) => [1, 2, 4, 7].map((v) => ({ value: v, kind: k })));
    const [svg] = await draw('density', rows, { xFields: [continuous('value')], densityParams: { filled: true } as any });
    expect(categories(svg, '[aria-label="line"] path')).toEqual(['a', 'b']);
    expect(categories(svg, '[aria-label="area"] path')).toEqual(['a', 'b']);
  });

  test('cells of a heatmap', async () => {
    const rows = [{ country: 'France', city: 'x', kind: 'a' }, { country: 'Germany', city: 'x', kind: 'b' }];
    const [svg] = await draw('heatmap', rows, { xFields: [country], yFields: [discrete('city')] });
    expect(categories(svg, 'rect[fill]')).toEqual(['a', 'b']);
  });
});
