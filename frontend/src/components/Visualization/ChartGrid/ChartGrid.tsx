// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect, useRef, useDeferredValue, useState, useCallback } from 'react';
import { Menu, MenuItem } from '@mui/material';

import { canZoomCell, GridResultModel } from '../../../observable-plot-generator/gridModel';
import FacetZoomDialog from './FacetZoomDialog';
import type { CellContextMenuHandler, CellSourceSize, CellZoomHandler } from './PlotArea';
import styles from './ChartGrid.module.css';
import { CellSizeOverrides } from './hooks/useCellSizeOverrides';
import { HeatmapSizeToolbarState, useHeatmapSizeToolbar } from './hooks/useHeatmapSizeToolbar';
import { useStabilization } from './hooks/useStabilization';
import { useRowHeightCalculation } from './hooks/useRowHeightCalculation';
import { useContainerDimensions } from './hooks/useContainerDimensions';
import { useScrollSync } from './hooks/useScrollSync';
import type { ViewportGridConfig } from './viewport/viewportController';
import type { ValueAxisActions } from '../../../utils/valueAxisActions';
import type { CategoryAxisActions } from '../../../utils/categoryAxisActions';
import { CategorySelectionProvider } from './categorySelection';
import { useViewportKeyboard } from './viewport/useViewportKeyboard';
import { getViewportAxes } from '../../../observable-plot-generator/viewport/chartViewport';
import { useChartGridLayout } from './hooks/useChartGridLayout';
import { getFillTrackFloors } from './utils/layoutUtils';
import { MultiPlotGrid } from './MultiPlotGrid';
import { MapRectangle, PlotBrushEvent, PlotRectangleEvent } from './PlotArea';
import { AxisLabelStyles, CategoryTickStyles, FacetLabelStyles } from '../../../contexts/VisualizationContext/types';
import { UserChartType } from '../../../types';
import { useFullscreenPortalTarget } from '../../../hooks/useFullscreenPortalTarget';
import { useTabletUi } from '../../../hooks/useTabletUi';
import { CrosshairSyncContext, CrosshairSyncStore } from '../crosshairSync';

/** Gantt-specific configuration, grouped to keep the ChartGrid prop surface flat. */
export interface ChartGridGanttProps {
  /** Whether the current chart is a Gantt chart (enables Alt+drag span measurement) */
  isGanttChart?: boolean;
}

/** Pan/zoom configuration (Alt+wheel, drag, WASD on pannable axes). */
export type ChartGridViewportProps = ViewportGridConfig;

/** Brush (range-select) configuration, grouped to keep the prop surface flat. */
export interface ChartGridBrushProps {
  disabled?: boolean;
  onBrushEnd?: (event: PlotBrushEvent) => void;
  /** Set on scatter charts: a zoom drag away from the borders draws a rectangle. */
  onRectangle?: (event: PlotRectangleEvent) => void;
  /** Set on maps with coordinates: a zoom drag away from the borders draws a rectangle. */
  onMapRectangle?: (rectangle: MapRectangle) => void;
}

/**
 * Label/style state lifted from VisualizationContext to props. Reading via context
 * inside this memoized component would bypass the memo on every reducer tick.
 */
export interface ChartGridLabelStyles {
  axisLabelStyles: AxisLabelStyles;
  facetLabelStyles: FacetLabelStyles;
  categoryTickStyles: CategoryTickStyles;
}

interface ChartGridProps {
  grid: GridResultModel | null;
  cellSizeOverrides: CellSizeOverrides;
  onPlotRenderComplete?: (plotId: string) => void;
  onHeatmapSizeToolbarChange?: (toolbarState: HeatmapSizeToolbarState | null) => void;
  globalChartType: UserChartType | null;
  /** Gantt-specific configuration (omit for non-Gantt charts). */
  gantt?: ChartGridGanttProps;
  /** Pan/zoom configuration. */
  viewport?: ChartGridViewportProps;
  /** Edits the range and the start of a value axis; without it (dashboards) ranges are only shown. */
  valueAxisActions?: ValueAxisActions;
  /** Filters by categories selected on an axis; without it (dashboards) nothing can be selected. */
  categoryAxisActions?: CategoryAxisActions;
  /** Brush selection configuration. */
  brush?: ChartGridBrushProps;
  /** Axis / facet / category label styling. */
  labelStyles: ChartGridLabelStyles;
}

