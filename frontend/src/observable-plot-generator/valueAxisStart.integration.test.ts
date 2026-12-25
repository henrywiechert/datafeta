// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { generatePlot } from './observablePlotGenerator';
import { ChartGenerationContext } from './types';
import { Field, FieldOverrideState } from '../types';
import { getValueAxes } from './domains/axisRange';
import { computeOverrideTargets } from './utils/fieldOverrides';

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

const cat: Field = { id: 'cat', columnName: 'cat', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const site: Field = { id: 'site', columnName: 'site', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const ts: Field = { id: 'ts', columnName: 'ts', type: 'dimension', flavour: 'continuous', dataType: 'integer' };
const measure = (id: string, columnName: string): Field =>
  ({ id, columnName, type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'avg' });
const temp = measure('temp', 'temp');
const load = measure('load', 'load');

const rows = ['s1', 's2'].flatMap((s) => [
  { site: s, cat: 'a', ts: 1, 'AVG(temp)': 100, 'AVG(load)': 1000 },
  { site: s, cat: 'b', ts: 2, 'AVG(temp)': 110, 'AVG(load)': 1100 },
]);

function context(
  xFields: Field[],
  yFields: Field[],
  fieldOverrides: Record<string, FieldOverrideState>,
  extra: Partial<ChartGenerationContext> = {},
): ChartGenerationContext {
  const usesSite = [...xFields, ...yFields].includes(site);
  const data = usesSite ? rows : rows.slice(0, 2);
  return {
    xFields,
    yFields,
    color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    manualSize: 2,
    queryResult: { columns: [], rows: data, row_count: data.length },
    fieldOverrides,
    fieldOverrideTargets: computeOverrideTargets(xFields, yFields),
    ...extra,
  };
}

const plotsOf = (ctx: ChartGenerationContext): any[] =>
  generatePlot(ctx).cells
    .filter((cell) => cell.content.kind === 'plot')
    .map((cell) => (cell.content as any).options);

/** Per plot cell: where the value axis starts, and where its bars start (undefined: at zero). */
const barStarts = (ctx: ChartGenerationContext) =>
  plotsOf(ctx).map((options) => ({
    axis: options.y.domain[0],
    bars: options.marks.find((m: any) => m.type === 'barY').opts.y1?.(),
  }));

describe('value axis start per measure', () => {
  it('fits only the bars of the measure that asks for it', () => {
    const [first, second] = barStarts(context([cat], [temp, load], { temp: { valueAxisStart: 'fit' } }));
    expect(first.axis).toBeGreaterThan(90);
    expect(first.bars).toBe(first.axis);
    expect(second).toEqual({ axis: 0, bars: undefined });
  });

  it('takes one measure out of a fitted sheet', () => {
    const [first, second] = barStarts(
      context([cat], [temp, load], { temp: { valueAxisStart: 'auto' } }, { valueAxisStart: 'fit' }),
    );
    expect(first).toEqual({ axis: 0, bars: undefined });
    expect(second.axis).toBeGreaterThan(900);
    expect(second.bars).toBe(second.axis);
  });

  it('does the same in every facet', () => {
    const starts = barStarts(context([cat], [site, temp, load], { temp: { valueAxisStart: 'fit' } }));
    expect(starts).toHaveLength(4);
    starts.forEach(({ axis, bars }, i) => {
      if (i % 2 === 0) {
        expect(axis).toBeGreaterThan(90);
        expect(bars).toBe(axis);
      } else {
        expect({ axis, bars }).toEqual({ axis: 0, bars: undefined });
      }
    });
  });

  it('keeps zero for a measure shown twice unless both are fitted', () => {
    const again = measure('temp2', 'temp');
    const one = barStarts(context([cat], [temp, again], { temp: { valueAxisStart: 'fit' } }));
    one.forEach(({ axis, bars }) => {
      expect(axis).toBe(0);
      expect(bars).toBeUndefined();
    });
    const both = barStarts(context([cat], [temp, again], {
      temp: { valueAxisStart: 'fit' }, temp2: { valueAxisStart: 'fit' },
    }));
    both.forEach(({ axis, bars }) => {
      expect(axis).toBeGreaterThan(90);
      expect(bars).toBe(axis);
    });
  });

  it('starts only the chosen line at zero', () => {
    const [first, second] = plotsOf(
      context([ts], [temp, load], { temp: { valueAxisStart: 'zero' } }, { globalChartType: 'line' }),
    );
    expect(first.y.domain[0]).toBe(0);
    expect(second.y.domain[0]).toBeGreaterThan(900);
  });

  it('decides the two axes of a scatter chart separately', () => {
    const [plot] = plotsOf(
      context([temp], [load], { temp: { valueAxisStart: 'zero' } }, { globalChartType: 'scatter' }),
    );
    expect(plot.x.domain[0]).toBe(0);
    expect(plot.y.domain[0]).toBeGreaterThan(900);
  });

  it('counts for the only measure too', () => {
    const [only] = barStarts(context([cat], [temp], { temp: { valueAxisStart: 'fit' } }));
    expect(only.axis).toBeGreaterThan(90);
    expect(only.bars).toBe(only.axis);
  });

  it('is noted on the axes, for their menu', () => {
    const axesOf = (ctx: ChartGenerationContext) => plotsOf(ctx).map((options) => {
      const { fieldId, start, noRange, oneOfSeveral } = getValueAxes(options)!.y!;
      return [fieldId, start, noRange, oneOfSeveral];
    });
    const overrides: Record<string, FieldOverrideState> = { temp: { valueAxisStart: 'fit' } };
    for (const [x, y] of [[[cat], [temp, load]], [[cat], [site, temp, load]]]) {
      expect(axesOf(context(x, y, overrides, { valueAxisStart: 'zero' })).slice(0, 2))
        .toEqual([['temp', 'fit', undefined, true], ['load', 'zero', undefined, true]]);
    }
    expect(axesOf(context([ts], [temp], overrides, { globalChartType: 'line' }))).toEqual([['temp', 'fit', undefined, false]]);
    // The index of a line has no range, but can start at zero.
    expect(axesOf(context([ts], [temp], {}, { globalChartType: 'line', rebaseSeries: true, valueAxisStart: 'zero' })))
      .toEqual([['temp', 'zero', true, false]]);
  });
});

describe('bars over a continuous field', () => {
  const kind: Field = { id: 'kind', columnName: 'kind', type: 'dimension', flavour: 'discrete', dataType: 'string' };
  const other: Field = { ...ts, id: 'other', columnName: 'other' };
  const discrete = (field: Field): Field => ({ ...field, flavour: 'discrete' });

  /** One row per site, position and kind; the kinds of a position stack up. */
  const barRows = (kinds: string[]) => ['s1', 's2'].flatMap((s, si) => [1, 2, 3].flatMap((t) => kinds.map((k, ki) => ({
    site: s, ts: t, other: 1, kind: k, 'AVG(temp)': 60 + 10 * si + t + ki, 'AVG(load)': 600 + 100 * si + t + ki,
  }))));

  const bars = (xFields: Field[], yFields: Field[], kinds: string[], extra: Partial<ChartGenerationContext> = {}) => {
    const data = barRows(kinds).filter((row) => [...xFields, ...yFields].includes(site) || row.site === 's1');
    return plotsOf(context(xFields, yFields, {}, {
      globalChartType: 'bar',
      color: { field: kinds.length > 1 ? kind : null, scheme: '', bias: 0, reversed: false, manual: '' },
      queryResult: { columns: [], rows: data, row_count: data.length },
      ...extra,
    }));
  };

  it.each([
    ['plain', 'y', ['a'], (t: Field) => [[t], [temp]]],
    ['stacked by color', 'y', ['a', 'b', 'c'], (t: Field) => [[t], [temp]]],
    ['faceted, two measures', 'y', ['a'], (t: Field) => [[site, t], [temp, load]]],
    ['faceted and stacked, two measures', 'y', ['a', 'b', 'c'], (t: Field) => [[site, t], [temp, load]]],
    ['faceted by row and stacked', 'y', ['a', 'b', 'c'], (t: Field) => [[t], [site, temp]]],
    ['horizontal and stacked', 'x', ['a', 'b', 'c'], (t: Field) => [[temp, load], [t]]],
    ['horizontal, faceted and stacked', 'x', ['a', 'b', 'c'], (t: Field) => [[temp], [site, t]]],
  ] as [string, 'x' | 'y', string[], (t: Field) => [Field[], Field[]]][])(
    'have the value axis of bars over a discrete field: %s',
    (_name, axis, kinds, fieldsFor) => {
      const domains = (t: Field) => bars(...fieldsFor(t), kinds).map((options) => options[axis].domain);
      const continuous = domains(ts);

      continuous.forEach((domain) => expect(domain[0]).toBe(0));
      const expected = domains(discrete(ts));
      expect(continuous).toHaveLength(expected.length);
      continuous.forEach((domain, i) => expect(domain[1]).toBeCloseTo(expected[i][1]));
    },
  );

  it('fits every stack when a measure is shown over two continuous fields', () => {
    // All positions share other = 1, so its single bar stacks every row: 61 + 62 + 63.
    const [first, second] = bars([ts, other], [temp], ['a']).map((options) => options.y.domain);
    expect(first[1]).toBeGreaterThan(186);
    expect(second).toEqual(first);
  });

  it('can be fitted to the data unless they stack', () => {
    const [plain] = bars([ts], [temp], ['a'], { valueAxisStart: 'fit' });
    expect(plain.y.domain[0]).toBeGreaterThan(50);
    expect(plain.marks.find((m: any) => m.type === 'barY').opts.y1()).toBe(plain.y.domain[0]);

    const [facet] = bars([site, ts], [temp], ['a'], { valueAxisStart: 'fit' });
    expect(facet.y.domain[0]).toBeGreaterThan(50);

    const [stacked] = bars([ts], [temp], ['a', 'b'], { valueAxisStart: 'fit' });
    expect(stacked.y.domain[0]).toBe(0);
    expect(stacked.y.domain[1]).toBeGreaterThan(127);
  });

  it('fits each row of facets on its own when the axes are independent', () => {
    const [s1, s2] = bars([ts], [site, temp], ['a', 'b'], { independentDomains: { x: false, y: true } })
      .map((options) => options.y.domain);
    expect(s1[0]).toBe(0);
    expect(s2[0]).toBe(0);
    expect(s2[1]).toBeGreaterThan(s1[1]);
  });

  it('leaves lines fitted to their data', () => {
    const [line] = bars([ts], [temp], ['a'], { globalChartType: 'line' });
    expect(line.y.domain[0]).toBeGreaterThan(50);
  });
});
