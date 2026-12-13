// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useMapAutoBinWidth
 *
 * A binned map without a fixed width needs one from the data: a filtered
 * MIN/MAX query on lon/lat gives the extent, and the width is a nice step
 * (rounded up) giving at most MAP_MAX_BINS bins on the longer side.
 * Results are cached per table, fields and filters. Measure (HAVING) filters
 * are left out: they cannot apply to a raw extent query.
 */

import { useEffect, useState } from 'react';
import { apiService } from '../../../../apiService';
import { convertFilterConfigsToFilters } from '../../../../queryBuilder/queryBuilder';
import { roundToNiceNumber } from '../../../../utils/binningUtils';
import type { QueryDescription, VirtualColumnDefinition, VirtualTableDefinition } from '../../../../types';
import type { MapBinningSpec } from '../../../../viewPlanner/mapBinning';

export const MAP_MAX_BINS = 64;

export type MapAutoBinWidth =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; width: number }
  | { status: 'failed' };

export interface UseMapAutoBinWidthProps {
  binning?: MapBinningSpec;
  fixedWidth: number | null;
  selectedTable: string | null;
  selectedDatabase: string | null;
  filterConfigurations: Record<string, any>;
  virtualTable: VirtualTableDefinition | null;
  virtualColumns: VirtualColumnDefinition[];
}

/** Nice bin width for a lon/lat extent, or null when there is no usable extent. */
export function autoBinWidthForExtent(lonSpan: number, latSpan: number): number | null {
  const span = Math.max(lonSpan, latSpan);
  if (!Number.isFinite(span) || span <= 0) return null;
  return roundToNiceNumber(span / MAP_MAX_BINS);
}

const cache = new Map<string, number | null>();

export function clearMapAutoBinWidthCache(): void {
  cache.clear();
}

export function useMapAutoBinWidth({
  binning,
  fixedWidth,
  selectedTable,
  selectedDatabase,
  filterConfigurations,
  virtualTable,
  virtualColumns,
}: UseMapAutoBinWidthProps): MapAutoBinWidth {
  const needed = !!binning && binning.width === null && fixedWidth === null && !!selectedTable;
  const lonColumn = binning?.lonField.columnName;
  const latColumn = binning?.latField.columnName;

  const key = needed
    ? JSON.stringify([
        selectedTable,
        selectedDatabase,
        lonColumn,
        latColumn,
        // Measure filters (HAVING) do not apply to the extent query.
        Object.values(filterConfigurations).filter((cfg: any) => cfg?.type !== 'measure'),
        virtualTable,
        virtualColumns,
      ])
    : null;

  const [state, setState] = useState<{ key: string; width: number | null } | null>(null);

  useEffect(() => {
    if (key === null || !selectedTable || !lonColumn || !latColumn) return;
    if (cache.has(key)) {
      setState({ key, width: cache.get(key) ?? null });
      return;
    }

    const controller = new AbortController();
    const nonMeasure = Object.fromEntries(
      Object.entries(filterConfigurations).filter(([, cfg]: [string, any]) => cfg?.type !== 'measure'),
    );
    const filters = convertFilterConfigsToFilters(nonMeasure);
    const queryDesc: QueryDescription = {
      target_table: selectedTable,
      target_database: selectedDatabase || undefined,
      measures: [
        { field: lonColumn, aggregation: 'min', alias: 'lon_min' },
        { field: lonColumn, aggregation: 'max', alias: 'lon_max' },
        { field: latColumn, aggregation: 'min', alias: 'lat_min' },
        { field: latColumn, aggregation: 'max', alias: 'lat_max' },
      ],
      filters: filters.length > 0 ? filters : undefined,
      virtual_table: virtualTable || undefined,
      virtual_columns: virtualColumns.length > 0 ? virtualColumns : undefined,
    };

    apiService
      .executeQuery(queryDesc, controller.signal)
      .then((result) => {
        const row = result.rows?.[0];
        const num = (v: unknown) => (v === null || v === undefined || v === '' ? NaN : Number(v));
        const width = row
          ? autoBinWidthForExtent(num(row.lon_max) - num(row.lon_min), num(row.lat_max) - num(row.lat_min))
          : null;
        cache.set(key, width);
        setState({ key, width });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.warn('Map bin width: extent query failed', error);
        setState({ key, width: null });
      });

    return () => controller.abort();
    // `key` covers every query input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (key === null) return { status: 'idle' };
  if (!state || state.key !== key) return { status: 'loading' };
  return state.width === null ? { status: 'failed' } : { status: 'ready', width: state.width };
}
