// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Which cells have marks beyond a fixed axis range, and how they are cut. Uses
 * the real Plot library, as only that adds up stacks.
 */
import * as Plot from '@observablehq/plot';
import { getMarkDatum, queryDataMarkElements } from '../components/Visualization/ChartGrid/utils/markElementUtils';
import { AxisRange, Field } from '../types';
import { clipsAxis } from './domains/axisRange';
import { generatePlot } from './observablePlotGenerator';
import { ChartGenerationContext } from './types';
import { clipMarks, flatMarks } from './utils/plotMarks';

// The ES module builds need a transform that Jest does not apply to node_modules; the
// UMD build of Plot asks for d3 under this name.
jest.mock('d3@7.9.2/dist/d3.min.js', () => jest.requireActual('../../node_modules/d3/dist/d3.js'), { virtual: true });
jest.mock('d3', () => jest.requireActual('../../node_modules/d3/dist/d3.js'));
jest.mock('@observablehq/plot', () => jest.requireActual('../../node_modules/@observablehq/plot/dist/plot.umd.js'));

const dimension = (id: string, flavour: Field['flavour'] = 'discrete'): Field =>
  ({ id, columnName: id, type: 'dimension', flavour, dataType: flavour === 'continuous' ? 'integer' : 'string' });
const measure = (id: string): Field =>
  ({ id, columnName: id, type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'avg' });

const cat = dimension('cat');
const site = dimension('site');
const kind = dimension('kind');
const ts = dimension('ts', 'continuous');
const temp = measure('temp');
const load = measure('load');

/** Kind a is 60 and 100, kind b 30 and 50: together 90 and 150. Site s2 has half of it. */
const rowsOf = (sites: string[], kinds: string[]) => sites.flatMap((s) => [1, 2].flatMap((t) => kinds.map((k) => {
  const value = (t === 1 ? 60 : 100) * (k === 'a' ? 1 : 0.5) * (s === 's2' ? 0.5 : 1);
  return { site: s, cat: `c${t}`, ts: t, kind: k, 'AVG(temp)': value, 'AVG(load)': 10 * value };
})));

interface Options extends Partial<ChartGenerationContext> {
  kinds?: string[];
}

