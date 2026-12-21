// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { Field } from '../../types';
import { EVENT_LAYER_MAX_EVENTS, type EventLayerSpec } from '../../viewPlanner/eventLayer';
import {
  applyEventLayer,
  eventBands,
  eventLayerForFacetCell,
  EVENT_LAYER_FAILED_NOTE,
  EVENT_LAYER_LOADING_NOTE,
  EVENT_LAYER_TRUNCATED_NOTE,
  prepareEventLayer,
} from './eventLayerMarks';
import { DEFAULT_EVENT_LAYER_PARAMS, type EventLayerContext, type EventLayerParams } from './types';
import { ownTooltipFieldsOf } from '../utils/tooltipUtils';

// Plot is ESM and untransformed by CRA's jest config; record mark calls instead.
jest.mock('@observablehq/plot', () => ({
  rect: (data: any, opts: any) => ({ type: 'rect', data, opts }),
  ruleX: (data: any, opts: any) => ({ type: 'ruleX', data, opts }),
  ruleY: (data: any, opts: any) => ({ type: 'ruleY', data, opts }),
  text: (data: any, opts: any) => ({ type: 'text', data, opts }),
}));

const ts: Field = { id: 'ts', columnName: 'ts', type: 'dimension', flavour: 'continuous', dataType: 'integer' };
const name: Field = { id: 'name', columnName: 'name', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const device: Field = { id: 'device', columnName: 'device', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const other: Field = { id: 'other', columnName: 'other', type: 'dimension', flavour: 'continuous', dataType: 'float' };
const temp: Field = { id: 'temp', columnName: 'temp', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'avg' };

const spec: EventLayerSpec = { eventField: name, positionField: ts, axis: 'x', facetFields: [] };
const events = [{ ts: 10, name: 'warmup' }, { ts: 20, name: 'load' }, { ts: 30, name: 'cooldown' }];
const cellData = [{ ts: 5, 'AVG(temp)': 1 }, { ts: 40, 'AVG(temp)': 2 }];

function layerOf(rows: any[], params: Partial<EventLayerParams> = {}, s: EventLayerSpec = spec): EventLayerContext {
  return { spec: s, params: { ...DEFAULT_EVENT_LAYER_PARAMS, ...params }, rows: { status: 'ready', rows } };
}

const marksOf = (options: any) => options.marks as Array<{ type: string; data: any; opts: any }>;
const types = (options: any) => marksOf(options).map((m) => m.type);

/** The tooltip fields the mark's elements get for its row at `i`, through its render option. */
function renderedTooltip(mark: { opts: any }, i: number): any[] {
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const element = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  (element as any).__data__ = i;
  group.appendChild(element);
  mark.opts.render([], {}, {}, {}, {}, () => group);
  return ownTooltipFieldsOf(element)!();
}

describe('prepareEventLayer', () => {
  it('keeps each event once, in position order, without events lacking a position or value', () => {
    const prepared = prepareEventLayer(layerOf([
      { ts: 30, name: 'c' }, { ts: 10, name: 'a' }, { ts: 10, name: 'a' }, { ts: null, name: 'x' }, { ts: 20, name: null },
    ]))!;
    expect((prepared.rows as any).rows).toEqual([{ ts: 10, name: 'a' }, { ts: 30, name: 'c' }]);
    expect(prepared.truncated).toBe(false);
  });

  it('draws at most the limit, and says when the query hit it', () => {
    const many = Array.from({ length: EVENT_LAYER_MAX_EVENTS + 1 }, (_, i) => ({ ts: i, name: `e${i}` }));
    const prepared = prepareEventLayer(layerOf(many))!;
    expect((prepared.rows as any).rows).toHaveLength(EVENT_LAYER_MAX_EVENTS);
    expect(prepared.truncated).toBe(true);
  });

  it('turns timeline positions into Dates, like the chart rows', () => {
    const day: Field = { ...ts, dataType: 'datetime', dateTimePart: 'day', dateTimeMode: 'timeline' };
    const column = 'ts_day_timeline';
    const prepared = prepareEventLayer(layerOf([{ [column]: Date.UTC(2026, 0, 2), name: 'a' }], {}, { ...spec, positionField: day }))!;
    expect((prepared.rows as any).rows[0][column]).toEqual(new Date(Date.UTC(2026, 0, 2)));
  });

  it('leaves a loading layer as it is', () => {
    const loading: EventLayerContext = { ...layerOf([]), rows: { status: 'loading' } };
    expect(prepareEventLayer(loading)).toBe(loading);
    expect(prepareEventLayer(null)).toBeNull();
  });
});

describe('applyEventLayer', () => {
  const base = { marks: [{ type: 'line' }] } as any;

  it('draws a rule and a label per event on top of a cell on the position axis', () => {
    const options = applyEventLayer(base, layerOf(events), { xField: ts, yField: temp, data: cellData });
    expect(types(options)).toEqual(['ruleX', 'line', 'ruleX', 'text']);
    const [, , rule, label] = marksOf(options);
    expect(rule.data).toBe(events);
    expect(rule.opts).toEqual(expect.objectContaining({ x: 'ts', stroke: DEFAULT_EVENT_LAYER_PARAMS.color, strokeDasharray: '4,3', clip: true }));
    expect(rule.opts.className).toContain('overlay-no-tooltip');
    expect(label.opts).toEqual(expect.objectContaining({ x: 'ts', text: 'name', frameAnchor: 'top' }));
  });

  it('puts a wide invisible hover rule under the chart, with the event as its tooltip', () => {
    const options = applyEventLayer(base, layerOf(events), { xField: ts, yField: temp, data: cellData });
    const [hover] = marksOf(options);
    expect(hover.data).toBe(events);
    expect(hover.opts).toEqual(expect.objectContaining({ x: 'ts', stroke: 'transparent', strokeWidth: 9 }));
    expect(renderedTooltip(hover, 1)).toEqual([
      expect.objectContaining({ label: 'name', formattedValue: 'load' }),
      expect.objectContaining({ label: 'ts', value: 20 }),
    ]);
  });

  it('leaves cells on another axis field alone', () => {
    expect(applyEventLayer(base, layerOf(events), { xField: other, yField: temp, data: cellData })).toBe(base);
  });

  it('uses horizontal rules when the events sit on Y', () => {
    const options = applyEventLayer(base, layerOf(events, { showLabels: false, dashed: false }, { ...spec, axis: 'y' }), {
      xField: temp, yField: ts, data: cellData,
    });
    expect(types(options)).toEqual(['ruleY', 'line', 'ruleY']);
    expect(marksOf(options)[2].opts.strokeDasharray).toBeUndefined();
  });

  it('notes a loading, failed or truncated layer', () => {
    const note = (layer: EventLayerContext) => {
      const marks = marksOf(applyEventLayer(base, layer, { xField: ts, yField: temp, data: cellData }));
      return marks[marks.length - 1].data;
    };
    expect(note({ ...layerOf([]), rows: { status: 'loading' } })).toEqual([EVENT_LAYER_LOADING_NOTE]);
    expect(note({ ...layerOf([]), rows: { status: 'failed' } })).toEqual([EVENT_LAYER_FAILED_NOTE]);
    expect(note({ ...layerOf(events), truncated: true })).toEqual([EVENT_LAYER_TRUNCATED_NOTE]);
  });

  it('draws bands under the chart and labels on top in bands mode', () => {
    const options = applyEventLayer(base, layerOf(events, { mode: 'bands' }), { xField: ts, yField: temp, data: cellData });
    expect(types(options)).toEqual(['rect', 'rect', 'line', 'text']);
    const [even, odd] = marksOf(options);
    expect(even.data.map((b: any) => b.name)).toEqual(['warmup', 'cooldown']);
    expect(odd.data.map((b: any) => b.name)).toEqual(['load']);
    expect(even.opts.fillOpacity).not.toBe(odd.opts.fillOpacity);
    expect(even.opts).toEqual(expect.objectContaining({ x1: 'ts', x2: '__eventBandEnd' }));
    expect(renderedTooltip(odd, 0)[0]).toEqual(expect.objectContaining({ formattedValue: 'load' }));
  });
});

describe('eventBands', () => {
  it('runs each band to the next event and the last one to the largest position of the cell', () => {
    expect(eventBands(events, 'ts', cellData).map((b) => [b.ts, b.__eventBandEnd])).toEqual([[10, 20], [20, 30], [30, 40]]);
  });

  it('gives no band to events at the same position or past the data', () => {
    const tied = [{ ts: 10, name: 'a' }, { ts: 10, name: 'b' }, { ts: 50, name: 'c' }];
    expect(eventBands(tied, 'ts', cellData).map((b) => b.name)).toEqual(['b']);
  });

  it('keeps Dates as Dates', () => {
    const day = (d: number) => new Date(Date.UTC(2026, 0, d));
    const bands = eventBands([{ ts: day(1), name: 'a' }], 'ts', [{ ts: day(3) }, { ts: day(2) }]);
    expect(bands[0].__eventBandEnd).toEqual(day(3));
  });
});

describe('eventLayerForFacetCell', () => {
  const rows = [
    { ts: 1, name: 'all', device: null },
    { ts: 2, name: 'd1 only', device: 'd1' },
    { ts: 3, name: 'd2 only', device: 'd2' },
  ];
  const layer = layerOf(rows, {}, { ...spec, facetFields: [device] });

  it("keeps the cell's events and the events without a facet value", () => {
    const cell = { rowFacetFields: [device], rowValues: ['d1'], colFacetFields: [], colValues: [] };
    const filtered = eventLayerForFacetCell(layer, cell)!;
    expect((filtered.rows as any).rows.map((r: any) => r.name)).toEqual(['all', 'd1 only']);
  });

  it('keeps every event outside facets', () => {
    expect(eventLayerForFacetCell(layer, undefined)).toBe(layer);
  });
});
