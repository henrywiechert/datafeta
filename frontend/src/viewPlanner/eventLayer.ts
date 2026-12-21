// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Event layer: the values of the Events field drawn at their position on the
 * chart's continuous axis (a line per event, or a band from each to the next).
 *
 * Event rows usually carry nothing else the chart plots: a measurement table
 * and an event table stacked into one, sharing only the timestamp. So the
 * events come from a side query of their own, a "layer". The main query cannot
 * carry them: its sampling drops the few event rows, its grouping merges them,
 * and its filters on the plotted columns remove them (their values there are
 * NULL). The main query is not changed by the layer.
 *
 * The side query selects the position, the Events field and the facet fields,
 * but keeps only the filters on the position and Events columns. Facet cells
 * are matched in the browser, where an event without a facet value (NULL)
 * belongs to every cell; a SQL facet filter would drop those events.
 */

import type { Field, FilterConfig } from '../types';

/** Events drawn at most; the query asks for one more to tell when there are more. */
export const EVENT_LAYER_MAX_EVENTS = 2000;

export interface EventLayerSpec {
  eventField: Field;
  /** The in-pane continuous dimension the events sit on, as used on its axis. */
  positionField: Field;
  axis: 'x' | 'y';
  /** The discrete axis fields (facets), so each event can be matched to its facet cells. */
  facetFields: Field[];
}

function isPositionField(field: Field): boolean {
  return field.type === 'dimension' && field.flavour === 'continuous';
}

/**
 * The event layer of a view, undefined without an Events field or without a
 * continuous dimension on an axis (X first, else Y). Expects active (not
 * disabled) axis fields.
 */
export function planEventLayer(
  eventField: Field | null | undefined,
  axes: { x: Field[]; y: Field[] },
): EventLayerSpec | undefined {
  if (!eventField) return undefined;
  const onX = axes.x.find(isPositionField);
  const positionField = onX ?? axes.y.find(isPositionField);
  if (!positionField) return undefined;
  const isFacet = (field: Field) => field.flavour === 'discrete';
  return {
    eventField,
    positionField,
    axis: onX ? 'x' : 'y',
    facetFields: [
      ...axes.x.filter(isFacet).map((field) => ({ ...field, axis: 'x' as const })),
      ...axes.y.filter(isFacet).map((field) => ({ ...field, axis: 'y' as const })),
    ],
  };
}

/**
 * The sheet's filters the layer's query applies: those on the position and the
 * Events column (brush zoom included). Filters on other columns would remove
 * the events, whose values there are NULL; aggregate filters do not apply to
 * an ungrouped list of events.
 */
export function eventLayerFilterConfigurations(
  layer: EventLayerSpec,
  filterConfigurations: Record<string, FilterConfig>,
): Record<string, FilterConfig> {
  const columns = new Set([layer.positionField.columnName, layer.eventField.columnName]);
  return Object.fromEntries(
    Object.entries(filterConfigurations).filter(
      ([, config]) => config.type !== 'measure' && columns.has(config.columnName),
    ),
  );
}
