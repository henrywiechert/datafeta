// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useEventLayer
 *
 * The rows of a chart's event layer (viewPlanner/eventLayer): each distinct
 * position and value of the Events field where that field is set, in position
 * order. The main query is untouched; pan/zoom does not re-run this one.
 *
 * Caching and refresh: see useLayerQuery.
 */

import { useMemo } from 'react';
import { buildQuery } from '../../../../queryBuilder/queryBuilder';
import { getResultColumnName } from '../../../../utils/fieldUtils';
import type { LayerRows } from '../../../../observable-plot-generator/layers/types';
import type { FilterConfig, QueryDescription, VirtualColumnDefinition, VirtualTableDefinition } from '../../../../types';
import {
  EVENT_LAYER_MAX_EVENTS,
  eventLayerFilterConfigurations,
  type EventLayerSpec,
} from '../../../../viewPlanner/eventLayer';
import { useLayerQuery } from './useLayerQuery';

export interface UseEventLayerProps {
  layer: EventLayerSpec | undefined;
  selectedTable: string | null;
  selectedDatabase: string | null;
  filterConfigurations: Record<string, FilterConfig>;
  virtualTable: VirtualTableDefinition | null;
  virtualColumns: VirtualColumnDefinition[];
}

/** The layer's query; null when it cannot run. */
export function buildEventLayerQuery(args: {
  layer: EventLayerSpec;
  selectedTable: string;
  selectedDatabase: string | null;
  filterConfigurations: Record<string, FilterConfig>;
  virtualTable: VirtualTableDefinition | null;
  virtualColumns: VirtualColumnDefinition[];
}): QueryDescription | null {
  const { layer, selectedTable, selectedDatabase, filterConfigurations, virtualTable, virtualColumns } = args;
  const { positionField, eventField, axis, facetFields } = layer;
  // Dimensions only, grouped: each event once per facet value.
  const query = buildQuery({
    fields: [{ ...positionField, axis }, eventField, ...facetFields],
    selectedTable,
    selectedDatabase: selectedDatabase || undefined,
    filterConfigurations: eventLayerFilterConfigurations(layer, filterConfigurations),
    virtualTable,
    virtualColumns,
    queryMode: 'aggregated',
  });
  if (!query) return null;
  const positionColumn = getResultColumnName(positionField);
  return {
    ...query,
    filters: [...(query.filters ?? []), { field: eventField.columnName, operator: 'is not null', value: null }],
    // In position order, so a capped result keeps the earliest events.
    orderBy: (query.orderBy ?? []).filter((order) => order.field === positionColumn),
    limit: EVENT_LAYER_MAX_EVENTS + 1,
  };
}

export function useEventLayer({
  layer,
  selectedTable,
  selectedDatabase,
  filterConfigurations,
  virtualTable,
  virtualColumns,
}: UseEventLayerProps): LayerRows | null {
  const queryDesc = useMemo(
    () => (layer && selectedTable
      ? buildEventLayerQuery({ layer, selectedTable, selectedDatabase, filterConfigurations, virtualTable, virtualColumns })
      : null),
    [layer, selectedTable, selectedDatabase, filterConfigurations, virtualTable, virtualColumns],
  );
  const fieldsForRemapping = useMemo(
    () => (layer ? [layer.positionField, layer.eventField, ...layer.facetFields] : []),
    [layer],
  );
  return useLayerQuery(queryDesc, fieldsForRemapping, 'Event layer');
}
