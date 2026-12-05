// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useMemo } from 'react';
import { VERTICAL_SCROLLBAR_GUTTER_PX } from '../../../../config/chartLayoutConfig';
import { GridResultModel } from '../../../../observable-plot-generator/gridModel';
import { CellSizeOverrides } from './useCellSizeOverrides';
import { LayoutCalculations } from './useChartGridLayout';
import { Dimensions } from './useContainerDimensions';
import { getUniformCellSizeConstraints } from '../utils/uniformCellSizing';

export interface HeatmapSizeToolbarState {
  currentColumnWidth: number | null;
  currentRowHeight: number | null;
  canResize: boolean;
  hasOverrides: boolean;
  decreaseColumnWidth: () => void;
  increaseColumnWidth: () => void;
  decreaseRowHeight: () => void;
  increaseRowHeight: () => void;
  /** Drops the manual size so the heatmap fills its space again. */
  fitToView: () => void;
}

const HEATMAP_SHRINK_FACTOR = 0.7;
const HEATMAP_GROW_FACTOR = 1.4;

interface UseHeatmapSizeToolbarArgs {
  enabled: boolean;
  grid: GridResultModel | null;
  layoutCalcs: LayoutCalculations | null;
  containerDimensions: Dimensions;
  cellSizeOverrides: CellSizeOverrides;
}

export function useHeatmapSizeToolbar({
  enabled,
  grid,
  layoutCalcs,
  containerDimensions,
  cellSizeOverrides,
}: UseHeatmapSizeToolbarArgs): HeatmapSizeToolbarState | null {
  const {
    userCellWidth,
    userCellHeight,
    hasOverrides,
    handleColumnResize,
    handleRowResize,
    handleReset,
  } = cellSizeOverrides;

  // Without a manual size the columns are flexible tracks, so their width is
  // the share of the visible plot width, but never below the heatmap floor.
  const currentColumnWidth = useMemo(() => {
    if (userCellWidth !== null) return userCellWidth;
    if (!layoutCalcs || layoutCalcs.columns <= 0 || containerDimensions.width <= 0) return null;
    const availableWidth = containerDimensions.width - layoutCalcs.leftFixedWidthPx - VERTICAL_SCROLLBAR_GUTTER_PX;
    const { minWidth } = getUniformCellSizeConstraints(grid?.layout);
    return Math.max(minWidth, Math.floor(availableWidth / layoutCalcs.columns));
  }, [userCellWidth, layoutCalcs, containerDimensions.width, grid?.layout]);

  const currentRowHeight = userCellHeight ?? layoutCalcs?.calculatedRowHeightPx ?? null;

  const decreaseColumnWidth = useCallback(() => {
    if (currentColumnWidth === null) return;
    const nextSize = Math.round(currentColumnWidth * HEATMAP_SHRINK_FACTOR);
    handleColumnResize({
      currentSize: currentColumnWidth,
      delta: nextSize - currentColumnWidth,
    });
  }, [currentColumnWidth, handleColumnResize]);

  const increaseColumnWidth = useCallback(() => {
    if (currentColumnWidth === null) return;
    const nextSize = Math.round(currentColumnWidth * HEATMAP_GROW_FACTOR);
    handleColumnResize({
      currentSize: currentColumnWidth,
      delta: nextSize - currentColumnWidth,
    });
  }, [currentColumnWidth, handleColumnResize]);

  const decreaseRowHeight = useCallback(() => {
    if (currentRowHeight === null) return;
    const nextSize = Math.round(currentRowHeight * HEATMAP_SHRINK_FACTOR);
    handleRowResize({
      currentSize: currentRowHeight,
      delta: nextSize - currentRowHeight,
    });
  }, [currentRowHeight, handleRowResize]);

  const increaseRowHeight = useCallback(() => {
    if (currentRowHeight === null) return;
    const nextSize = Math.round(currentRowHeight * HEATMAP_GROW_FACTOR);
    handleRowResize({
      currentSize: currentRowHeight,
      delta: nextSize - currentRowHeight,
    });
  }, [currentRowHeight, handleRowResize]);

  return useMemo(() => {
    if (!enabled || !layoutCalcs) return null;

    return {
      currentColumnWidth,
      currentRowHeight,
      canResize: currentColumnWidth !== null && currentRowHeight !== null,
      hasOverrides,
      decreaseColumnWidth,
      increaseColumnWidth,
      decreaseRowHeight,
      increaseRowHeight,
      fitToView: handleReset,
    };
  }, [
    enabled,
    layoutCalcs,
    currentColumnWidth,
    currentRowHeight,
    hasOverrides,
    decreaseColumnWidth,
    increaseColumnWidth,
    decreaseRowHeight,
    increaseRowHeight,
    handleReset,
  ]);
}
