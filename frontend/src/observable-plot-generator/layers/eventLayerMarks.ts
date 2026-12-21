// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Event Layer Marks
 *
 * Draws the event layer (viewPlanner/eventLayer) in a cell whose axis on the
 * layer's side is the layer's position field: a rule at each event, or a band
 * from each event to the next (phases), each labelled with its value at the
 * frame edge. Bands go under the chart's marks and alternate two opacities so
 * neighbouring phases stay apart; rules and labels go on top. All are clipped
 * to the frame and kept out of series highlighting. Hovering an event (near
 * its line, or anywhere in its band) shows its value and position in the
 * chart's tooltip, with the event's own row (see ownTooltipRender).
 */

import * as Plot from '@observablehq/plot';
import type { Field, TooltipField } from '../../types';
import { getFieldDisplayName, getResultColumnName, normalizeTimelineData } from '../../utils/fieldUtils';
import { EVENT_LAYER_MAX_EVENTS } from '../../viewPlanner/eventLayer';
import { mapNoteMark } from '../chartTypes/mapFrame';
import type { FacetCellContext } from '../faceting/facetTypes';
import { filterRowsByFacets } from '../faceting/facetUtils';
import { ruleLabelMark } from '../overlays/referenceLines';
import { OVERLAY_NO_HIGHLIGHT_CLASS } from '../overlays/types';
import { formatTooltipValue, ownTooltipRender } from '../utils/tooltipUtils';
import type { EventLayerContext, EventLayerParams } from './types';

export const EVENT_LAYER_LOADING_NOTE = 'Loading events…';
export const EVENT_LAYER_FAILED_NOTE = 'Events could not be loaded';
export const EVENT_LAYER_TRUNCATED_NOTE = `Showing the first ${EVENT_LAYER_MAX_EVENTS.toLocaleString('en-US')} events`;

export const EVENT_LAYER_CLASS = 'event-layer';
const CLASS_NAME = `overlay-no-tooltip ${OVERLAY_NO_HIGHLIGHT_CLASS} ${EVENT_LAYER_CLASS}`;
const BAND_OPACITIES = [0.08, 0.16] as const;
const BAND_END_KEY = '__eventBandEnd';
const HOVER_RULE_WIDTH_PX = 9;

