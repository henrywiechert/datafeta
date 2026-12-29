// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { getValueAxes } from './domains/axisRange';
import { generatePlot } from './observablePlotGenerator';
import { ChartGenerationContext } from './types';
import { AxisRange, Field, FieldOverrideState } from '../types';
import { generateSyntheticFields, MEASURE_NAMES_FIELD, MEASURE_VALUES_FIELD } from '../utils/syntheticFields';
import { computeOverrideTargets } from './utils/fieldOverrides';
import { getViewportAxes } from './viewport/chartViewport';

jest.mock('@observablehq/plot', () => {
  const mark = (type: string) => (data: any, opts: any) => ({ type, data, opts });
  const passthrough = (_opts: any, config: any) => config;
  const marks = ['areaX', 'areaY', 'barX', 'barY', 'dot', 'line', 'lineX', 'lineY', 'ruleX', 'ruleY', 'text', 'tickX', 'tickY'];
  return {
    ...Object.fromEntries(marks.map((type) => [type, mark(type)])),
    windowX: passthrough,
    windowY: passthrough,
  };
});

const dimension = (id: string, flavour: Field['flavour'] = 'discrete'): Field =>
  ({ id, columnName: id, type: 'dimension', flavour, dataType: flavour === 'continuous' ? 'integer' : 'string' });
const measure = (id: string, columnName = id): Field =>
  ({ id, columnName, type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'avg' });

const cat = dimension('cat');
const site = dimension('site');
const kind = dimension('kind');
const ts = dimension('ts', 'continuous');
const temp = measure('temp');
const load = measure('load');

/** AVG(temp) is 60..80 and AVG(load) 600..800; site s2 is 10 (100) above s1. */
const rowsOf = (sites: string[], kinds: string[]) => sites.flatMap((s) => [1, 2].flatMap((t) => kinds.map((k) => {
  const value = 50 + 10 * t + (s === 's2' ? 10 : 0);
  return { site: s, cat: `c${t}`, ts: t, kind: k, 'AVG(temp)': value, 'AVG(load)': 10 * value };
})));

interface Options extends Partial<ChartGenerationContext> {
  kinds?: string[];
}

