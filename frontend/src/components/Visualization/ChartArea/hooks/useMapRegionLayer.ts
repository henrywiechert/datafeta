// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useMapRegionLayer
 *
 * The rows of a map's region layer (viewPlanner/mapRegionLayer): a side query
 * grouped by the Regions field and the facet fields, with the Fill by field and
 * the sheet's filters, as the same sheet would query for a choropleth. The
 * points stay the main query; pan/zoom does not re-run this one.
 *
 * Caching and refresh: see useLayerQuery.
 */

import { useMemo } from 'react';
import { buildQuery } from '../../../../queryBuilder/queryBuilder';
import type { FilterConfig, QueryDescription, VirtualColumnDefinition, VirtualTableDefinition } from '../../../../types';
import { buildViewSpec } from '../../../../viewPlanner';
import { mapRegionLayerFilters, mapRegionLayerViewInput, type MapRegionLayerSpec } from '../../../../viewPlanner/mapRegionLayer';
import type { LayerRows } from '../../../../observable-plot-generator/layers/types';
import { useLayerQuery } from './useLayerQuery';

export interface UseMapRegionLayerProps {
  layer: MapRegionLayerSpec | undefined;
  selectedTable: string | null;
  selectedDatabase: string | null;
  filterConfigurations: Record<string, FilterConfig>;
  virtualTable: VirtualTableDefinition | null;
  virtualColumns: VirtualColumnDefinition[];
}

/** The layer's query, as the sheet would run it as a choropleth; null when it cannot run. */
export function buildMapRegionLayerQuery(args: {
  layer: MapRegionLayerSpec;
  selectedTable: string;
  selectedDatabase: string | null;
  filterConfigurations: Record<string, FilterConfig>;
  virtualTable: VirtualTableDefinition | null;
  virtualColumns: VirtualColumnDefinition[];
}): QueryDescription | null {
  const { layer, selectedTable, selectedDatabase, virtualTable, virtualColumns } = args;
  const filterConfigurations = mapRegionLayerFilters(layer, args.filterConfigurations);
  const viewSpec = buildViewSpec(mapRegionLayerViewInput(layer, filterConfigurations, virtualColumns));
  if (viewSpec.queryFields.length === 0) return null;
  return buildQuery({
    fields: viewSpec.queryFields,
    selectedTable,
    selectedDatabase: selectedDatabase || undefined,
    filterConfigurations,
    virtualTable,
    virtualColumns,
    globalChartType: 'map',
    axes: viewSpec.axes,
    colorField: layer.colorField,
    queryMode: viewSpec.queryMode,
  });
}

export function useMapRegionLayer({
  layer,
  selectedTable,
  selectedDatabase,
  filterConfigurations,
  virtualTable,
  virtualColumns,
}: UseMapRegionLayerProps): LayerRows | null {
  const queryDesc = useMemo(
    () => (layer && selectedTable
      ? buildMapRegionLayerQuery({ layer, selectedTable, selectedDatabase, filterConfigurations, virtualTable, virtualColumns })
      : null),
    [layer, selectedTable, selectedDatabase, filterConfigurations, virtualTable, virtualColumns],
  );
  const fieldsForRemapping = useMemo(
    () => (layer
      ? [layer.regionField, ...(layer.colorField ? [layer.colorField] : []), ...layer.xFacetFields, ...layer.yFacetFields]
      : []),
    [layer],
  );
  return useLayerQuery(queryDesc, fieldsForRemapping, 'Map region layer');
}
