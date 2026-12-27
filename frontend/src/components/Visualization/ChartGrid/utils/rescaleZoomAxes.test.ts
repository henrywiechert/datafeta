// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { declareCategoryAxis } from '../../../../observable-plot-generator/domains/categoryAxis';
import { rescaleZoomPlotAxes } from './rescaleZoomAxes';

function options(overrides: Record<string, unknown> = {}) {
  return {
    x: { label: 'cat', type: 'band', domain: ['A', 'B', 'C'] },
    y: { label: 'value', domain: [0, 1000], nice: false },
    color: { type: 'linear', domain: [0, 100] },
    marks: [
      {
        data: [
          { cat: 'A', value: 12 },
          { cat: 'C', value: 8 },
        ],
        channels: {
          x: { value: 'cat' },
          y: { value: 'value' },
        },
      },
    ],
    __customTooltip: {
      data: [
        { cat: 'A', value: 12 },
        { cat: 'C', value: 8 },
      ],
    },
    ...overrides,
  };
}

describe('rescaleZoomPlotAxes', () => {
  it('drops a continuous measure domain so Plot can autoscale this cell', () => {
    const { y } = rescaleZoomPlotAxes(options());
    expect(y.domain).toBeUndefined();
    expect(y.label).toBe('value');
    expect(y.nice).toBe(false);
  });

  it('keeps compact tickFormat when dropping a numeric domain', () => {
    const tickFormat = (d: number) => String(d);
    const { y } = rescaleZoomPlotAxes(options({
      y: { label: 'value', domain: [0, 1000], tickFormat },
    }));
    expect(y.domain).toBeUndefined();
    expect(y.tickFormat).toBe(tickFormat);
  });

  it('filters a band domain to categories present in this cell, preserving order', () => {
    const { x } = rescaleZoomPlotAxes(options());
    expect(x.domain).toEqual(['A', 'C']);
    expect(x.type).toBe('band');
  });

  it('does not use a coincidental value in another column as a category', () => {
    const { x } = rescaleZoomPlotAxes(options({
      x: { type: 'band', domain: ['A', 'B', '12'] },
      marks: [
        {
          data: [{ cat: 'A', value: 12 }],
          channels: { x: { value: 'cat' }, y: { value: 'value' } },
        },
      ],
      __customTooltip: { data: [{ cat: 'A', value: 12 }] },
    }));
    expect(x.domain).toEqual(['A']);
  });

  it('leaves color domain unchanged', () => {
    const input = options();
    const scaled = rescaleZoomPlotAxes(input);
    expect((input as any).color.domain).toEqual([0, 100]);
    expect(scaled).not.toHaveProperty('color');
  });

  it('drops a date pair domain', () => {
    const start = new Date('2024-01-01T00:00:00.000Z');
    const end = new Date('2024-12-31T00:00:00.000Z');
    const { x } = rescaleZoomPlotAxes(options({
      x: { label: 'ts', domain: [start, end], type: 'utc' },
    }));
    expect(x.domain).toBeUndefined();
    expect(x.type).toBe('utc');
  });

  it('keeps heatmap index domains flagged as discrete', () => {
    const domain = [-0.5, 9.5];
    const { x, y } = rescaleZoomPlotAxes(options({
      x: { type: 'linear', domain },
      y: { type: 'linear', domain: [-0.5, 4.5] },
      __discreteAxes: { x: true, y: true },
    }));
    expect(x.domain).toEqual(domain);
    expect(y.domain).toEqual([-0.5, 4.5]);
  });

  it('keeps the domain of an axis with a fixed range only', () => {
    const withAxis = (info: object) => rescaleZoomPlotAxes(options({ __valueAxes: { y: { fieldId: 'm', ...info } } }));
    expect(withAxis({ range: { max: 1000 } }).y.domain).toEqual([0, 1000]);
    expect(withAxis({ range: undefined }).y.domain).toBeUndefined();
  });

  it('keeps original domains when the cell has no rows', () => {
    const input = options({
      marks: [],
      __customTooltip: { data: [] },
    });
    const { x, y } = rescaleZoomPlotAxes(input);
    expect(x.domain).toEqual(['A', 'B', 'C']);
    expect(y.domain).toEqual([0, 1000]);
  });

  it('falls back to mark data when tooltip data is absent', () => {
    const { x } = rescaleZoomPlotAxes(options({
      __customTooltip: undefined,
    }));
    expect(x.domain).toEqual(['A', 'C']);
  });

  it('keeps the band domain when filtering would empty it', () => {
    const { x } = rescaleZoomPlotAxes(options({
      __customTooltip: { data: [{ other: 'Z' }] },
      marks: [{ data: [{ other: 'Z' }], channels: { x: { value: 'cat' } } }],
    }));
    expect(x.domain).toEqual(['A', 'B', 'C']);
  });

  it('uses the own range of a cell whose marks span the shared domain', () => {
    const { x, y } = rescaleZoomPlotAxes(options({
      x: { label: 'v', domain: [-575, 1075] },
      __cellDomains: { x: [5, 105] },
    }));
    expect(x).toEqual({ label: 'v', domain: [5, 105] });
    expect(y.domain).toBeUndefined();
  });
});

describe('histograms', () => {
  const zoomed = (domain: number[], starts: number[]) => {
    const options: any = {
      x: { type: 'band', domain },
      __customTooltip: { data: starts.map((start) => ({ bin: start })) },
      marks: [{ channels: { x: { value: 'bin' } } }],
    };
    declareCategoryAxis(options, 'x', {
      id: 'bin', columnName: 'bin', type: 'dimension', flavour: 'discrete', dataType: 'float', binWidth: 10,
    }, domain);
    return rescaleZoomPlotAxes(options).x.domain;
  };

  it('keep the empty bins between those of the cell', () => {
    expect(zoomed([0, 10, 20, 30, 40, 50], [10, 40])).toEqual([10, 20, 30, 40]);
    expect(zoomed([50, 40, 30, 20, 10, 0], [10, 40])).toEqual([40, 30, 20, 10]);
  });

  it('sorted by value they are ordinary categories', () => {
    expect(zoomed([30, 0, 20, 10], [30, 10])).toEqual([30, 10]);
  });
});