function plotsOf(xFields: Field[], yFields: Field[], ranges: Record<string, AxisRange>, options: Options = {}): any[] {
  const { kinds = ['a'], ...extra } = options;
  const rows = rowsOf([...xFields, ...yFields].includes(site) ? ['s1', 's2'] : ['s1'], kinds);
  return generatePlot({
    xFields,
    yFields,
    color: { field: kinds.length > 1 ? kind : null, scheme: '', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    manualSize: 2,
    queryResult: { columns: [], rows, row_count: rows.length },
    fieldOverrides: Object.fromEntries(Object.entries(ranges).map(([id, axisRange]) => [id, { axisRange }])),
    ...extra,
  }).cells
    .filter((cell) => cell.content.kind === 'plot')
    .map((cell) => (cell.content as any).options);
}

const overflowOf = (options: any) => options.__valueAxes.y.overflows;

describe('marks beyond a fixed range', () => {
  const bar = { globalChartType: 'bar' as const };
  const line = { globalChartType: 'line' as const };
  const area = { globalChartType: 'line' as const, lineVariant: 'stackedArea' as const };
  const kinds = ['a', 'b'];

  it.each([
    ['bars up to the end', [cat], { min: 0, max: 100 }, bar, false],
    ['bars above the maximum', [cat], { max: 90 }, bar, true],
    ['bars without zero in the axis', [cat], { min: 50, max: 200 }, bar, true],
    ['stacked bars inside', [cat], { max: 150 }, { ...bar, kinds }, false],
    ['stacked bars whose total is above', [cat], { max: 120 }, { ...bar, kinds }, true],
    ['stacked bars over a continuous field', [ts], { max: 120 }, { ...bar, kinds }, true],
    ['stacked bars with an ignored minimum', [cat], { min: 50, max: 150 }, { ...bar, kinds }, false],
    ['lines inside', [ts], { min: 60, max: 100 }, line, false],
    ['lines below the minimum', [ts], { min: 70 }, line, true],
    ['lines over a discrete field', [cat], { max: 90 }, line, true],
    ['several lines are not added up', [ts], { min: 0, max: 100 }, { ...line, kinds }, false],
    ['stacked areas inside', [ts], { max: 150 }, { ...area, kinds }, false],
    ['stacked areas whose total is above', [ts], { max: 120 }, { ...area, kinds }, true],
  ] as [string, Field[], AxisRange, Options, boolean][])('%s', (_name, x, range, options, expected) => {
    const [plot] = plotsOf(x, [temp], { temp: range }, options);
    expect(overflowOf(plot)).toBe(expected);
    expect(clipsAxis(plot, 'y')).toBe(expected);
  });

  it('are looked for in each facet', () => {
    const plots = plotsOf([site, cat], [temp], { temp: { max: 80 } }, bar);
    expect(plots.map(overflowOf)).toEqual([true, false]);
  });

  it('are not looked for without a range', () => {
    const [automatic] = plotsOf([cat], [temp], {}, bar);
    expect(overflowOf(automatic)).toBeUndefined();
    expect(clipsAxis(automatic, 'y')).toBe(false);
  });

  it('are bars only, if the range leaves nothing to show and the axis stays fitted to the data', () => {
    const tooLow = (options: Options) => plotsOf([cat], [temp], { temp: { max: 5 } }, { valueAxisStart: 'fit', ...options })[0];
    expect(overflowOf(tooLow(line))).toBe(false);

    const bars = tooLow(bar);
    expect(bars.y.domain[0]).toBeGreaterThan(5);
    expect(overflowOf(bars)).toBe(true);
    expect((Plot.plot(bars) as Element).querySelectorAll('.axis-break')).toHaveLength(1);
  });

  it('do not include a reference line, which is cut anyway', () => {
    const [plot] = plotsOf([ts], [temp], { temp: { min: 0, max: 100 } }, {
      ...line,
      overlays: [{ type: 'referenceLines', enabled: true, params: { refStats: [], refValue: 120 } }],
    });
    expect(flatMarks(plot).some((mark) => mark.clip === 'frame')).toBe(true);
    expect(overflowOf(plot)).toBe(false);
  });
});

describe('clipMarks', () => {
  const size = { width: 400, height: 300, marginLeft: 40, marginRight: 20, marginTop: 10, marginBottom: 30 };

  function draw(options: any, axis: 'x' | 'y') {
    const svg = Plot.plot({ ...options, ...size, marks: clipMarks(flatMarks(options), axis) }) as SVGSVGElement;
    const groups = Array.from(svg.querySelectorAll('g[clip-path^="url(#axis-clip-"]'));
    const rectOf = (group: Element) => svg.querySelector(`${group.getAttribute('clip-path')!.slice(4, -1)} > rect`)!;
    const numberOf = (el: Element, name: string) => Number(el.getAttribute(name));
    return { svg, groups, rectOf, numberOf };
  }

  it('cuts at the frame along the axis, and leaves the other one free', () => {
    const [plot] = plotsOf([load], [temp], { temp: { max: 90 } }, { globalChartType: 'scatter' });
    const y = draw(plot, 'y');
    expect(y.groups.length).toBeGreaterThan(0);
    const yRect = y.rectOf(y.groups[0]);
    expect([y.numberOf(yRect, 'y'), y.numberOf(yRect, 'height')]).toEqual([10, 260]);
    expect(y.numberOf(yRect, 'x')).toBeLessThan(-1000);

    const x = draw(plot, 'x');
    const xRect = x.rectOf(x.groups[0]);
    expect([x.numberOf(xRect, 'x'), x.numberOf(xRect, 'width')]).toEqual([40, 340]);
    expect(x.numberOf(xRect, 'height')).toBeGreaterThan(1000);
  });

  it('can be used for both axes at once', () => {
    const [plot] = plotsOf([load], [temp], {}, { globalChartType: 'scatter' });
    const { groups } = draw({ ...plot, marks: clipMarks(flatMarks(plot), 'x') }, 'y');
    expect(groups.some((group) => group.parentElement?.getAttribute('clip-path')?.startsWith('url(#axis-clip-'))).toBe(true);
  });

  it('keeps the elements and their rows, and does not cut the axes', () => {
    const [plot] = plotsOf([cat], [temp], { temp: { max: 90 } }, { globalChartType: 'bar' });
    const datums = (svg: SVGSVGElement) => queryDataMarkElements(svg)
      .map((el) => getMarkDatum(el, -1, plot.__customTooltip.data));
    const { svg, groups } = draw(plot, 'y');
    expect(datums(svg)).toEqual(datums(Plot.plot({ ...plot, ...size }) as SVGSVGElement));
    expect(datums(svg)).toHaveLength(2);
    groups.forEach((group) => expect(group.querySelector('[aria-label*="axis"]')).toBeNull());
  });

  it('leaves the given marks as they are', () => {
    const [plot] = plotsOf([cat], [temp], { temp: { max: 90 } }, { globalChartType: 'bar' });
    clipMarks(flatMarks(plot), 'y');
    const svg = Plot.plot({ ...plot, ...size }) as SVGSVGElement;
    expect(svg.querySelector('[clip-path]')).toBeNull();
  });
});