/** Number of a position value for ordering; valueOf keeps a PreciseDate's µs. */
function positionNumber(value: any): number | null {
  if (value instanceof Date) return value.valueOf();
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function keyPart(value: any): any {
  return value instanceof Date ? value.valueOf() : value;
}

/**
 * The layer with its rows ready to draw: timeline positions as Dates (like the
 * chart's rows), each event once, in position order, at most
 * EVENT_LAYER_MAX_EVENTS of them; `truncated` when the query hit its limit.
 */
export function prepareEventLayer(layer: EventLayerContext | null | undefined): EventLayerContext | null {
  if (!layer) return null;
  if (layer.rows.status !== 'ready') return layer;
  const { spec } = layer;
  const positionColumn = getResultColumnName(spec.positionField);
  const eventColumn = getResultColumnName(spec.eventField);
  const keyColumns = [positionColumn, eventColumn, ...spec.facetFields.map(getResultColumnName)];

  const seen = new Set<string>();
  const events: any[] = [];
  for (const row of normalizeTimelineData(layer.rows.rows, [spec.positionField, ...spec.facetFields])) {
    if (positionNumber(row[positionColumn]) === null || row[eventColumn] == null) continue;
    const key = JSON.stringify(keyColumns.map((column) => keyPart(row[column])));
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(row);
  }
  events.sort((a, b) => positionNumber(a[positionColumn])! - positionNumber(b[positionColumn])!);

  return {
    ...layer,
    rows: { status: 'ready', rows: events.slice(0, EVENT_LAYER_MAX_EVENTS) },
    truncated: layer.rows.rows.length > EVENT_LAYER_MAX_EVENTS,
  };
}

/**
 * The layer with only the events of one facet cell. An event without a value
 * for a facet field belongs to every cell of that field.
 */
export function eventLayerForFacetCell(
  layer: EventLayerContext | null | undefined,
  cell: FacetCellContext | undefined,
): EventLayerContext | null {
  if (!layer) return null;
  if (!cell || layer.rows.status !== 'ready') return layer;
  const rows = filterRowsByFacets(layer.rows.rows, cell.rowFacetFields, cell.rowValues, cell.colFacetFields, cell.colValues, true);
  return { ...layer, rows: { status: 'ready', rows } };
}

/** The largest position in `rows`, as the value itself (a Date stays a Date). */
function maxPosition(rows: any[], column: string): any {
  let best: any = undefined;
  let bestNumber = -Infinity;
  for (const row of rows) {
    const n = positionNumber(row?.[column]);
    if (n !== null && n > bestNumber) {
      bestNumber = n;
      best = row[column];
    }
  }
  return best;
}

/**
 * One band per event, from it to the next event; the last one to the cell's
 * largest position. Events at the same position give no band.
 */
export function eventBands(events: any[], positionColumn: string, cellData: any[]): any[] {
  const dataEnd = maxPosition(cellData, positionColumn);
  const bands: any[] = [];
  events.forEach((event, i) => {
    const end = i + 1 < events.length ? events[i + 1][positionColumn] : dataEnd;
    const startNumber = positionNumber(event[positionColumn]);
    const endNumber = positionNumber(end);
    if (startNumber === null || endNumber === null || endNumber <= startNumber) return;
    bands.push({ ...event, [BAND_END_KEY]: end });
  });
  return bands;
}

/**
 * The hover tooltip of an event: its value and position. Without a source
 * field, so the pinned tooltip offers no filter on the event field, which
 * would also drop the chart's own rows (their event value is empty).
 */
function eventTooltipFields(spec: EventLayerContext['spec']): (row: any) => TooltipField[] {
  const field = (source: Field) => {
    const column = getResultColumnName(source);
    return (row: any): TooltipField => ({
      label: getFieldDisplayName(source),
      value: row[column],
      formattedValue: formatTooltipValue(row[column], source),
    });
  };
  const event = field(spec.eventField);
  const position = field(spec.positionField);
  return (row) => [event(row), position(row)];
}

function bandMarks(
  bands: any[],
  positionColumn: string,
  params: EventLayerParams,
  onY: boolean,
  tooltip: (row: any) => TooltipField[],
): Plot.Markish[] {
  return BAND_OPACITIES.map((opacity, parity) => {
    const rows = bands.filter((_, i) => i % 2 === parity);
    return Plot.rect(rows, {
      [onY ? 'y1' : 'x1']: positionColumn,
      [onY ? 'y2' : 'x2']: BAND_END_KEY,
      fill: params.color,
      fillOpacity: opacity,
      clip: true,
      className: CLASS_NAME,
      render: ownTooltipRender(rows, tooltip),
    } as any);
  });
}

/** An invisible wide rule per event, under the chart's marks: their tooltips win where they overlap. */
function hoverRuleMark(
  events: any[],
  positionColumn: string,
  onY: boolean,
  tooltip: (row: any) => TooltipField[],
): Plot.Markish {
  const options = {
    [onY ? 'y' : 'x']: positionColumn,
    stroke: 'transparent',
    strokeWidth: HOVER_RULE_WIDTH_PX,
    clip: true,
    className: CLASS_NAME,
    render: ownTooltipRender(events, tooltip),
  } as any;
  return onY ? Plot.ruleY(events, options) : Plot.ruleX(events, options);
}

function ruleMark(events: any[], positionColumn: string, params: EventLayerParams, onY: boolean): Plot.Markish {
  const options = {
    [onY ? 'y' : 'x']: positionColumn,
    stroke: params.color,
    strokeWidth: params.strokeWidth,
    ...(params.dashed && { strokeDasharray: '4,3' }),
    clip: true,
    className: CLASS_NAME,
  } as any;
  return onY ? Plot.ruleY(events, options) : Plot.ruleX(events, options);
}

/**
 * `options` with the event layer drawn in, when the cell's field on the
 * layer's axis is the layer's position field; else `options` unchanged.
 * `cell.data` are the cell's rows: the last band ends at their largest position.
 */
export function applyEventLayer(
  options: Plot.PlotOptions,
  layer: EventLayerContext,
  cell: { xField: Field; yField: Field; data: any[] },
): Plot.PlotOptions {
  const { spec, params, rows } = layer;
  const onY = spec.axis === 'y';
  const cellField = onY ? cell.yField : cell.xField;
  const positionColumn = getResultColumnName(spec.positionField);
  if (cellField.type !== 'dimension' || getResultColumnName(cellField) !== positionColumn) return options;

  const under: Plot.Markish[] = [];
  const over: Plot.Markish[] = [];
  if (rows.status === 'ready' && rows.rows.length > 0) {
    const tooltip = eventTooltipFields(spec);
    if (params.mode === 'bands') {
      under.push(...bandMarks(eventBands(rows.rows, positionColumn, cell.data), positionColumn, params, onY, tooltip));
    } else {
      under.push(hoverRuleMark(rows.rows, positionColumn, onY, tooltip));
      over.push(ruleMark(rows.rows, positionColumn, params, onY));
    }
    if (params.showLabels) {
      over.push(ruleLabelMark(rows.rows, {
        onY,
        value: positionColumn,
        text: getResultColumnName(spec.eventField),
        fill: params.color,
        className: CLASS_NAME,
      }));
    }
  }
  const note = rows.status === 'loading'
    ? EVENT_LAYER_LOADING_NOTE
    : rows.status === 'failed'
      ? EVENT_LAYER_FAILED_NOTE
      : layer.truncated ? EVENT_LAYER_TRUNCATED_NOTE : null;
  if (note) over.push(mapNoteMark(note));
  if (under.length === 0 && over.length === 0) return options;

  return { ...options, marks: [...under, ...(options.marks ?? []), ...over] };
}