/**
 * ChartGrid - Renders Observable Plot charts (single or multiple)
 *
 * This component orchestrates the rendering of faceted chart grids using a
 * three-layer scrolling architecture. See MultiPlotGrid for implementation details.
 *
 * The component uses extracted hooks for:
 * - Layout calculations (useChartGridLayout)
 * - Scroll synchronization (useScrollSync)
 * - Render stabilization (useStabilization)
 * - Row height calculation (useRowHeightCalculation)
 * - Container dimension tracking (useContainerDimensions)
 * - User cell size overrides (useCellSizeOverrides)
 *
 * IMPORTANT: Uses useDeferredValue to prevent intermediate "half-ready" renders
 * when faceting changes due to filter updates. This ensures React keeps showing
 * the old grid until the new one is fully ready.
 */
const ChartGrid: React.FC<ChartGridProps> = ({
  grid: gridProp,
  cellSizeOverrides,
  onPlotRenderComplete,
  onHeatmapSizeToolbarChange,
  globalChartType,
  gantt,
  viewport,
  valueAxisActions,
  categoryAxisActions,
  brush,
  labelStyles,
}) => {
  const { isGanttChart = false } = gantt ?? {};
  const { disabled: brushDisabled, onBrushEnd, onRectangle, onMapRectangle } = brush ?? {};
  const { axisLabelStyles, facetLabelStyles, categoryTickStyles } = labelStyles;

  // Refs for DOM elements
  const containerRef = useRef<HTMLDivElement>(null);
  const hScrollRef = useRef<HTMLDivElement>(null);
  const vScrollRef = useRef<HTMLDivElement>(null);
  const plotsTranslateRef = useRef<HTMLDivElement>(null);
  const plotGridRef = useRef<HTMLDivElement>(null);
  const [crosshairSync] = useState(() => new CrosshairSyncStore());

  const { userCellWidth, userCellHeight } = cellSizeOverrides;

  // Use deferred value to prevent intermediate renders during faceting transitions.
  // When the grid changes (e.g., filter changes faceting from 30 rows to 3 rows),
  // React will keep showing the old grid while preparing the new one.
  // This eliminates the "animation" effect of partially-ready grids.
  // Pan/zoom refreshes keep cells and layout, so they skip the (dimmed)
  // transition and replace the live CSS preview right away.
  const deferredGrid = useDeferredValue(gridProp);
  const grid = gridProp?.viewportRefresh ? gridProp : deferredGrid;

  // Track if we're in a transition (showing stale content)
  const isTransitioning = gridProp !== grid;

  // Note: We use MultiPlotGrid architecture for any number of plots (including single plots)
  // so scroll handlers must be attached whenever we have plots, not just when count > 1
  const usesGridLayout = (grid?.cells.length ?? 0) >= 1;
  const rowsForSizing = grid?.layout.rows ?? 1;
  const { minRowPx } = getFillTrackFloors(grid?.layout, globalChartType);

  // Custom hooks for state management
  const stabilization = useStabilization(grid, containerRef);
  const rowHeightPx = useRowHeightCalculation(
    vScrollRef,
    rowsForSizing,
    containerRef,
    stabilization.pendingRowHeightRef,
    stabilization.isStabilizing,
    minRowPx
  );
  const containerDimensions = useContainerDimensions(containerRef, stabilization.isStabilizing, usesGridLayout);
  const scrollSync = useScrollSync(
    hScrollRef,
    vScrollRef,
    plotsTranslateRef,
    containerRef,
    usesGridLayout
  );
  const hasViewportAxes = !!grid?.cells.some(
    (cell) => cell.content.kind === 'plot' && getViewportAxes(cell.content.options) !== undefined
  );
  useViewportKeyboard(containerRef, viewport?.controller, hasViewportAxes);
  const layoutCalcs = useChartGridLayout(
    grid,
    userCellWidth,
    userCellHeight,
    rowHeightPx,
    vScrollRef,
    containerRef,
    containerDimensions,
    axisLabelStyles.yAxis,
    axisLabelStyles.xAxis,
    facetLabelStyles,
    categoryTickStyles,
    globalChartType,
  );

  // Facet zoom state (must be before any conditional returns — Rules of Hooks)
  const [contextMenu, setContextMenu] = useState<
    { plotId: string; x: number; y: number; sourceSize?: CellSourceSize } | null
  >(null);
  const [zoomed, setZoomed] = useState<{ plotId: string; sourceSize?: CellSourceSize } | null>(null);
  const [autoExpandPinnedComparison, setAutoExpandPinnedComparison] = useState(false);
  // Fullscreen-aware portal host: the context menu / zoom dialog must render
  // inside the fullscreen element, otherwise they are painted behind it.
  const portalTarget = useFullscreenPortalTarget();

  const handleCellContextMenu = useCallback<CellContextMenuHandler>((plotId, clientX, clientY, sourceSize) => {
    setContextMenu({ plotId, x: clientX, y: clientY, sourceSize });
  }, []);

  const handleZoomOpen = useCallback(() => {
    if (contextMenu) {
      setZoomed({ plotId: contextMenu.plotId, sourceSize: contextMenu.sourceSize });
    }
    setContextMenu(null);
  }, [contextMenu]);

  const { handleReset: resetCellSizes } = cellSizeOverrides;
  const handleResetSizes = useCallback(() => {
    resetCellSizes();
    setContextMenu(null);
  }, [resetCellSizes]);

  const { isTablet } = useTabletUi();
  const handleCellZoom = useCallback<CellZoomHandler>((plotId, sourceSize) => setZoomed({ plotId, sourceSize }), []);

  // Kept while the menu fades out, when `contextMenu` is already null.
  const menuOffersZoomRef = useRef(true);
  if (contextMenu) menuOffersZoomRef.current = canZoomCell(grid, contextMenu.plotId);
  const menuOffersZoom = menuOffersZoomRef.current;

  const handleMenuClose = useCallback(() => setContextMenu(null), []);
  const handleZoomClose = useCallback(() => setZoomed(null), []);

  const heatmapToolbarState = useHeatmapSizeToolbar({
    enabled: globalChartType === 'heatmap',
    grid,
    layoutCalcs,
    containerDimensions,
    cellSizeOverrides,
  });

  // Sync state with calculated height (for ResizeObserver to use as baseline)
  useEffect(() => {
    if (layoutCalcs && layoutCalcs.calculatedRowHeightPx !== rowHeightPx) {
      if (process.env.NODE_ENV === 'development') {
        console.log('[ChartGrid] Syncing state with calculated rowHeight:', rowHeightPx, '→', layoutCalcs.calculatedRowHeightPx);
      }
    }
  }, [layoutCalcs, rowHeightPx]);

  useEffect(() => {
    onHeatmapSizeToolbarChange?.(heatmapToolbarState);
  }, [heatmapToolbarState, onHeatmapSizeToolbarChange]);

  useEffect(() => {
    return () => {
      onHeatmapSizeToolbarChange?.(null);
    };
  }, [onHeatmapSizeToolbarChange]);

  // Handle null or missing grid
  if (!grid) {
    return (
      <div className={styles.container} ref={containerRef}>
        <p>No chart data available.</p>
      </div>
    );
  }

  // Handle multi-plot scenarios (grid / horizontal / vertical)
  if (layoutCalcs) {
    return (
      <>
        <CrosshairSyncContext.Provider value={crosshairSync}>
          <CategorySelectionProvider chart={grid}>
            <MultiPlotGrid
              grid={grid}
              layoutCalcs={layoutCalcs}
              scrollSync={scrollSync}
              containerDimensions={containerDimensions}
              cellSizeOverrides={cellSizeOverrides}
              refs={{
                containerRef,
                hScrollRef,
                vScrollRef,
                plotsTranslateRef,
                plotGridRef,
              }}
              onPlotRenderComplete={onPlotRenderComplete}
              isTransitioning={isTransitioning}
              brushDisabled={brushDisabled}
              onBrushEnd={onBrushEnd}
              onRectangle={onRectangle}
              onMapRectangle={onMapRectangle}
              isGanttChart={isGanttChart}
              viewport={viewport}
              valueAxisActions={valueAxisActions}
              categoryAxisActions={categoryAxisActions}
              onCellContextMenu={handleCellContextMenu}
              onCellZoom={isTablet ? handleCellZoom : undefined}
              autoExpandPinnedComparison={autoExpandPinnedComparison}
              onAutoExpandPinnedComparisonChange={setAutoExpandPinnedComparison}
            />
          </CategorySelectionProvider>
        </CrosshairSyncContext.Provider>
        <Menu
          open={contextMenu !== null}
          onClose={handleMenuClose}
          container={portalTarget}
          anchorReference="anchorPosition"
          anchorPosition={contextMenu ? { top: contextMenu.y, left: contextMenu.x } : undefined}
        >
          {menuOffersZoom && <MenuItem onClick={handleZoomOpen}>Zoom facet</MenuItem>}
          <MenuItem onClick={handleResetSizes} disabled={!cellSizeOverrides.hasOverrides}>
            Reset Facet Sizes
          </MenuItem>
        </Menu>
        {zoomed !== null && (
          <FacetZoomDialog
            grid={grid}
            plotId={zoomed.plotId}
            sourceSize={zoomed.sourceSize}
            onClose={handleZoomClose}
            autoExpandPinnedComparison={autoExpandPinnedComparison}
            onAutoExpandPinnedComparisonChange={setAutoExpandPinnedComparison}
          />
        )}
      </>
    );
  }

  // Fallback: no plots available
  return (
    <div className={styles.container} ref={containerRef}>
      <p>No chart data available</p>
    </div>
  );
};

