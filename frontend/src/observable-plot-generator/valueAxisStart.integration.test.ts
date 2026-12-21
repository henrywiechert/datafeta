// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { generatePlot } from './observablePlotGenerator';
import { ChartGenerationContext } from './types';
import { Field, FieldOverrideState } from '../types';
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

  it('ignores an override the panel no longer lists', () => {
    const [only] = barStarts(context([cat], [temp], { temp: { valueAxisStart: 'fit' } }));
    expect(only).toEqual({ axis: 0, bars: undefined });
  });
});
