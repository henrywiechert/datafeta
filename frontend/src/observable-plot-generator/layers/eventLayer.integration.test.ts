// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { generatePlot } from '../observablePlotGenerator';
import { ChartGenerationContext } from '../types';
import { Field } from '../../types';
import { DEFAULT_EVENT_LAYER_PARAMS, type EventLayerContext } from './types';

jest.mock('@observablehq/plot', () => {
  const mark = (type: string) => (data: any, opts: any) => ({ type, data, opts });
  const passthrough = (_opts: any, config: any) => config;
  return {
    areaY: mark('areaY'),
    dot: mark('dot'),
    line: mark('line'),
    lineY: mark('lineY'),
    rect: mark('rect'),
    ruleX: mark('ruleX'),
    ruleY: mark('ruleY'),
    text: mark('text'),
    tickX: mark('tickX'),
    tickY: mark('tickY'),
    windowX: passthrough,
    windowY: passthrough,
  };
});

const ts: Field = { id: 'ts', columnName: 'ts', type: 'dimension', flavour: 'continuous', dataType: 'integer' };
const device: Field = { id: 'device', columnName: 'device', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const name: Field = { id: 'name', columnName: 'name', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const temp: Field = { id: 'temp', columnName: 'temp', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'avg' };
const load: Field = { id: 'load', columnName: 'load', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'avg' };

const rows = [
  { ts: 1, device: 'd1', 'AVG(temp)': 10, 'AVG(load)': 1 },
  { ts: 9, device: 'd1', 'AVG(temp)': 12, 'AVG(load)': 2 },
  { ts: 1, device: 'd2', 'AVG(temp)': 5, 'AVG(load)': 3 },
  { ts: 9, device: 'd2', 'AVG(temp)': 8, 'AVG(load)': 4 },
];

function context(xFields: Field[], yFields: Field[], eventLayer: EventLayerContext): ChartGenerationContext {
  return {
    xFields,
    yFields,
    color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    manualSize: 2,
    queryResult: { columns: [], rows, row_count: rows.length },
    globalChartType: 'line',
    eventLayer,
  };
}

/** The event names each plot cell draws a visible rule for, in grid order. */
function ruledEvents(grid: ReturnType<typeof generatePlot>): string[][] {
  return grid.cells
    .filter((cell) => cell.content.kind === 'plot')
    .map((cell) => ((cell.content as any).options.marks as any[])
      .filter((mark) => mark.type === 'ruleX' && mark.opts.stroke !== 'transparent')
      .flatMap((mark) => mark.data.map((row: any) => row.name)));
}

describe('event layer in generated charts', () => {
  it('draws the events in every cell on the time axis', () => {
    const layer: EventLayerContext = {
      spec: { eventField: name, positionField: ts, axis: 'x', facetFields: [] },
      params: DEFAULT_EVENT_LAYER_PARAMS,
      rows: { status: 'ready', rows: [{ ts: 5, name: 'load' }, { ts: 2, name: 'warmup' }] },
    };
    const grid = generatePlot(context([ts], [temp, load], layer));
    expect(ruledEvents(grid)).toEqual([['warmup', 'load'], ['warmup', 'load']]);
  });

  it("draws a facet cell's own events and the events without a facet value", () => {
    const layer: EventLayerContext = {
      spec: { eventField: name, positionField: ts, axis: 'x', facetFields: [{ ...device, axis: 'y' }] },
      params: DEFAULT_EVENT_LAYER_PARAMS,
      rows: {
        status: 'ready',
        rows: [{ ts: 2, name: 'start', device: null }, { ts: 5, name: 'd2 fault', device: 'd2' }],
      },
    };
    const grid = generatePlot(context([ts], [device, temp], layer));
    expect(ruledEvents(grid)).toEqual([['start'], ['start', 'd2 fault']]);
  });
});
