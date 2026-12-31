// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { RefObject, useState, useCallback, useMemo } from 'react';
import {
  GridResultModel,
  getYAxisLabelAtRow,
  gridHasPieAxisLabels,
  hasFacetHeaders,
  usesOnlyAxislessRenderers,
} from '../../../observable-plot-generator/gridModel';
import {
  GRID_DIVIDER_COLOR,
  HORIZONTAL_SCROLLBAR_GUTTER_PX,
  MIN_GRID_ROW_PX,
  VERTICAL_SCROLLBAR_GUTTER_PX,
  X_LABEL_ROW_PX,
} from '../../../config/chartLayoutConfig';
import { LayoutCalculations } from './hooks/useChartGridLayout';
import { ScrollSyncState } from './hooks/useScrollSync';
import type { ViewportGridConfig } from './viewport/viewportController';
import { Dimensions } from './hooks/useContainerDimensions';
import { CellSizeOverrides } from './hooks/useCellSizeOverrides';
import PlotArea, { CellContextMenuHandler, CellZoomHandler, MapRectangle, PlotBrushEvent, PlotRectangleEvent } from './PlotArea';
import XAxes from './XAxes';
import YAxes from './YAxes';
import type { ValueAxisActions } from '../../../utils/valueAxisActions';
import type { CategoryAxisActions } from '../../../utils/categoryAxisActions';
import { TopFacetLabels, TopFacetHeaderTitle, LeftFacetLabels } from './FacetLabels';
import GridResizeOverlay from './GridResizeOverlay';
import GridResizeHandle from './GridResizeHandle';
import VirtualResizeLine from './VirtualResizeLine';
import AxisLabel from './AxisLabel';
import AxisLabelStylePopover from './AxisLabelStylePopover';
import type { PopoverAnchor } from './labelPopoverControls';
import { gridHasCategories } from './utils/categoryTicks';
import { useVisualizationContext } from '../../../contexts/VisualizationContext';
import { useTabletUi } from '../../../hooks/useTabletUi';
import { YAxisLabelStyle } from '../../../contexts/VisualizationContext/types';
import { buildPlotGridSizingStyle, MIN_Y_LABEL_COL_PX } from './utils/layoutUtils';
import {
  getFacetColumnSizeConstraints,
  getFacetRowSizeConstraints,
  resolveFacetTrackSize,
} from './utils/uniformCellSizing';
import { resolvePlotResizePolicy } from './utils/plotResizePolicy';
import { dividerBorder, FacetDividersContext, trackDividerWidths } from './utils/facetDividers';
import styles from './ChartGrid.module.css';
import { T } from '../../../theme/tokens';

/** Lower bounds for the axis gutters. Shared by the drag preview and the commit
 *  so the ghost line never settles somewhere the resize won't accept. */
const MIN_CATEGORY_Y_WIDTH_PX = 30;
const MIN_CATEGORY_X_HEIGHT_PX = 24;

interface MultiPlotGridProps {
  grid: GridResultModel;
  layoutCalcs: LayoutCalculations;
  scrollSync: ScrollSyncState;
  containerDimensions: Dimensions;
  cellSizeOverrides: CellSizeOverrides;
  refs: {
    containerRef: RefObject<HTMLDivElement>;
    hScrollRef: RefObject<HTMLDivElement>;
    vScrollRef: RefObject<HTMLDivElement>;
    plotsTranslateRef: RefObject<HTMLDivElement>;
    plotGridRef: RefObject<HTMLDivElement>;
  };
  onPlotRenderComplete?: (plotId: string) => void;
  /** True when we're showing stale content during a deferred transition */
  isTransitioning?: boolean;
  brushDisabled?: boolean;
  onBrushEnd?: (event: PlotBrushEvent) => void;
  onRectangle?: (event: PlotRectangleEvent) => void;
  onMapRectangle?: (rectangle: MapRectangle) => void;
  /** Enables Alt/Option+drag span measurement in PlotArea (Gantt charts only). */
  isGanttChart?: boolean;
  /** Pan/zoom configuration for plot cells. */
  viewport?: ViewportGridConfig;
  /** Edits the range and the start of a value axis; without it (dashboards) ranges are only shown. */
  valueAxisActions?: ValueAxisActions;
  /** Filters by and orders the categories of axes and facets; without it (dashboards) neither is possible. */
  categoryAxisActions?: CategoryAxisActions;
  onCellContextMenu?: CellContextMenuHandler;
  onCellZoom?: CellZoomHandler;
  autoExpandPinnedComparison?: boolean;
  onAutoExpandPinnedComparisonChange?: (enabled: boolean) => void;
}

/** A little wider than the visible line, to grab it easily. More would cover the labels, which can be clicked and dragged too. */
const LABEL_HANDLE_HIT_PX = 4;

interface AxisGutterDrag {
  orientation: 'horizontal' | 'vertical';
  startPosition: number;
  currentSize: number;
  currentDelta: number;
  minSize: number;
  /** Handle sits on the leading edge; growing moves the preview line backward. */
  growTowardStart: boolean;
}

