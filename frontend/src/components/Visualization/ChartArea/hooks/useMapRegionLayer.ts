// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useMapRegionLayer
 *
 * The rows of a map's region layer (viewPlanner/mapRegionLayer): a side query
 * grouped by the Regions field and the facet fields, with the Fill by field and
 * the sheet's filters, as the same sheet would query for a choropleth. The
 * points stay the main query; pan/zoom does not re-run this one.
 *
 * Results are cached per query; a cached result is returned in the same
 * render, so switching back to a sheet or undoing does not flash "loading".
 * A data refresh (`clearMapRegionLayerCache`) queries again.
 */

import { useEffect, useMemo, useState } from 'react';
import { apiService } from '../../../../apiService';
import { buildQuery } from '../../../../queryBuilder/queryBuilder';
import type { FilterConfig, QueryDescription, VirtualColumnDefinition, VirtualTableDefinition } from '../../../../types';
import { buildViewSpec } from '../../../../viewPlanner';
import { mapRegionLayerViewInput, type MapRegionLayerSpec } from '../../../../viewPlanner/mapRegionLayer';
import { postProcessQueryResult } from './queryExecutorPlan';

export type MapRegionLayerRows =
  | { status: 'loading' }
  | { status: 'ready'; rows: any[] }
  | { status: 'failed' };

export interface UseMapRegionLayerProps {
  layer: MapRegionLayerSpec | undefined;
  selectedTable: string | null;
  selectedDatabase: string | null;
  filterConfigurations: Record<string, FilterConfig>;
  virtualTable: VirtualTableDefinition | null;
  virtualColumns: VirtualColumnDefinition[];
}

/** Recent layers (a few sheets' worth): rows by query. */
const CACHE_MAX = 16;
const cache = new Map<string, any[]>();
let cacheGeneration = 0;

/** Drops cached layers, so the next render queries them again (data refresh). */
export function clearMapRegionLayerCache(): void {
  cache.clear();
  cacheGeneration += 1;
}

function remember(key: string, rows: any[]): void {
  cache.delete(key);
  cache.set(key, rows);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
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
  const { layer, selectedTable, selectedDatabase, filterConfigurations, virtualTable, virtualColumns } = args;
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
}: UseMapRegionLayerProps): MapRegionLayerRows | null {
  const queryDesc = useMemo(
    () => (layer && selectedTable
      ? buildMapRegionLayerQuery({ layer, selectedTable, selectedDatabase, filterConfigurations, virtualTable, virtualColumns })
      : null),
    [layer, selectedTable, selectedDatabase, filterConfigurations, virtualTable, virtualColumns],
  );
  const queryKey = queryDesc ? JSON.stringify(queryDesc) : null;
  const key = queryKey === null ? null : `${cacheGeneration}:${queryKey}`;

  const [state, setState] = useState<{ key: string; rows: any[] | null } | null>(null);

  useEffect(() => {
    if (key === null || queryKey === null || !queryDesc || !layer) return;
    if (cache.has(queryKey)) return;

    const controller = new AbortController();
    apiService
      .executeQuery(queryDesc, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.error) throw new Error(result.error);
        const fields = [layer.regionField, ...(layer.colorField ? [layer.colorField] : []), ...layer.xFacetFields, ...layer.yFacetFields];
        const rows = postProcessQueryResult({ result, fieldsForRemapping: fields, samplingBudget: null }).rows ?? [];
        remember(queryKey, rows);
        setState({ key, rows });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.warn('Map region layer: query failed', error);
        setState({ key, rows: null });
      });

    return () => controller.abort();
    // `key` covers every query input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const cached = queryKey !== null ? cache.get(queryKey) : undefined;
  const rows = cached ?? (state && state.key === key ? state.rows : undefined);
  const status = key === null ? null : rows === undefined ? 'loading' : rows === null ? 'failed' : 'ready';
  // Stable between renders: the chart regenerates when this changes.
  return useMemo((): MapRegionLayerRows | null => {
    if (status === null) return null;
    return status === 'ready' ? { status, rows: rows as any[] } : { status };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, rows]);
}
