// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useLayerQuery
 *
 * Runs a layer's side query: rows a chart draws next to its main query (a
 * map's region fills, a line chart's events), queried on their own so the main
 * query's sampling, binning and grouping do not touch them.
 *
 * Results are cached per query; a cached result is returned in the same
 * render, so switching back to a sheet or undoing does not flash "loading".
 * A data refresh (`clearLayerQueryCache`) queries again.
 */

import { useEffect, useMemo, useState } from 'react';
import { apiService } from '../../../../apiService';
import type { LayerRows } from '../../../../observable-plot-generator/layers/types';
import type { Field, QueryDescription } from '../../../../types';
import { postProcessQueryResult } from './queryExecutorPlan';

/** Recent layers (a few sheets' worth): rows by query. */
const CACHE_MAX = 16;
const cache = new Map<string, any[]>();
let cacheGeneration = 0;

/** Drops cached layers, so the next render queries them again (data refresh). */
export function clearLayerQueryCache(): void {
  cache.clear();
  cacheGeneration += 1;
}

function remember(key: string, rows: any[]): void {
  cache.delete(key);
  cache.set(key, rows);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}

/**
 * The rows of `queryDesc`, null without a query. `fieldsForRemapping` are the
 * fields whose result columns are renamed to the names the chart reads;
 * `label` names the layer in the warning of a failed query.
 *
 * Queried over Arrow like the main query, so values decode the same way (a
 * timestamp arrives as the same Date the main rows carry, not as a string).
 */
export function useLayerQuery(
  queryDesc: QueryDescription | null,
  fieldsForRemapping: Field[],
  label: string,
): LayerRows | null {
  const queryKey = queryDesc ? JSON.stringify(queryDesc) : null;
  const key = queryKey === null ? null : `${cacheGeneration}:${queryKey}`;

  const [state, setState] = useState<{ key: string; rows: any[] | null } | null>(null);

  useEffect(() => {
    if (key === null || queryKey === null || !queryDesc) return;
    if (cache.has(queryKey)) return;

    const controller = new AbortController();
    apiService
      .executeQueryArrow(queryDesc, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.error) throw new Error(result.error);
        const rows = postProcessQueryResult({ result, fieldsForRemapping, samplingBudget: null }).rows ?? [];
        remember(queryKey, rows);
        setState({ key, rows });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.warn(`${label}: query failed`, error);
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
  return useMemo((): LayerRows | null => {
    if (status === null) return null;
    return status === 'ready' ? { status, rows: rows as any[] } : { status };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, rows]);
}