function previewAxisGutterDrag(drag: AxisGutterDrag): { position: number; size: number } {
  const raw = drag.growTowardStart
    ? drag.currentSize - drag.currentDelta
    : drag.currentSize + drag.currentDelta;
  const size = Math.max(drag.minSize, raw);
  const position = drag.growTowardStart
    ? drag.startPosition + (drag.currentSize - size)
    : drag.startPosition + (size - drag.currentSize);
  return { position, size };
}

/** Room the title above the column headers keeps when the columns are narrower than it. */
const MIN_TOP_HEADER_TITLE_PX = 120;

/**
 * MultiPlotGrid - Renders the three-layer scrolling architecture for faceted charts
 *
 * ARCHITECTURE: Three-Layer Scrolling System
 *
 * LAYER 1: HORIZONTAL SCROLL (z-index: 3)
 * - Top facet headers (column labels)
 * - Main plots area (synced with vertical scroll)
 * - Bottom X-axes
 *
 * LAYER 2: VERTICAL SCROLL (z-index: 2)
 * - Left Y-axes and labels
 * - Transparent sizing divs
 *
 * LAYER 3: PLOT GRID (inside Layer 1's plot area)
 * - Actual CSS Grid with faceted charts
 */
export const MultiPlotGrid: React.FC<MultiPlotGridProps> = ({
  grid,
  layoutCalcs,
  scrollSync,
  containerDimensions,
  cellSizeOverrides,
  refs,
  onPlotRenderComplete,
  isTransitioning = false,
  brushDisabled,
  onBrushEnd,
  onRectangle,
  onMapRectangle,
  isGanttChart,
  viewport,
  valueAxisActions,
  categoryAxisActions,
  onCellContextMenu,
  onCellZoom,
  autoExpandPinnedComparison,
  onAutoExpandPinnedComparisonChange,
}) => {
  const { isTablet } = useTabletUi();
  const {
    columns,
    rows,
    plotTemplateColumns,
    totalContentWidthPx,
    plotRowsSpec,
    actualRowHeights,
    hasRowFacets,
    baseCols,
    baseRows,
    leftLabelsPx,
    dynamicYAxisPx,
    dynamicXAxisPx,
    yLabelColPx,
    xLabelRowPx,
    leftFixedWidthPx,
    topHeaderHeight,
    facetTopHeaderPx,
    facetLeftHeaderPx,
    facetLeftValueWidthsPx,
    facetTopValueHeightsPx,
    yMeasureBandWidthsPx,
    xMeasureBandHeightsPx,
  } = layoutCalcs;

  // Axis-measure band name labels (Tableau "Measure Values" headers), rendered
  // in the otherwise-empty top-left corner: Y-measure names above their value
  // columns, X-measure names to the left of their value rows.
  const yMeasureBands = grid.measureBands?.rows ?? [];
  const xMeasureBands = grid.measureBands?.cols ?? [];
  const dimLeftLabelsBeforeBandsPx = hasRowFacets
    ? facetLeftHeaderPx + facetLeftValueWidthsPx.reduce((acc, w) => acc + w, 0)
    : 0;
  const dimTopHeaderHeightPx = facetTopHeaderPx + facetTopValueHeightsPx.reduce((acc, h) => acc + h, 0);
  const yBandNameHeightPx = dimTopHeaderHeightPx > 0 ? dimTopHeaderHeightPx : topHeaderHeight;
  const showMeasureBandNames = yMeasureBandWidthsPx.length > 0 || xMeasureBandHeightsPx.length > 0;

  const { scrollOffsets, onWheelCapture } = scrollSync;
  const { containerRef, hScrollRef, vScrollRef, plotsTranslateRef, plotGridRef } = refs;

  const hideExternalAxes = usesOnlyAxislessRenderers(grid);
  // Fixed widths can add up to less than the visible area (a table sized by its content).
  const columnsHaveFixedWidths = cellSizeOverrides.userCellWidth !== null
    || (grid.layout?.columnSizes ?? []).every((size) => typeof size === 'number');
  const facetPresent = hasFacetHeaders(grid);
  const topColumnHandleLength = !facetPresent && !hideExternalAxes ? X_LABEL_ROW_PX : 0;
  const rowResizeHandleLength = hideExternalAxes ? Math.max(1, containerDimensions.width) : undefined;
  const columnResizeHandleLength = hideExternalAxes
    ? Math.max(1, containerDimensions.height - topHeaderHeight)
    : undefined;
  // The bottom band (tick gutter + field-name row + scrollbar) is measured from
  // the horizontal scroll layer rather than derived from the container height:
  // `containerDimensions` is debounced and gated by stabilization, so deriving
  // absolute positions from it drifts the handles off the rendered axis rows
  // whenever the container resizes (e.g. toggling the chart caption).
  const hScrollLayer = hScrollRef.current;
  const horizontalScrollbarPx = hScrollLayer && hScrollLayer.offsetHeight > hScrollLayer.clientHeight
    ? hScrollLayer.offsetHeight - hScrollLayer.clientHeight
    : HORIZONTAL_SCROLLBAR_GUTTER_PX;
  const bottomAxisBandPx = dynamicXAxisPx + xLabelRowPx + horizontalScrollbarPx;
  // Bottom edge of the axis grid == the layer's content box, which already
  // excludes its own scrollbar. Only the first paint (before the ref attaches)
  // falls back to the container measurement.
  const axisGridBottomPx = Math.max(
    0,
    hScrollLayer?.clientHeight ?? containerDimensions.height - horizontalScrollbarPx,
  );
  const xLabelBoundaryPx = axisGridBottomPx - xLabelRowPx;
  const plotBottomBoundaryPx = xLabelBoundaryPx - dynamicXAxisPx;
  // Left band mirrors the bottom one: field-name column, then tick gutter, then
  // plots. Both boundaries are anchored at the left edge, so unlike the bottom
  // band they need no measurement.
  const yLabelBoundaryPx = leftFixedWidthPx - dynamicYAxisPx;
  const plotTopBoundaryPx = facetPresent ? topHeaderHeight : 0;

  const { state, dispatch } = useVisualizationContext();
  const {
    axisLabelStyles,
    fieldOverrides,
    globalChartType,
    chartTypeParams,
  } = state;
  const distributionVariant = chartTypeParams.distribution.variant;

  // Lines between facets: each header level has its own width.
  const columnBorderWidths = state.facetLabelStyles?.topValues?.borderWidthByDepth;
  const rowBorderWidths = state.facetLabelStyles?.leftValues?.borderWidthByDepth;
  const facetDividers = useMemo(() => ({
    afterColumn: trackDividerWidths(grid.headers?.cols, columns, columnBorderWidths),
    afterRow: trackDividerWidths(grid.headers?.rows, rows, rowBorderWidths),
  }), [grid.headers, columns, rows, columnBorderWidths, rowBorderWidths]);
  const { allowColumnResize, allowRowResize } = resolvePlotResizePolicy(
    grid,
    fieldOverrides,
    globalChartType,
    distributionVariant,
  );
  const facetColumnConstraints = getFacetColumnSizeConstraints();
  const facetRowConstraints = getFacetRowSizeConstraints();

  const [yLabelPopoverAnchor, setYLabelPopoverAnchor] = useState<PopoverAnchor | null>(null);
  const [axisGutterDrag, setAxisGutterDrag] = useState<AxisGutterDrag | null>(null);
  const axisGutterPreview = axisGutterDrag ? previewAxisGutterDrag(axisGutterDrag) : null;

  const handleYLabelClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    setYLabelPopoverAnchor(event.currentTarget);
  }, []);

  const handleYLabelPopoverClose = useCallback(() => {
    setYLabelPopoverAnchor(null);
  }, []);

  const handleYLabelStyleChange = useCallback((updates: Partial<YAxisLabelStyle>) => {
    dispatch({ type: 'SET_Y_AXIS_LABEL_STYLE', payload: updates });
  }, [dispatch]);

  const handleXLabelStyleChange = useCallback((updates: Partial<import('../../../contexts/VisualizationContext/types').XAxisLabelStyle>) => {
    dispatch({ type: 'SET_X_AXIS_LABEL_STYLE', payload: updates });
  }, [dispatch]);

  const previewFacetColumnResize = useCallback((intent: { currentSize: number; delta: number }) => {
    return resolveFacetTrackSize(intent, facetColumnConstraints);
  }, [facetColumnConstraints]);

  const previewFacetRowResize = useCallback((intent: { currentSize: number; delta: number }) => {
    return resolveFacetTrackSize(intent, facetRowConstraints);
  }, [facetRowConstraints]);

  const handleFacetColumnResize = useCallback((depthIndex: number, intent: { currentSize: number; delta: number }) => {
    dispatch({
      type: 'SET_FACET_LEFT_VALUES_DEPTH_WIDTH',
      payload: {
        depthIndex,
        widthPx: resolveFacetTrackSize(intent, facetColumnConstraints),
      },
    });
  }, [dispatch, facetColumnConstraints]);

  const handleMeasureBandColumnResize = useCallback((bandIndex: number, intent: { currentSize: number; delta: number }) => {
    dispatch({
      type: 'SET_MEASURE_BAND_COL_WIDTH',
      payload: {
        bandIndex,
        widthPx: resolveFacetTrackSize(intent, facetColumnConstraints),
      },
    });
  }, [dispatch, facetColumnConstraints]);

  const handleMeasureBandRowResize = useCallback((bandIndex: number, intent: { currentSize: number; delta: number }) => {
    dispatch({
      type: 'SET_MEASURE_BAND_ROW_HEIGHT',
      payload: {
        bandIndex,
        heightPx: resolveFacetTrackSize(intent, facetRowConstraints),
      },
    });
  }, [dispatch, facetRowConstraints]);

  const handleFacetRowResize = useCallback((depthIndex: number, intent: { currentSize: number; delta: number }) => {
    dispatch({
      type: 'SET_FACET_TOP_VALUES_DEPTH_HEIGHT',
      payload: {
        depthIndex,
        heightPx: resolveFacetTrackSize(intent, facetRowConstraints),
      },
    });
  }, [dispatch, facetRowConstraints]);

  const handleFacetLeftHeaderResize = useCallback((intent: { currentSize: number; delta: number }) => {
    if (intent.delta === 0) return;
    dispatch({
      type: 'SET_FACET_LEFT_HEADER_STYLE',
      payload: { widthPx: resolveFacetTrackSize(intent, facetColumnConstraints) },
    });
  }, [dispatch, facetColumnConstraints]);

  const handleFacetTopHeaderResize = useCallback((intent: { currentSize: number; delta: number }) => {
    if (intent.delta === 0) return;
    dispatch({
      type: 'SET_FACET_TOP_HEADER_STYLE',
      payload: { heightPx: resolveFacetTrackSize(intent, facetRowConstraints) },
    });
  }, [dispatch, facetRowConstraints]);

  const handleCategoryYWidthResize = useCallback((intent: { currentSize: number; delta: number }) => {
    // A plain click or tap on a handle must not freeze the auto size (likewise below).
    if (intent.delta === 0) return;
    dispatch({
      type: 'SET_CATEGORY_Y_WIDTH_PX',
      payload: Math.max(MIN_CATEGORY_Y_WIDTH_PX, intent.currentSize + intent.delta),
    });
  }, [dispatch]);

  const handleCategoryXHeightResize = useCallback((intent: { currentSize: number; delta: number }) => {
    if (intent.delta === 0) return;
    dispatch({
      type: 'SET_CATEGORY_X_HEIGHT_PX',
      payload: Math.max(MIN_CATEGORY_X_HEIGHT_PX, intent.currentSize - intent.delta), // subtraction because negative delta (moving up) means larger height
    });
  }, [dispatch]);

  const handleXLabelRowResize = useCallback((intent: { currentSize: number; delta: number }) => {
    if (intent.delta === 0) return;
    dispatch({
      type: 'SET_X_AXIS_LABEL_STYLE',
      payload: { heightPx: Math.max(X_LABEL_ROW_PX, intent.currentSize - intent.delta) },
    });
  }, [dispatch]);

  const handleYLabelColResize = useCallback((intent: { currentSize: number; delta: number }) => {
    if (intent.delta === 0) return;
    dispatch({
      type: 'SET_Y_AXIS_LABEL_STYLE',
      payload: { widthPx: Math.max(MIN_Y_LABEL_COL_PX, intent.currentSize + intent.delta) },
    });
  }, [dispatch]);

  return (
    <FacetDividersContext.Provider value={facetDividers}>
    <div
      className={styles.container}
      ref={containerRef}
      style={{
        position: 'relative',
        height: '100%',
        overflow: 'hidden',
        // During transitions, slightly dim the old content to indicate update in progress
        // This provides subtle visual feedback without causing layout shifts
        opacity: isTransitioning ? 0.5 : 1,
        transition: 'opacity 0.15s ease-out',
      }}
      onWheelCapture={(e) => onWheelCapture(e, leftFixedWidthPx)}
    >
      {/* ===============================================================
          LAYER 1: HORIZONTAL SCROLL (z-index: 3)
          Contains: top headers, plots (with vertical sync), bottom axes
          =============================================================== */}
      <div
        ref={hScrollRef}
        className={styles.horizontalScrollLayer}
        style={{
          position: 'absolute',
          top: 0,
          left: leftFixedWidthPx,
          right: VERTICAL_SCROLLBAR_GUTTER_PX,
          bottom: 0,
          overflowX: 'scroll',
          overflowY: 'hidden',
          // Tablet: vertical finger drags are forwarded to the vertical layer
          // (useScrollSync). Tablet only, because any non-auto touch-action
          // makes Chrome record a touch hit-test rect for every element painted
          // under it and merge them on every repaint: with a dense scatter
          // (80k dots) each hover or pan frame paid ~100ms of layerization.
          touchAction: isTablet ? 'pan-x pinch-zoom' : undefined,
          zIndex: 3,
          pointerEvents: 'auto',
          // Match the rendered (webkit) horizontal scrollbar to the reserved gutter.
          ['--h-scrollbar-px' as any]: `${HORIZONTAL_SCROLLBAR_GUTTER_PX}px`,
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `minmax(0, 1fr)`,
            // Last track is the X field-name row. Keep it in lockstep with
            // xLabelRowPx so plotBottomBoundaryPx sits on the plot/tick edge.
            gridTemplateRows: facetPresent
              ? `${topHeaderHeight}px 1fr ${dynamicXAxisPx}px ${xLabelRowPx}px`
              : `1fr ${dynamicXAxisPx}px ${xLabelRowPx}px`,
            minWidth: `${totalContentWidthPx}px`,
            width: '100%',
            height: '100%',
          }}
        >
          {/* Top facet headers (if present) */}
          <TopFacetLabels
            grid={grid}
            plotTemplateColumns={plotTemplateColumns}
            baseCols={baseCols}
            facetTopHeaderPx={facetTopHeaderPx}
            facetTopValueHeightsPx={facetTopValueHeightsPx}
            xMeasureBandHeightsPx={xMeasureBandHeightsPx}
            showTitle={false}
            categoryAxisActions={categoryAxisActions}
          />

          {/* ======================================================
              LAYER 3: PLOT GRID (inside this PlotArea component)
              The actual CSS Grid with faceted charts
              ====================================================== */}
          <PlotArea
            grid={grid}
            plotsTranslateRef={plotsTranslateRef}
            plotTemplateColumns={plotTemplateColumns}
            plotRowsSpec={plotRowsSpec}
            totalContentWidthPx={totalContentWidthPx}
            onPlotRenderComplete={onPlotRenderComplete}
            brushDisabled={brushDisabled}
            onBrushEnd={onBrushEnd}
            onRectangle={onRectangle}
            onMapRectangle={onMapRectangle}
            isGanttChart={isGanttChart}
            viewport={viewport}
            onCellContextMenu={onCellContextMenu}
            onCellZoom={onCellZoom}
            autoExpandPinnedComparison={autoExpandPinnedComparison}
            onAutoExpandPinnedComparisonChange={onAutoExpandPinnedComparisonChange}
            horizontalScrollOffset={scrollOffsets.horizontal}
            verticalScrollOffset={scrollOffsets.vertical}
          />

          {(!hideExternalAxes || gridHasPieAxisLabels(grid, 'x')) && (
            <XAxes
              grid={grid}
              columns={columns}
              plotTemplateColumns={plotTemplateColumns}
              totalContentWidthPx={totalContentWidthPx}
              dynamicXAxisPx={dynamicXAxisPx}
              xLabelRowPx={xLabelRowPx}
              xAxisLabelStyle={axisLabelStyles.xAxis}
              onXAxisLabelStyleChange={handleXLabelStyleChange}
              renderScales={!hideExternalAxes}
              viewportController={viewport?.controller}
              xIndependent={viewport?.independentDomains?.x}
              valueAxisActions={valueAxisActions}
              categoryAxisActions={categoryAxisActions}
            />
          )}
        </div>
      </div>

      {facetTopHeaderPx > 0 && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: leftFixedWidthPx,
            // Over the columns: the visible area, or a grid of fixed widths that is narrower than it (a table).
            ...(columnsHaveFixedWidths
              ? {
                width: Math.max(totalContentWidthPx, MIN_TOP_HEADER_TITLE_PX),
                maxWidth: `calc(100% - ${leftFixedWidthPx + VERTICAL_SCROLLBAR_GUTTER_PX}px)`,
              }
              : { right: VERTICAL_SCROLLBAR_GUTTER_PX }),
            height: `${facetTopHeaderPx}px`,
            zIndex: 4,
            pointerEvents: 'auto',
            overflow: 'hidden',
          }}
        >
          <TopFacetHeaderTitle
            grid={grid}
            style={{
              height: '100%',
              width: '100%',
            }}
          />
        </div>
      )}

      {showMeasureBandNames && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: `${leftFixedWidthPx}px`,
            height: `${topHeaderHeight}px`,
            zIndex: 4,
            pointerEvents: 'none',
            overflow: 'hidden',
          }}
        >
          {yMeasureBandWidthsPx.map((width, i) => {
            const left = dimLeftLabelsBeforeBandsPx
              + yMeasureBandWidthsPx.slice(0, i).reduce((acc, w) => acc + w, 0);
            const label = yMeasureBands[i]?.label ?? '';
            return (
              <div
                key={`yband-name-${i}`}
                title={label}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: `${left}px`,
                  width: `${width}px`,
                  height: `${yBandNameHeightPx}px`,
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'flex-end',
                  padding: '2px 6px',
                  boxSizing: 'border-box',
                  fontWeight: 600,
                  fontSize: 11,
                  background: T.chartCellBg,
                  borderLeft: `1px solid ${GRID_DIVIDER_COLOR}`,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {label}
              </div>
            );
          })}
          {xMeasureBandHeightsPx.map((height, j) => {
            const top = dimTopHeaderHeightPx
              + xMeasureBandHeightsPx.slice(0, j).reduce((acc, h) => acc + h, 0);
            const label = xMeasureBands[j]?.label ?? '';
            return (
              <div
                key={`xband-name-${j}`}
                title={label}
                style={{
                  position: 'absolute',
                  top: `${top}px`,
                  left: 0,
                  width: `${leftFixedWidthPx}px`,
                  height: `${height}px`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  padding: '2px 6px',
                  boxSizing: 'border-box',
                  fontWeight: 600,
                  fontSize: 11,
                  background: T.chartCellBg,
                  borderBottom: `1px solid ${GRID_DIVIDER_COLOR}`,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {label}
              </div>
            );
          })}
        </div>
      )}

      {/* ===============================================================
          LAYER 2: VERTICAL SCROLL (z-index: 2)
          Contains: left Y-axes/labels, transparent sizing divs
          =============================================================== */}
      <div
        ref={vScrollRef}
        className={styles.verticalScrollLayer}
        style={{
          position: 'absolute',
          top: facetPresent ? topHeaderHeight : 0,
          left: 0,
          right: 0,
          bottom: bottomAxisBandPx,
          overflowY: 'scroll',
          overflowX: 'hidden',
          zIndex: 2,
          pointerEvents: 'auto',
          // Match the rendered (webkit) vertical scrollbar to the reserved gutter.
          ['--v-scrollbar-px' as any]: `${VERTICAL_SCROLLBAR_GUTTER_PX}px`,
        }}
      >
        <div
          className="vertical-scroll-content"
          style={{
            display: 'grid',
            gridTemplateColumns: `${leftFixedWidthPx}px 1fr`,
            gridTemplateRows: plotRowsSpec,
            pointerEvents: 'none',
          }}
        >
          {/* Left Y labels/scales area */}
          <div
            style={{
              gridColumn: 1,
              gridRow: '1 / -1',
              pointerEvents: 'auto',
              borderRight: `1px solid ${GRID_DIVIDER_COLOR}`,
            }}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: hasRowFacets
                  ? `${leftLabelsPx}px ${yLabelColPx}px ${dynamicYAxisPx}px`
                  : `${yLabelColPx}px ${dynamicYAxisPx}px`,
                gridTemplateRows: plotRowsSpec,
              }}
            >
              {/* Left facet labels area */}
              <LeftFacetLabels
                grid={grid}
                plotRowsSpec={plotRowsSpec}
                baseRows={baseRows}
                facetLeftHeaderPx={facetLeftHeaderPx}
                facetLeftValueWidthsPx={facetLeftValueWidthsPx}
                yMeasureBandWidthsPx={yMeasureBandWidthsPx}
                categoryAxisActions={categoryAxisActions}
              />

              {/* Y-axis vertical labels column */}
              {Array.from({ length: rows }).map((_, r) => {
                const yLabel = getYAxisLabelAtRow(grid, r);
                return (
                  <div
                    key={`y-label-${r}`}
                    style={{
                      gridColumn: hasRowFacets ? 2 : 1,
                      gridRow: r + 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      margin: 0,
                      borderBottom: dividerBorder(facetDividers.afterRow, r),
                    }}
                  >
                    <AxisLabel
                      label={yLabel || ''}
                      axis="y"
                      style={axisLabelStyles.yAxis}
                      onClick={handleYLabelClick}
                    />
                  </div>
                );
              })}

          {!hideExternalAxes && (
            <YAxes
              grid={grid}
              rows={rows}
              dynamicYAxisPx={dynamicYAxisPx}
              rowHeights={actualRowHeights}
              hasRowFacets={hasRowFacets}
              viewportController={viewport?.controller}
              yIndependent={viewport?.independentDomains?.y}
              valueAxisActions={valueAxisActions}
              categoryAxisActions={categoryAxisActions}
              categoryFontSize={axisLabelStyles.yAxis.categoryFontSize}
              onEditLabels={setYLabelPopoverAnchor}
            />
          )}
            </div>
          </div>

          {/* Plots area (transparent, just for scrolling) */}
          <div style={{ gridColumn: 2, gridRow: 1, pointerEvents: 'none' }}>
            <div
              ref={plotGridRef}
              style={{
                ...buildPlotGridSizingStyle({
                  plotTemplateColumns,
                  plotRowsSpec,
                  totalContentWidthPx,
                  columnSizes: grid.layout?.columnSizes,
                }),
                opacity: 0,
                pointerEvents: 'none',
              }}
            >
              {grid.cells.map((cell, index) => {
                const key = cell.id || String(index);
                const pos = cell.position;
                const gridItemStyle: React.CSSProperties = {
                  gridColumn: pos.col + 1,
                  gridRow: pos.row + 1,
                };
                return (
                  <div
                    key={`vertical-${key}`}
                    style={{ ...gridItemStyle, minHeight: `${MIN_GRID_ROW_PX}px` }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          top: `${plotBottomBoundaryPx - 1}px`,
          left: `${leftFixedWidthPx}px`,
          right: `${VERTICAL_SCROLLBAR_GUTTER_PX}px`,
          height: '1px',
          backgroundColor: GRID_DIVIDER_COLOR,
          pointerEvents: 'none',
          zIndex: 99,
        }}
      />

      {/* Tick gutter / field-name row boundary: makes the second bottom resize
          handle discoverable instead of an invisible drag target. */}
      {xLabelRowPx > 0 && (
        <div
          style={{
            position: 'absolute',
            top: `${xLabelBoundaryPx - 1}px`,
            left: `${leftFixedWidthPx}px`,
            right: `${VERTICAL_SCROLLBAR_GUTTER_PX}px`,
            height: '1px',
            backgroundColor: GRID_DIVIDER_COLOR,
            pointerEvents: 'none',
            zIndex: 99,
          }}
        />
      )}

      {/* Y field-name column / tick gutter boundary — the left-side counterpart
          of the x label divider above. */}
      {yLabelColPx > 0 && dynamicYAxisPx > 0 && (
        <div
          style={{
            position: 'absolute',
            top: `${plotTopBoundaryPx}px`,
            left: `${yLabelBoundaryPx - 1}px`,
            width: '1px',
            height: `${Math.max(0, plotBottomBoundaryPx - plotTopBoundaryPx)}px`,
            backgroundColor: GRID_DIVIDER_COLOR,
            pointerEvents: 'none',
            zIndex: 99,
          }}
        />
      )}

      {/* Grid Resize Overlay - handles positioned on gridlines in axis areas */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          pointerEvents: 'none',
          zIndex: 100,
        }}
      >
        <GridResizeHandle
          orientation="vertical"
          position={leftFixedWidthPx}
          length={plotBottomBoundaryPx}
          onResizeStart={() => setAxisGutterDrag({
            orientation: 'vertical',
            startPosition: leftFixedWidthPx,
            currentSize: dynamicYAxisPx,
            currentDelta: 0,
            minSize: MIN_CATEGORY_Y_WIDTH_PX,
            growTowardStart: false,
          })}
          onResizeMove={(delta) => setAxisGutterDrag((prev) => (prev ? { ...prev, currentDelta: delta } : null))}
          onResizeEnd={(delta) => {
            setAxisGutterDrag(null);
            handleCategoryYWidthResize({ currentSize: dynamicYAxisPx, delta });
          }}
          isInAxisArea={true}
        />
        {!hideExternalAxes && (
          <GridResizeHandle
            orientation="horizontal"
            position={plotBottomBoundaryPx}
            length={containerDimensions.width - leftFixedWidthPx}
            crossAxisOffset={leftFixedWidthPx}
            onResizeStart={() => setAxisGutterDrag({
              orientation: 'horizontal',
              startPosition: plotBottomBoundaryPx,
              currentSize: dynamicXAxisPx,
              currentDelta: 0,
              minSize: MIN_CATEGORY_X_HEIGHT_PX,
              growTowardStart: true,
            })}
            onResizeMove={(delta) => setAxisGutterDrag((prev) => (prev ? { ...prev, currentDelta: delta } : null))}
            onResizeEnd={(delta) => {
              setAxisGutterDrag(null);
              handleCategoryXHeightResize({ currentSize: dynamicXAxisPx, delta });
            }}
            isInAxisArea={true}
          />
        )}
        {xLabelRowPx > 0 && (
          <GridResizeHandle
            testId="x-label-row-handle"
            hitThicknessPx={LABEL_HANDLE_HIT_PX}
            zIndex={30}
            orientation="horizontal"
            position={xLabelBoundaryPx}
            length={containerDimensions.width - leftFixedWidthPx}
            crossAxisOffset={leftFixedWidthPx}
            onResizeStart={() => setAxisGutterDrag({
              orientation: 'horizontal',
              startPosition: xLabelBoundaryPx,
              currentSize: xLabelRowPx,
              currentDelta: 0,
              minSize: X_LABEL_ROW_PX,
              growTowardStart: true,
            })}
            onResizeMove={(delta) => setAxisGutterDrag((prev) => (prev ? { ...prev, currentDelta: delta } : null))}
            onResizeEnd={(delta) => {
              setAxisGutterDrag(null);
              handleXLabelRowResize({ currentSize: xLabelRowPx, delta });
            }}
            isInAxisArea={true}
          />
        )}
        {yLabelColPx > 0 && dynamicYAxisPx > 0 && (
          <GridResizeHandle
            testId="y-label-col-handle"
            hitThicknessPx={LABEL_HANDLE_HIT_PX}
            zIndex={30}
            orientation="vertical"
            position={yLabelBoundaryPx}
            length={Math.max(0, plotBottomBoundaryPx - plotTopBoundaryPx)}
            crossAxisOffset={plotTopBoundaryPx}
            onResizeStart={() => setAxisGutterDrag({
              orientation: 'vertical',
              startPosition: yLabelBoundaryPx,
              currentSize: yLabelColPx,
              currentDelta: 0,
              minSize: MIN_Y_LABEL_COL_PX,
              growTowardStart: false,
            })}
            onResizeMove={(delta) => setAxisGutterDrag((prev) => (prev ? { ...prev, currentDelta: delta } : null))}
            onResizeEnd={(delta) => {
              setAxisGutterDrag(null);
              handleYLabelColResize({ currentSize: yLabelColPx, delta });
            }}
            isInAxisArea={true}
          />
        )}
        {hasRowFacets && facetLeftHeaderPx > 0 && (
          <GridResizeHandle
            testId="facet-left-header-handle"
            hitThicknessPx={LABEL_HANDLE_HIT_PX}
            zIndex={30}
            orientation="vertical"
            position={facetLeftHeaderPx}
            length={Math.max(1, plotBottomBoundaryPx - plotTopBoundaryPx)}
            crossAxisOffset={plotTopBoundaryPx}
            onResizeStart={() => setAxisGutterDrag({
              orientation: 'vertical',
              startPosition: facetLeftHeaderPx,
              currentSize: facetLeftHeaderPx,
              currentDelta: 0,
              minSize: facetColumnConstraints.minSize,
              growTowardStart: false,
            })}
            onResizeMove={(delta) => setAxisGutterDrag((prev) => (prev ? { ...prev, currentDelta: delta } : null))}
            onResizeEnd={(delta) => {
              setAxisGutterDrag(null);
              handleFacetLeftHeaderResize({ currentSize: facetLeftHeaderPx, delta });
            }}
            isInAxisArea={true}
          />
        )}
        {facetTopHeaderPx > 0 && (
          <GridResizeHandle
            testId="facet-top-header-handle"
            hitThicknessPx={LABEL_HANDLE_HIT_PX}
            zIndex={30}
            orientation="horizontal"
            position={facetTopHeaderPx}
            length={Math.max(1, containerDimensions.width - leftFixedWidthPx)}
            crossAxisOffset={leftFixedWidthPx}
            onResizeStart={() => setAxisGutterDrag({
              orientation: 'horizontal',
              startPosition: facetTopHeaderPx,
              currentSize: facetTopHeaderPx,
              currentDelta: 0,
              minSize: facetRowConstraints.minSize,
              growTowardStart: false,
            })}
            onResizeMove={(delta) => setAxisGutterDrag((prev) => (prev ? { ...prev, currentDelta: delta } : null))}
            onResizeEnd={(delta) => {
              setAxisGutterDrag(null);
              handleFacetTopHeaderResize({ currentSize: facetTopHeaderPx, delta });
            }}
            isInAxisArea={true}
          />
        )}
        {axisGutterPreview && axisGutterDrag && (
          <VirtualResizeLine
            orientation={axisGutterDrag.orientation}
            position={axisGutterPreview.position}
            isVisible={true}
            displaySize={axisGutterPreview.size}
          />
        )}
        <GridResizeOverlay
          columns={columns}
          rows={rows}
          columnTemplate={plotTemplateColumns}
          rowTemplate={plotRowsSpec}
          leftFixedWidth={leftFixedWidthPx}
          bottomFixedHeight={dynamicXAxisPx}
          topHeaderHeight={topHeaderHeight}
          rowHandleLength={rowResizeHandleLength}
          columnHandleLength={columnResizeHandleLength}
          topColumnHandleLength={topColumnHandleLength}
          containerWidth={containerDimensions.width}
          containerHeight={containerDimensions.height}
          horizontalScrollOffset={scrollOffsets.horizontal}
          verticalScrollOffset={scrollOffsets.vertical}
          // Measure the visible (translated) plot grid that paints the cell
          // divider borders — not the hidden vertical-scroll mirror (plotGridRef).
          // The mirror lives in a container with a different available width, so
          // its flexible columns can drift from the visible grid and pull the
          // handles off the real gridlines. Measuring child edges relative to the
          // grid's own rect cancels the scroll translate, so positions stay
          // scroll-independent (the overlay re-applies scroll offsets above).
          plotGridRef={plotsTranslateRef}
          previewColumnResize={allowColumnResize ? cellSizeOverrides.previewColumnResize : undefined}
          previewRowResize={allowRowResize ? cellSizeOverrides.previewRowResize : undefined}
          onColumnResize={allowColumnResize ? cellSizeOverrides.handleColumnResize : undefined}
          onRowResize={allowRowResize ? cellSizeOverrides.handleRowResize : undefined}
          facetLeftHeaderPx={facetLeftHeaderPx}
          facetLeftValueWidthsPx={facetLeftValueWidthsPx}
          facetTopValueHeightsPx={facetTopValueHeightsPx}
          previewFacetColumnResize={previewFacetColumnResize}
          previewFacetRowResize={previewFacetRowResize}
          onFacetColumnResize={handleFacetColumnResize}
          onFacetRowResize={handleFacetRowResize}
          measureBandColWidthsPx={yMeasureBandWidthsPx}
          measureBandRowHeightsPx={xMeasureBandHeightsPx}
          previewMeasureBandColumnResize={previewFacetColumnResize}
          previewMeasureBandRowResize={previewFacetRowResize}
          onMeasureBandColumnResize={handleMeasureBandColumnResize}
          onMeasureBandRowResize={handleMeasureBandRowResize}
        />
      </div>


      {/* Y-axis label style popover */}
      <AxisLabelStylePopover
        anchorEl={yLabelPopoverAnchor}
        onClose={handleYLabelPopoverClose}
        axis="y"
        hasCategories={gridHasCategories(grid, 'y')}
        style={axisLabelStyles.yAxis}
        onChange={handleYLabelStyleChange}
      />
    </div>
    </FacetDividersContext.Provider>
  );
};