function plotsOf(xFields: Field[], yFields: Field[], ranges: Record<string, AxisRange>, options: Options = {}): any[] {
  const { kinds = ['a'], fieldOverrides = {}, ...extra } = options;
  const rows = rowsOf([...xFields, ...yFields].includes(site) ? ['s1', 's2'] : ['s1'], kinds);
  const overrides: Record<string, FieldOverrideState> = { ...fieldOverrides };
  Object.entries(ranges).forEach(([id, axisRange]) => {
    overrides[id] = { ...overrides[id], axisRange };
  });
  return generatePlot({
    xFields,
    yFields,
    color: { field: kinds.length > 1 ? kind : null, scheme: '', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    manualSize: 2,
    queryResult: { columns: [], rows, row_count: rows.length },
    fieldOverrides: overrides,
    fieldOverrideTargets: computeOverrideTargets(xFields, yFields, extra.measureValuesSourceFields),
    ...extra,
  }).cells
    .filter((cell) => cell.content.kind === 'plot')
    .map((cell) => (cell.content as any).options);
}

const PERCENT = { min: 0, max: 100 };
const breaksOf = (options: any) => options.marks.filter((mark: any) => typeof mark === 'function').length;
const barOf = (options: any) => options.marks.find((mark: any) => mark.type === 'barY').opts;

describe('fixed range of bars', () => {
  it('sets both ends for a single measure, which is no override target', () => {
    const [bars] = plotsOf([cat], [temp], { temp: PERCENT });
    expect(bars.y.domain).toEqual([0, 100]);
    expect(breaksOf(bars)).toBe(0);
    const [horizontal] = plotsOf([temp], [cat], { temp: PERCENT });
    expect(horizontal.x.domain).toEqual([0, 100]);
  });

  it('leaves the other end automatic', () => {
    const [automatic] = plotsOf([cat], [temp], {});
    const [bars] = plotsOf([cat], [temp], { temp: { min: -20 } });
    expect(bars.y.domain).toEqual([-20, automatic.y.domain[1]]);
  });

  it('belongs to one measure', () => {
    const automatic = plotsOf([cat], [temp, load], {});
    const [first, second] = plotsOf([cat], [temp, load], { temp: PERCENT });
    expect(first.y.domain).toEqual([0, 100]);
    expect(second.y.domain).toEqual(automatic[1].y.domain);
  });

  it('gives the same measure shown twice a range per pane', () => {
    const [first, second] = plotsOf([cat], [temp, measure('temp2', 'temp')], { temp: PERCENT, temp2: { min: 0, max: 500 } });
    expect(first.y.domain).toEqual([0, 100]);
    expect(second.y.domain).toEqual([0, 500]);
  });

  it.each([
    ['over a discrete field', [cat], [temp]],
    ['over a continuous field', [ts], [temp]],
    ['in facets', [site, cat], [temp]],
  ] as [string, Field[], Field[]][])('marks a cut axis once, bars start at zero: %s', (_name, x, y) => {
    for (const valueAxisStart of ['auto', 'fit'] as const) {
      const plots = plotsOf(x, y, { temp: { min: 50, max: 90 } }, { globalChartType: 'bar', valueAxisStart });
      plots.forEach((bars) => {
        expect(bars.y.domain).toEqual([50, 90]);
        expect(breaksOf(bars)).toBe(1);
        expect(barOf(bars)).toMatchObject({ y: 'AVG(temp)' });
      });
    }
  });

  it.each([
    ['over a discrete field', [cat], [temp]],
    ['over a continuous field', [ts], [temp]],
    ['in facets', [site, cat], [temp]],
  ] as [string, Field[], Field[]][])('keeps zero for stacks: %s', (_name, x, y) => {
    plotsOf(x, y, { temp: { min: 50, max: 200 } }, { kinds: ['a', 'b'], globalChartType: 'bar' }).forEach((bars) => {
      expect(bars.y.domain).toEqual([0, 200]);
      expect(breaksOf(bars)).toBe(0);
    });
  });

  it('keeps zero in all facets if the bars stack in one of them', () => {
    const rows = rowsOf(['s1', 's2'], ['a', 'b']).filter((row) => row.site === 's1' || row.kind === 'a');
    const plots = plotsOf([site, cat], [temp], { temp: { min: 50, max: 200 } }, {
      kinds: ['a', 'b'],
      queryResult: { columns: [], rows, row_count: rows.length },
    });
    expect(plots).toHaveLength(2);
    plots.forEach((bars) => {
      expect(bars.y.domain).toEqual([0, 200]);
      expect(breaksOf(bars)).toBe(0);
    });
  });

  it('is not applied to shares', () => {
    const [shares] = plotsOf([cat], [temp], { temp: { min: 0, max: 200 } }, {
      kinds: ['a', 'b'], globalChartType: 'bar', stackPercent: true,
    });
    expect(shares.y.domain[1]).toBeLessThan(2);
    expect(getValueAxes(shares)).toEqual({ y: { fieldId: 'temp', noRange: true, keepsZero: true, shares: true, oneOfSeveral: false } });
  });
});

describe('what the stacks of an axis show', () => {
  const sharesOf = (x: Field[], options: Options) => plotsOf(x, [temp], {}, options).map((cell) => getValueAxes(cell)?.y?.shares);
  const stackedBars = { kinds: ['a', 'b'], globalChartType: 'bar' as const };
  const stackedAreas = { kinds: ['a', 'b'], globalChartType: 'line' as const, lineVariant: 'stackedArea' as const };

  it.each([
    ['bars', [cat], stackedBars],
    ['bars in facets', [site, cat], stackedBars],
    ['parts of a single bar', [], stackedBars],
    ['areas over a continuous field', [ts], stackedAreas],
    ['areas over a discrete field', [cat], stackedAreas],
  ] as [string, Field[], Options][])('is told for stacked %s', (_name, x, options) => {
    const cells = x.includes(site) ? 2 : 1;
    expect(sharesOf(x, options)).toEqual(Array(cells).fill(false));
    expect(sharesOf(x, { ...options, stackPercent: true })).toEqual(Array(cells).fill(true));
  });

  it.each([
    ['bars without parts', [cat], { globalChartType: 'bar' }],
    ['lines', [ts], { kinds: ['a', 'b'], globalChartType: 'line' }],
    ['filled lines', [cat], { kinds: ['a', 'b'], globalChartType: 'line', lineVariant: 'filled' }],
    ['points', [cat], { kinds: ['a', 'b'], globalChartType: 'scatter' }],
  ] as [string, Field[], Options][])('is left out for %s, whatever the sheet says', (_name, x, options) => {
    expect(sharesOf(x, options)).toEqual([undefined]);
    expect(sharesOf(x, { ...options, stackPercent: true })).toEqual([undefined]);
  });
});

describe('fixed range of lines', () => {
  it.each([
    ['plain', [ts], [temp], {}],
    ['over a discrete field', [cat], [temp], {}],
    ['in facet columns', [site, ts], [temp], {}],
    ['in facet rows with independent axes', [ts], [site, temp], { independentDomains: { x: false, y: true } }],
    ['several series', [ts], [temp], { kinds: ['a', 'b'] }],
  ] as [string, Field[], Field[], Options][])('sets both ends: %s', (_name, x, y, options) => {
    const plots = plotsOf(x, y, { temp: { min: 20, max: 100 } }, { globalChartType: 'line', ...options });
    expect(plots).toHaveLength([...x, ...y].includes(site) ? 2 : 1);
    plots.forEach((line) => {
      expect(line.y.domain).toEqual([20, 100]);
      expect(breaksOf(line)).toBe(0);
    });
  });

  it.each(['filled', 'stackedArea'] as const)('keeps zero for fills: %s', (lineVariant) => {
    const [line] = plotsOf([ts], [temp], { temp: { min: 20, max: 100 } }, { globalChartType: 'line', lineVariant });
    expect(line.y.domain).toEqual([0, 100]);
  });

  it('lets only the automatic end follow the zoom', () => {
    const zoom = { chartViewport: { ts: { min: 1.5, max: 2 } }, globalChartType: 'line' as const };
    const [all] = plotsOf([ts], [temp], { temp: { max: 100 } }, { globalChartType: 'line' });
    const [zoomed] = plotsOf([ts], [temp], { temp: { max: 100 } }, zoom);
    expect(zoomed.x.domain).toEqual([1.5, 2]);
    expect(zoomed.y.domain[1]).toBe(100);
    expect(zoomed.y.domain[0]).toBeGreaterThan(all.y.domain[0]);
  });

  it('is not applied to lines indexed to 100', () => {
    const [indexed] = plotsOf([ts], [temp], { temp: { min: 0, max: 1000 } }, { globalChartType: 'line', rebaseSeries: true });
    expect(indexed.y.domain[1]).toBeLessThan(200);
    expect(getValueAxes(indexed)?.y).toMatchObject({ fieldId: 'temp', noRange: true });
    expect(getValueAxes(indexed)?.y?.range).toBeUndefined();
  });
});

describe('fixed range of points', () => {
  const kinds = ['a', 'b'];

  it('sets each axis on its own, as the home view of pan and zoom', () => {
    const ranges = { temp: PERCENT, load: { min: 650, max: 680 } };
    const [points] = plotsOf([temp], [load], ranges, { kinds, globalChartType: 'scatter' });
    expect(points.x.domain).toEqual([0, 100]);
    expect(points.y.domain).toEqual([650, 680]);
    const axes = getViewportAxes(points);
    expect(axes?.x?.natural).toEqual({ min: 0, max: 100 });
    expect(axes?.y?.bounds?.min).toBeLessThan(600);

    const [zoomed] = plotsOf([temp], [load], ranges, {
      kinds, globalChartType: 'scatter', chartViewport: { 'AVG(temp)': { min: 5, max: 20 } },
    });
    expect(zoomed.x.domain).toEqual([5, 20]);
    expect(zoomed.y.domain).toEqual([650, 680]);
  });

  it('declares measures only, also without a range', () => {
    const [points] = plotsOf([ts], [temp], {}, { globalChartType: 'scatter' });
    expect(getValueAxes(points)).toEqual({ y: { fieldId: 'temp', range: undefined, start: 'auto', oneOfSeveral: false } });
  });
});

describe('fixed range of Measure Values', () => {
  const members = [temp, load];
  const values = generateSyntheticFields(members).find((field) => field.syntheticType === 'MeasureValues')!;
  const again: Field = { ...values, id: 'again' };

  const groupPlots = (x: Field[], y: Field[], fieldOverrides: Record<string, FieldOverrideState>, options: Options = {}) => {
    const rows = [1, 2].flatMap((t) => members.map((member, i) => ({
      cat: `c${t}`, ts: t, [MEASURE_NAMES_FIELD]: member.columnName, [`SUM(${MEASURE_VALUES_FIELD})`]: 50 + 10 * t + i,
    })));
    return plotsOf(x, y, { [values.id]: { min: 40, max: 90 } }, {
      measureValuesSourceFields: members,
      queryResult: { columns: [], rows, row_count: rows.length },
      fieldOverrides,
      ...options,
    });
  };

  const typesOf = (options: any) => new Set(options.marks.map((mark: any) => mark.type));

  it('sets the axis the members share', () => {
    const [line] = groupPlots([ts], [values], {}, { globalChartType: 'line' });
    expect(line.y.domain).toEqual([40, 90]);
  });

  it.each([
    ['over a continuous field', [ts]],
    ['over a discrete field', [cat]],
  ] as [string, Field[]][])('sets the axis of several layers: %s', (_name, x) => {
    const [layered] = groupPlots(x, [values], { load: { chartType: 'scatter' } }, { globalChartType: 'line' });
    expect(typesOf(layered)).toEqual(new Set(['line', 'dot']));
    expect(layered.y.domain).toEqual([40, 90]);
    expect(getValueAxes(layered)?.y?.fieldId).toBe(values.id);

    const [withArea] = groupPlots(x, [values], { load: { chartType: 'line', lineVariant: 'filled' } }, { globalChartType: 'line' });
    expect(withArea.y.domain).toEqual([0, 90]);
  });

  it('marks a cut axis once, however many layers have bars', () => {
    const [layered] = groupPlots([cat], [values], { load: { manualColor: '#000000' } }, { globalChartType: 'bar' });
    expect(layered.marks.filter((mark: any) => mark.type === 'barY')).toHaveLength(2);
    expect(layered.y.domain).toEqual([40, 90]);
    expect(breaksOf(layered)).toBe(1);
  });

  it('offers no shares for several layers, as they always show values', () => {
    const color = { field: kind, scheme: '', bias: 0, reversed: false, manual: '' };
    const sharesOf = (fieldOverrides: Record<string, FieldOverrideState>) =>
      getValueAxes(groupPlots([cat], [values], fieldOverrides, { globalChartType: 'bar', color, stackPercent: true })[0])?.y?.shares;
    expect(sharesOf({})).toBe(true);
    expect(sharesOf({ load: { manualColor: '#000000' } })).toBeUndefined();
  });

  it('follows the first Measure Values field when it is placed again', () => {
    const [layered] = groupPlots([ts], [values, again], { again: { chartType: 'scatter', axisRange: { max: 1 } } }, { globalChartType: 'line' });
    expect(layered.y.domain).toEqual([40, 90]);
  });
});
