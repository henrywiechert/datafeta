// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useMapViewBinning
 *
 * Bin width following the zoom: while a binned map with an automatic width is
 * zoomed in, its bins get finer and its query is limited to the view plus a
 * margin (see nextMapViewBinning). Reads the committed pan/zoom viewport, so a
 * gesture re-queries at most once, when it settles.
 *
 * Single-cell maps only: facet cells pan independently but share one query,
 * and finer bins for one cell would cut the others to its region.
 */

import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ViewportController } from '../../ChartGrid/viewport/viewportController';
import { cellViewportKey } from '../../../../observable-plot-generator/viewport/chartViewport';
import { MAP_SINGLE_PLOT_ID, mapSpaceToGeoBounds } from '../../../../utils/mapUtils';
import type { MapViewBounds } from '../../../../types';
import {
  nextMapViewBinning,
  type MapBinningSpec,
  type MapViewBinning,
} from '../../../../viewPlanner/mapBinning';

export interface UseMapViewBinningProps {
  viewportController?: ViewportController;
  /** The map's binning before the view is applied; undefined when not binned. */
  binning?: MapBinningSpec;
  /** Width of the whole data's bins (automatic); null for a fixed width or while unknown. */
  homeWidth: number | null;
  /** The map has facet cells (each with its own view). */
  faceted: boolean;
}

/** The committed view of the single map cell, as a primitive snapshot ('' = none). */
function viewSnapshot(controller: ViewportController, lonColumn: string, latColumn: string): string {
  const committed = controller.getCommitted();
  const x = committed[cellViewportKey(lonColumn, MAP_SINGLE_PLOT_ID)];
  const y = committed[cellViewportKey(latColumn, MAP_SINGLE_PLOT_ID)];
  return x && y ? [x.min, x.max, y.min, y.max].join(',') : '';
}

const noSubscription = () => () => {};

export function useMapViewBinning({
  viewportController,
  binning,
  homeWidth,
  faceted,
}: UseMapViewBinningProps): MapViewBinning | null {
  const lonColumn = binning?.lonField.columnName;
  const latColumn = binning?.latField.columnName;
  const active = !!viewportController && !!lonColumn && !!latColumn && homeWidth !== null && !faceted;

  const subscribe = active ? viewportController!.subscribeCommitted : noSubscription;
  const getSnapshot = useCallback(
    () => (active ? viewSnapshot(viewportController!, lonColumn!, latColumn!) : ''),
    [active, viewportController, lonColumn, latColumn],
  );
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);

  const view = useMemo((): MapViewBounds | null => {
    if (!snapshot) return null;
    const [xMin, xMax, yMin, yMax] = snapshot.split(',').map(Number);
    return mapSpaceToGeoBounds([xMin, yMin, xMax, yMax]);
  }, [snapshot]);

  // Kept between renders so a view inside the last region and width keeps it.
  const currentRef = useRef<MapViewBinning | null>(null);
  return useMemo(() => {
    const next = active ? nextMapViewBinning(currentRef.current, view, homeWidth) : null;
    currentRef.current = next;
    return next;
  }, [active, view, homeWidth]);
}