// Memoize to prevent unnecessary re-renders when only unrelated state changes.
// All callback props are useCallback-stable in ChartArea, so referential
// equality is sufficient. The grouped props (gantt/brush/labelStyles) are
// compared field-by-field so the memo stays effective even if the parent
// passes freshly-constructed wrapper objects.
export default React.memo(ChartGrid, (prevProps, nextProps) => {
  return (
    prevProps.grid === nextProps.grid &&
    prevProps.cellSizeOverrides === nextProps.cellSizeOverrides &&
    prevProps.onPlotRenderComplete === nextProps.onPlotRenderComplete &&
    prevProps.onHeatmapSizeToolbarChange === nextProps.onHeatmapSizeToolbarChange &&
    prevProps.globalChartType === nextProps.globalChartType &&
    prevProps.gantt?.isGanttChart === nextProps.gantt?.isGanttChart &&
    prevProps.viewport?.controller === nextProps.viewport?.controller &&
    prevProps.viewport?.independentDomains?.x === nextProps.viewport?.independentDomains?.x &&
    prevProps.viewport?.independentDomains?.y === nextProps.viewport?.independentDomains?.y &&
    prevProps.valueAxisActions === nextProps.valueAxisActions &&
    prevProps.categoryAxisActions === nextProps.categoryAxisActions &&
    prevProps.brush?.disabled === nextProps.brush?.disabled &&
    prevProps.brush?.onBrushEnd === nextProps.brush?.onBrushEnd &&
    prevProps.brush?.onRectangle === nextProps.brush?.onRectangle &&
    prevProps.brush?.onMapRectangle === nextProps.brush?.onMapRectangle &&
    prevProps.labelStyles.axisLabelStyles === nextProps.labelStyles.axisLabelStyles &&
    prevProps.labelStyles.facetLabelStyles === nextProps.labelStyles.facetLabelStyles &&
    prevProps.labelStyles.categoryTickStyles === nextProps.labelStyles.categoryTickStyles
  );
});
