// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Overlay availability
 *
 * Predicts which overlays would take effect on the chart the generator renders
 * for a given field/chart-type configuration, so the Overlays panel only
 * offers those. Overlays are only applied to cartesian cells, so this is the
 * cell prediction (see grid/cartesianCellPrediction) filtered by
 * `OVERLAY_META.applicableTo` per cell, exactly as `applyOverlays`.
 */

import {
  CartesianCellPredictionInput,
  predictCartesianCells,
} from '../grid/cartesianCellPrediction';
import { OVERLAY_META, OverlayConfig, OverlayType, WORKS_ON_STACKED_SERIES, cellChartTypeToUserType, countsRows } from './types';

export type OverlayAvailabilityInput = CartesianCellPredictionInput & {
  /** The line chart stacks several series (see `stacksLineSeries`). */
  stacksSeries?: boolean;
};

/** Overlay types that would draw marks on at least one rendered cell. */
export function getAvailableOverlayTypes(input: OverlayAvailabilityInput): Set<OverlayType> {
  const available = new Set<OverlayType>();
  for (const cell of predictCartesianCells(input)) {
    const cellType = cellChartTypeToUserType(cell.cellChartType);
    for (const meta of OVERLAY_META) {
      if (!meta.applicableTo.has(cellType)) continue;
      if (input.stacksSeries && cellType === 'line' && !cell.sharesPane && !WORKS_ON_STACKED_SERIES.has(meta.type)) continue;
      available.add(meta.type);
    }
  }
  return available;
}

/** Whether the chart draws an overlay that needs every row, see `countsRows`. */
export function drawsOverlayThatCountsRows(overlays: OverlayConfig[], input: OverlayAvailabilityInput): boolean {
  const counting = overlays.filter(countsRows);
  if (counting.length === 0) return false;
  const available = getAvailableOverlayTypes(input);
  return counting.some((overlay) => available.has(overlay.type));
}
