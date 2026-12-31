// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Tooltip } from '@mui/material';
import DoNotDisturbAltIcon from '@mui/icons-material/DoNotDisturbAlt';
import { Field } from '../../../types';
import ObservablePlot from '../ObservablePlot';
import { fittingTimeTicks } from './utils/timeAxisTicks';
import PieSvgRenderer from './renderers/PieSvgRenderer';
import TableCellTooltip, { TABLE_CELL_ID_ATTRIBUTE } from './TableCellTooltip';
import BrushOverlay, { BrushRectangle, BrushResult } from './BrushOverlay';
import styles from './ChartGrid.module.css';
import { buildPlotGridSizingStyle } from './utils/layoutUtils';
import { dividerBorder, useFacetDividers, type FacetDividers } from './utils/facetDividers';
import { GanttMeasurementResult, projectMeasurement } from './utils/ganttMeasure';
import { useGanttMeasurement } from './hooks/useGanttMeasurement';
import { T } from '../../../theme/tokens';
import {
  EmptyGridCellModel,
  GridCellModel,
  GridResultModel,
  hasColumnHeaders,
  hasFacetHeaders,
  MarkSymbolSpec,
  PieGridCellModel,
  PlotGridCellModel,
  TableGridCellModel,
} from '../../../observable-plot-generator/gridModel';
import { buildSymbolPreviewLayout, symbolAreaToSideLength } from './utils/discreteGridSymbolLayout';
import { useDoubleTap } from './hooks/useDoubleTap';
import { useChartCellBackground } from './hooks/useChartCellBackground';
import { inkOnFill } from './utils/cellInk';
import { mapRangeBetween, NO_PAN_ATTRIBUTE, useViewportGestures } from './viewport/useViewportGestures';
import { lockedAxisMessage, showLockedAxisHint } from './viewport/lockedAxisHint';
import { liveAxisProjection, useLiveViewportVersion, useViewportPreview } from './viewport/useViewportPreview';
import { clipsAxis } from '../../../observable-plot-generator/domains/axisRange';
import { getViewportAxes, type ViewportRange } from '../../../observable-plot-generator/viewport/chartViewport';
import type { ViewportGridConfig } from './viewport/viewportController';

export interface PlotBrushEvent {
  brush: BrushResult;
  plotElement: SVGSVGElement | HTMLElement;
  xField?: Field;
  yField?: Field;
  /** Viewport key of the brushed axis; absent when the chart can't pan/zoom it. */
  viewportColumn?: string;
}

/** A rectangle dragged for a zoom on a chart with two value axes (scatter). */
export interface PlotRectangleEvent {
  /** Pixel ranges inside the cell, from the lower to the higher (as `startPx` and `endPx` of a brush). */
  x: [number, number];
  y: [number, number];
  /** Shift was held at release, so the zoom applies to all sheets. */
  global: boolean;
  plotElement: Element;
  xField?: Field;
  yField?: Field;
  /** The pan/zoom viewport columns of the axes, where they have one. */
  viewportColumns: { x?: string; y?: string };
}

/**
 * The area of a map dragged for a zoom, in map space (see `latitudeToMapY`).
 * A drag along a border selects one direction and leaves the other out.
 */
export interface MapRectangle {
  x?: ViewportRange;
  y?: ViewportRange;
  /** Map-space degrees per pixel, i.e. how exact the drag is. */
  resolution: number;
  /** Shift was held at release, so the zoom applies to all sheets. */
  global?: boolean;
}

/** Rendered size of the cell, so Zoom facet can scale marks up from it. */
export interface CellSourceSize {
  width: number;
  height: number;
}

export type CellContextMenuHandler = (
  plotId: string,
  clientX: number,
  clientY: number,
  sourceSize?: CellSourceSize,
) => void;

export type CellZoomHandler = (plotId: string, sourceSize?: CellSourceSize) => void;

function measureCell(el: HTMLElement | null): CellSourceSize | undefined {
  if (!el) return undefined;
  const { width, height } = el.getBoundingClientRect();
  return width > 0 && height > 0 ? { width, height } : undefined;
}

interface PlotAreaProps {
  /** Set on scatter charts: a zoom drag away from the borders draws a rectangle. */
  onRectangle?: (event: PlotRectangleEvent) => void;
  grid: GridResultModel;
  plotsTranslateRef: React.RefObject<HTMLDivElement>;
  plotTemplateColumns: string;
  plotRowsSpec: string;
  totalContentWidthPx: number;
  onPlotRenderComplete?: (plotId: string) => void;
  brushDisabled?: boolean;
  onBrushEnd?: (event: PlotBrushEvent) => void;
  /** Set on maps with coordinates: a zoom drag draws a rectangle. */
  onMapRectangle?: (rectangle: MapRectangle) => void;
  /** Enables Alt/Option+drag span measurement (Gantt charts only). */
  isGanttChart?: boolean;
  /** Pan/zoom (Alt+wheel, drag, double-click reset) on pannable axes. */
  viewport?: ViewportGridConfig;
  onCellContextMenu?: CellContextMenuHandler;
  /** Touch double tap on a cell (tablet Zoom facet) */
  onCellZoom?: CellZoomHandler;
  autoExpandPinnedComparison?: boolean;
  onAutoExpandPinnedComparisonChange?: (enabled: boolean) => void;
  /**
   * Current scroll offsets of the synced scroll layers. The plot grid itself
   * is never natively scrolled vertically -- it's translated by `-vertical`
   * to stay in sync with the vertical scroll layer (see useScrollSync) -- so
   * any overlay that must stay pinned within the visible viewport (e.g. the
   * Gantt measurement label) needs these to cancel that translate out.
   */
  horizontalScrollOffset?: number;
  verticalScrollOffset?: number;
}

/**
 * Remove axis labels and axis rendering for external axis display.
 * Preserve grid on measure axes (stable positioning) but disable on category axes (would shift with padding).
 * Force all margins and insets to 0 so plots fill cells exactly with no offset.
 */
function suppressAxes(options: any, hideX: boolean, hideY: boolean) {
  const next = { ...options };
  next.marginLeft = 0;
  next.marginRight = 0;
  next.marginTop = 0;
  next.marginBottom = 0;
  next.inset = 0;
  next.insetLeft = 0;
  next.insetRight = 0;
  next.insetTop = 0;
  next.insetBottom = 0;
  // The grid lines of a time axis on the ticks its strip labels (see XAxes). A map has no such axis.
  next.__forFrame ??= (width: number) => {
    const ticks = fittingTimeTicks(next.x, width);
    return ticks ? { x: { ...next.x, ticks } } : {};
  };

  if (hideX) {
    next.x = {
      ...(next.x || {}),
      label: '',
      axis: false,
    };
  }
  if (hideY) {
    next.y = {
      ...(next.y || {}),
      label: '',
      axis: false,
    };
  }
  return next;
}

function buildBaseCellStyle(cell: GridCellModel, dividers: FacetDividers): React.CSSProperties {
  const facetBg = (cell.content as any).facetBackground;
  return {
    gridColumn: cell.position.col + 1,
    gridRow: cell.position.row + 1,
    borderRight: dividerBorder(dividers.afterColumn, cell.position.col),
    borderBottom: dividerBorder(dividers.afterRow, cell.position.row),
    ...(facetBg?.backgroundColor && !facetBg.isMixed
      ? { backgroundColor: facetBg.backgroundColor }
      : {}),
  };
}

const PlotArea: React.FC<PlotAreaProps> = ({
  grid,
  plotsTranslateRef,
  plotTemplateColumns,
  plotRowsSpec,
  totalContentWidthPx,
  onPlotRenderComplete,
  brushDisabled,
  onBrushEnd,
  onRectangle,
  onMapRectangle,
  isGanttChart,
  viewport,
  onCellContextMenu,
  onCellZoom,
  autoExpandPinnedComparison,
  onAutoExpandPinnedComparisonChange,
  horizontalScrollOffset = 0,
  verticalScrollOffset = 0,
}) => {
  // Store rendered plot elements per cell so the brush can access scales
  const plotElementsRef = useRef<Record<string, SVGSVGElement | HTMLElement>>({});

  const handlePlotReady = useCallback((plotId: string, element: SVGSVGElement | HTMLElement) => {
    plotElementsRef.current[plotId] = element;
  }, []);

  const cells = grid.cells;

  // Facet peers of a cell along a measured axis: cells sharing that axis'
  // scale (same grid column for x, same row for y). Gantt measurements may
  // span into them.
  const getPeerPlotElements = useCallback((cellId: string, axis: 'x' | 'y'): Element[] => {
    const self = cells.find((c) => c.id === cellId);
    if (!self) return [];
    return cells
      .filter((c) => c.id !== cellId && c.content.kind === 'plot')
      .filter((c) => (axis === 'x' ? c.position.col === self.position.col : c.position.row === self.position.row))
      .map((c) => plotElementsRef.current[c.id])
      .filter((el): el is SVGSVGElement | HTMLElement => !!el);
  }, [cells]);

  // Mirrors legacy `spec.facetLabels ? 2 : 1` placement: when any facet headers
  // are present, the plot area sits in row 2 below the header row.
  const gridRow = hasFacetHeaders(grid) || hasColumnHeaders(grid) ? 2 : 1;
  const hasTableCells = useMemo(() => cells.some((cell) => cell.content.kind === 'table-cell'), [cells]);
  const cellBackground = useChartCellBackground();

  return (
    <div style={{ gridColumn: 1, gridRow, overflow: 'hidden', position: 'relative' }}>
      <div
        ref={plotsTranslateRef}
        style={{
          ...buildPlotGridSizingStyle({
            plotTemplateColumns,
            plotRowsSpec,
            totalContentWidthPx,
            columnSizes: grid.layout.columnSizes,
          }),
          willChange: 'transform',
        }}
      >
        {cells.map((cell, index) => {
          const key = cell.id || String(index);
          switch (cell.content.kind) {
            case 'plot':
              return (
                <PlotCell
                  key={key}
                  cell={cell as PlotGridCellModel}
                  plotElementsRef={plotElementsRef}
                  getPeerPlotElements={getPeerPlotElements}
                  onPlotReady={handlePlotReady}
                  onPlotRenderComplete={onPlotRenderComplete}
                  brushDisabled={brushDisabled}
                  onBrushEnd={onBrushEnd}
                  onRectangle={onRectangle}
                  onMapRectangle={onMapRectangle}
                  isGanttChart={isGanttChart}
                  viewport={viewport}
                  viewportRefresh={!!grid.viewportRefresh}
                  onCellContextMenu={onCellContextMenu}
                  onCellZoom={onCellZoom}
                  autoExpandPinnedComparison={autoExpandPinnedComparison}
                  onAutoExpandPinnedComparisonChange={onAutoExpandPinnedComparisonChange}
                  horizontalScrollOffset={horizontalScrollOffset}
                  verticalScrollOffset={verticalScrollOffset}
                />
              );
            case 'pie':
              return (
                <PieCell
                  key={key}
                  cell={cell as PieGridCellModel}
                  onPlotRenderComplete={onPlotRenderComplete}
                  onCellContextMenu={onCellContextMenu}
                  onCellZoom={onCellZoom}
                />
              );
            case 'table-cell':
              return (
                <TableCell
                  key={key}
                  cell={cell as TableGridCellModel}
                  cellBackground={cellBackground}
                  onCellContextMenu={onCellContextMenu}
                />
              );
            case 'empty':
              return (
                <EmptyCell
                  key={key}
                  cell={cell as EmptyGridCellModel}
                />
              );
            default:
              return null;
          }
        })}
      </div>
      {hasTableCells && (
        <TableCellTooltip containerRef={plotsTranslateRef} cells={cells} config={grid.tableTooltip} />
      )}
    </div>
  );
};

interface PlotCellProps {
  /** Set on scatter charts: a zoom drag away from the borders draws a rectangle. */
  onRectangle?: (event: PlotRectangleEvent) => void;
  cell: PlotGridCellModel;
  plotElementsRef: React.MutableRefObject<Record<string, SVGSVGElement | HTMLElement>>;
  getPeerPlotElements: (cellId: string, axis: 'x' | 'y') => Element[];
  onPlotReady: (plotId: string, element: SVGSVGElement | HTMLElement) => void;
  onPlotRenderComplete?: (plotId: string) => void;
  brushDisabled?: boolean;
  onBrushEnd?: (event: PlotBrushEvent) => void;
  /** Set on maps with coordinates: a zoom drag draws a rectangle. */
  onMapRectangle?: (rectangle: MapRectangle) => void;
  isGanttChart?: boolean;
  viewport?: ViewportGridConfig;
  /** The grid only re-applied a pan/zoom viewport (same data and cells). */
  viewportRefresh?: boolean;
  onCellContextMenu?: CellContextMenuHandler;
  onCellZoom?: CellZoomHandler;
  autoExpandPinnedComparison?: boolean;
  onAutoExpandPinnedComparisonChange?: (enabled: boolean) => void;
  horizontalScrollOffset?: number;
  verticalScrollOffset?: number;
}

const PlotCell: React.FC<PlotCellProps> = ({
  cell,
  plotElementsRef,
  getPeerPlotElements,
  onPlotReady,
  onPlotRenderComplete,
  brushDisabled,
  onBrushEnd,
  onRectangle,
  onMapRectangle,
  isGanttChart,
  viewport,
  viewportRefresh = false,
  onCellContextMenu,
  onCellZoom,
  autoExpandPinnedComparison,
  onAutoExpandPinnedComparisonChange,
  horizontalScrollOffset = 0,
  verticalScrollOffset = 0,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const dividers = useFacetDividers();
  const facetBg = cell.content.facetBackground;
  const xField = cell.metadata?.xField;
  const yField = cell.metadata?.yField;

  const getPlotElement = useCallback(() => plotElementsRef.current[cell.id], [plotElementsRef, cell.id]);
  const getMeasurePeers = useCallback(
    (axis: 'x' | 'y') => getPeerPlotElements(cell.id, axis),
    [getPeerPlotElements, cell.id],
  );
  // Gantt spans are measured along the timeline only; the other axis is the
  // category band (lanes), across which a distance means nothing.
  const ganttTimelineAxis: 'x' | 'y' | undefined = isGanttChart
    ? ((cell.content.options as any)?.x?.type === 'band' ? 'y' : 'x')
    : undefined;
  const controller = viewport?.controller;
  const cellOptions = cell.content.options;
  const getMeasureProjection = useCallback(
    () => (ganttTimelineAxis ? liveAxisProjection(cellOptions, ganttTimelineAxis, controller, getPlotElement()) : null),
    [ganttTimelineAxis, cellOptions, controller, getPlotElement],
  );
  const projectMeasureValue = useCallback(
    (value: number) => getMeasureProjection()?.project(value) ?? null,
    [getMeasureProjection],
  );

  const {
    measurement,
    onBrushMove: handleMeasureBrushMove,
    onBrushEnd: handleMeasureBrushEnd,
    onDragStart: handleDragStart,
    onCellClick,
    onGripPointerDown,
  } = useGanttMeasurement({
    isGanttChart,
    getPlotElement,
    xField,
    yField,
    getPeerPlotElements: getMeasurePeers,
    projectValue: projectMeasureValue,
  });

  // A measurement is kept in data values, so it follows pan/zoom: re-project
  // it against the live viewport on every render, and re-render with the
  // gesture preview while one is shown.
  useLiveViewportVersion(measurement ? controller : undefined);
  const measureProjection = measurement ? getMeasureProjection() : null;
  const displayedMeasurement = measurement && measureProjection
    ? projectMeasurement(measurement, measureProjection.project, measureProjection.rangeStart, measureProjection.rangeEnd)
    : measurement;

  useViewportGestures({
    wrapperRef,
    options: cell.content.options,
    getPlotElement,
    controller: viewport?.controller,
    independentDomains: viewport?.independentDomains,
  });
  const refreshViewportPreview = useViewportPreview({
    wrapperRef,
    options: cell.content.options,
    getPlotElement,
    controller: viewport?.controller,
  });

  // New data or configuration invalidates a measurement; a pan/zoom refresh
  // of the same chart does not (it is re-projected above).
  const viewportRefreshRef = useRef(viewportRefresh);
  viewportRefreshRef.current = viewportRefresh;
  useEffect(() => {
    if (!viewportRefreshRef.current) handleDragStart();
  }, [cell.content.options, handleDragStart]);

  // ObservablePlot only skips work when `options` is reference-identical, and a rebuild
  // means re-running Plot.plot() and replacing the SVG. Deriving a fresh object on every
  // render would tie that cost to any re-render of PlotArea, whatever its cause.
  const opts = useMemo(
    () => suppressAxes(cell.content.options, true, true),
    [cell.content.options],
  );

  const handleCellBrushMove = (brush: BrushResult) => {
    handleMeasureBrushMove(brush);
  };

  const handleCellBrushEnd = (brush: BrushResult) => {
    handleMeasureBrushEnd(brush);
    if (brush.gesture === 'measure') return;

    // A map has no x/y scale: a band along its border is a rectangle with one direction.
    if (onMapRectangle) {
      const rect = wrapperRef.current?.getBoundingClientRect();
      if (!rect) return;
      const offset = brush.axis === 'x' ? rect.left : rect.top;
      const range = mapRangeBetween(
        plotElementsRef.current[cell.id], cell.content.options, brush.axis, [offset + brush.startPx, offset + brush.endPx], controller,
      );
      if (!range) return;
      onMapRectangle({
        [brush.axis]: range,
        resolution: (range.max - range.min) / (brush.endPx - brush.startPx),
        global: brush.global,
      });
      return;
    }

    // A zoom filter applies to every facet, so it can't follow per-facet domains.
    if (viewport?.independentDomains?.[brush.axis]) {
      const rect = wrapperRef.current?.getBoundingClientRect();
      if (rect) {
        const isX = brush.axis === 'x';
        showLockedAxisHint(
          rect.left + (isX ? brush.currentAxisPx : brush.currentCrossAxisPx),
          rect.top + (isX ? brush.currentCrossAxisPx : brush.currentAxisPx),
          lockedAxisMessage([brush.axis], false),
        );
      }
      return;
    }

    const el = plotElementsRef.current[cell.id];
    if (!el) return;
    const viewportColumn = getViewportAxes(cell.content.options)?.[brush.axis]?.column;
    onBrushEnd?.({ brush, plotElement: el, xField, yField, viewportColumn });
  };

  const handleCellRectangleEnd = ({ clientX, clientY, global }: BrushRectangle) => {
    const el = plotElementsRef.current[cell.id];
    const x = mapRangeBetween(el, cell.content.options, 'x', clientX, controller);
    const y = mapRangeBetween(el, cell.content.options, 'y', clientY, controller);
    if (!x || !y) return;
    onMapRectangle?.({ x, y, resolution: (x.max - x.min) / (clientX[1] - clientX[0]), global });
  };

  // A rectangle needs a range on both axes. Its filters apply to every facet,
  // so it can't follow per-facet domains either (as a band can't, see above).
  const drawsRectangle = !!onRectangle
    && xField?.flavour === 'continuous' && yField?.flavour === 'continuous'
    && !viewport?.independentDomains?.x && !viewport?.independentDomains?.y;
  const handleCellRectangleZoom = ({ clientX, clientY, global }: BrushRectangle) => {
    const el = plotElementsRef.current[cell.id];
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!el || !rect) return;
    const axes = getViewportAxes(cell.content.options);
    onRectangle?.({
      x: [clientX[0] - rect.left, clientX[1] - rect.left],
      y: [clientY[0] - rect.top, clientY[1] - rect.top],
      global,
      plotElement: el,
      xField,
      yField,
      viewportColumns: { x: axes?.x?.column, y: axes?.y?.column },
    });
  };
  const handleRectangle = onMapRectangle ? handleCellRectangleEnd : drawsRectangle ? handleCellRectangleZoom : undefined;

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    onCellContextMenu?.(cell.id, e.clientX, e.clientY, measureCell(wrapperRef.current));
  };
  const doubleTap = useDoubleTap(onCellZoom && (() => onCellZoom(cell.id, measureCell(wrapperRef.current))));

  // Plot SVGs render with `overflow: visible` (see ObservablePlot), and with a
  // pan/zoom viewport or a fixed axis range marks extend past the visible
  // domain (cull margin, bars and line segments crossing the edge) -- clip them
  // at the cell along those axes, or they draw into neighbouring facets. `clip`
  // (unlike `hidden`) leaves the other axis visible for cross-facet measurements.
  const cellStyle: React.CSSProperties = {
    ...buildBaseCellStyle(cell, dividers),
    ...(clipsAxis(cell.content.options, 'x') ? { overflowX: 'clip' } : {}),
    ...(clipsAxis(cell.content.options, 'y') ? { overflowY: 'clip' } : {}),
  };

  return (
    <div
      ref={wrapperRef}
      className={styles.plotWrapper}
      style={cellStyle}
      onContextMenu={handleContextMenu}
      onClick={isGanttChart ? onCellClick : undefined}
      {...doubleTap}
    >
      {facetBg?.isMixed && (
        <Tooltip title="Mixed values in background field" placement="top" arrow>
          <DoNotDisturbAltIcon
            sx={{
              position: 'absolute',
              top: 2,
              right: 2,
              width: 14,
              height: 14,
              color: T.chartGlyphMuted,
              zIndex: 1,
            }}
          />
        </Tooltip>
      )}
      <BrushOverlay
        disabled={brushDisabled || (isGanttChart && !!(viewport?.independentDomains?.x || viewport?.independentDomains?.y))}
        onBrushEnd={handleCellBrushEnd}
        onRectangleEnd={handleRectangle}
        onBrushMove={handleCellBrushMove}
        measureEnabled={isGanttChart}
        measureAxis={ganttTimelineAxis}
        onDragStart={handleDragStart}
      >
        <div className={styles.observablePlotContainer}>
          <ObservablePlot
            key={cell.id}
            options={opts}
            plotId={cell.id}
            onRenderComplete={onPlotRenderComplete}
            onPlotReady={(el) => {
              onPlotReady(cell.id, el);
              refreshViewportPreview();
            }}
            autoExpandPinnedComparison={autoExpandPinnedComparison}
            onAutoExpandPinnedComparisonChange={onAutoExpandPinnedComparisonChange}
          />
        </div>
        {displayedMeasurement && (
          <GanttMeasurementOverlay
            cellRef={wrapperRef}
            measurement={displayedMeasurement}
            onGripPointerDown={onGripPointerDown}
            horizontalScrollOffset={horizontalScrollOffset}
            verticalScrollOffset={verticalScrollOffset}
          />
        )}
      </BrushOverlay>
    </div>
  );
};

const GRIP_HIT_WIDTH_PX = 10;
const GRIP_LINE_WIDTH_PX = 1;
/** Distance of the dimension-arrow/label row from the band's near edge. */
const ARROW_OFFSET_PX = 16;
const ARROW_SIZE_PX = 4;
const ARROW_SHAFT_THICKNESS_PX = 1;

/**
 * Snapped span-measurement result: live during an Alt/Option+drag, and
 * persisted afterward with two draggable grips (Perfetto/Chrome-tracing
 * style) to re-anchor either end onto a different bar boundary. A dimension
 * arrow (shaft + outward-pointing arrowheads, coloured per each end's own
 * snapped state) spans the two grips with the distance label sitting on top
 * of it as a rounded pill, breaking the line the way CAD/Figma redlines do.
 */
/**
 * How far the cell's near edge (top for 'x' measurements, left for 'y') is
 * scrolled out of view, and the cell's size along that axis. Clipping comes
 * from every scrolling/clipping ancestor (vertical: the plot area; horizontal:
 * the horizontal scroll layer).
 */
export function measureCellVisibility(cell: HTMLElement, isX: boolean): { hiddenPx: number; sizePx: number } {
  const rect = cell.getBoundingClientRect();
  let clipStart = -Infinity;
  for (let el = cell.parentElement; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    const overflow = isX ? style.overflowY : style.overflowX;
    if (overflow === 'visible') continue;
    const clip = el.getBoundingClientRect();
    clipStart = Math.max(clipStart, isX ? clip.top : clip.left);
  }
  const cellStart = isX ? rect.top : rect.left;
  return {
    hiddenPx: Number.isFinite(clipStart) ? Math.max(0, clipStart - cellStart) : 0,
    sizePx: isX ? rect.height : rect.width,
  };
}

const GanttMeasurementOverlay: React.FC<{
  cellRef: React.RefObject<HTMLElement>;
  measurement: GanttMeasurementResult;
  onGripPointerDown: (end: 'start' | 'end') => (e: React.PointerEvent) => void;
  /** Scroll offsets of the grid; they only trigger re-measuring the cell's visible part. */
  horizontalScrollOffset: number;
  verticalScrollOffset: number;
}> = ({ cellRef, measurement, onGripPointerDown, horizontalScrollOffset, verticalScrollOffset }) => {
  const { axis, leftPx, rightPx, leftSnapped, rightSnapped, label, crossSpan, leftClamped, rightClamped } = measurement;
  const isX = axis === 'x';
  // Band and grips cover this cell, or every facet cell the measurement spans.
  const crossStart: number | string = crossSpan ? crossSpan.start : 0;
  const crossSize: number | string = crossSpan ? crossSpan.end - crossSpan.start : '100%';
  // The band/grips stay anchored to the measured data position. The arrow and
  // label sit a fixed offset from the cell's near edge; when that edge is
  // scrolled out of view they follow the visible part of THIS cell, but never
  // leave it (in a faceted grid that would draw them over another facet).
  const [arrowCrossAxisOffsetPx, setArrowCrossAxisOffsetPx] = useState(ARROW_OFFSET_PX);
  useLayoutEffect(() => {
    const cell = cellRef.current;
    if (!cell) return;
    const { hiddenPx, sizePx } = measureCellVisibility(cell, isX);
    const max = Math.max(ARROW_OFFSET_PX, sizePx - ARROW_OFFSET_PX);
    setArrowCrossAxisOffsetPx(Math.min(max, hiddenPx + ARROW_OFFSET_PX));
  }, [cellRef, isX, horizontalScrollOffset, verticalScrollOffset]);
  const leftColor = leftSnapped ? T.statusSuccess : T.chartGlyphMuted;
  const rightColor = rightSnapped ? T.statusSuccess : T.chartGlyphMuted;
  const midPx = (leftPx + rightPx) / 2;

  const bandStyle: React.CSSProperties = {
    position: 'absolute',
    left: isX ? leftPx : crossStart,
    top: isX ? crossStart : leftPx,
    width: isX ? rightPx - leftPx : crossSize,
    height: isX ? crossSize : rightPx - leftPx,
    backgroundColor: T.chartBrushFill,
    pointerEvents: 'none',
    zIndex: 3,
  };

  // The arrow's own local box: spans left→right (or top→bottom), a fixed
  // offset from the band's near edge. Shaft + arrowheads are positioned
  // relative to THIS box so each half can carry its own endpoint's colour.
  const arrowTrackStyle: React.CSSProperties = isX
    ? { position: 'absolute', left: leftPx, top: arrowCrossAxisOffsetPx, width: rightPx - leftPx, height: 0, pointerEvents: 'none', zIndex: 4 }
    : { position: 'absolute', top: leftPx, left: arrowCrossAxisOffsetPx, height: rightPx - leftPx, width: 0, pointerEvents: 'none', zIndex: 4 };
  const shaftStyle: React.CSSProperties = isX
    ? { position: 'absolute', left: 0, right: 0, top: -ARROW_SHAFT_THICKNESS_PX / 2, height: ARROW_SHAFT_THICKNESS_PX, background: `linear-gradient(to right, ${leftColor}, ${rightColor})` }
    : { position: 'absolute', top: 0, bottom: 0, left: -ARROW_SHAFT_THICKNESS_PX / 2, width: ARROW_SHAFT_THICKNESS_PX, background: `linear-gradient(to bottom, ${leftColor}, ${rightColor})` };
  // CSS border-triangle trick: the colored side is the triangle's flat base,
  // the two transparent sides taper it to a point opposite that base.
  const nearArrowheadStyle: React.CSSProperties = isX
    ? { position: 'absolute', left: 0, top: 0, width: 0, height: 0, transform: 'translate(0, -50%)', borderTop: `${ARROW_SIZE_PX}px solid transparent`, borderBottom: `${ARROW_SIZE_PX}px solid transparent`, borderRight: `${ARROW_SIZE_PX + 1}px solid ${leftColor}` }
    : { position: 'absolute', top: 0, left: 0, width: 0, height: 0, transform: 'translate(-50%, 0)', borderLeft: `${ARROW_SIZE_PX}px solid transparent`, borderRight: `${ARROW_SIZE_PX}px solid transparent`, borderBottom: `${ARROW_SIZE_PX + 1}px solid ${leftColor}` };
  const farArrowheadStyle: React.CSSProperties = isX
    ? { position: 'absolute', right: 0, top: 0, width: 0, height: 0, transform: 'translate(0, -50%)', borderTop: `${ARROW_SIZE_PX}px solid transparent`, borderBottom: `${ARROW_SIZE_PX}px solid transparent`, borderLeft: `${ARROW_SIZE_PX + 1}px solid ${rightColor}` }
    : { position: 'absolute', bottom: 0, left: 0, width: 0, height: 0, transform: 'translate(-50%, 0)', borderLeft: `${ARROW_SIZE_PX}px solid transparent`, borderRight: `${ARROW_SIZE_PX}px solid transparent`, borderTop: `${ARROW_SIZE_PX + 1}px solid ${rightColor}` };

  const labelStyle: React.CSSProperties = {
    position: 'absolute',
    left: isX ? midPx : arrowCrossAxisOffsetPx,
    top: isX ? arrowCrossAxisOffsetPx : midPx,
    transform: 'translate(-50%, -50%)',
    background: T.inverseSurface,
    color: T.inverseText,
    border: `1px solid ${T.inverseBorder}`,
    boxShadow: `0 1px 4px ${T.shadowStrong}`,
    fontSize: 11,
    fontWeight: 600,
    padding: '3px 8px',
    borderRadius: 999,
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    zIndex: 5,
  };

  const gripHitStyle = (px: number): React.CSSProperties => ({
    position: 'absolute',
    left: isX ? px - GRIP_HIT_WIDTH_PX / 2 : crossStart,
    top: isX ? crossStart : px - GRIP_HIT_WIDTH_PX / 2,
    width: isX ? GRIP_HIT_WIDTH_PX : crossSize,
    height: isX ? crossSize : GRIP_HIT_WIDTH_PX,
    cursor: isX ? 'ew-resize' : 'ns-resize',
    pointerEvents: 'auto',
    zIndex: 6,
  });
  const gripLineStyle = (snapped: boolean, color: string): React.CSSProperties => ({
    position: 'absolute',
    left: isX ? (GRIP_HIT_WIDTH_PX - GRIP_LINE_WIDTH_PX) / 2 : 0,
    top: isX ? 0 : (GRIP_HIT_WIDTH_PX - GRIP_LINE_WIDTH_PX) / 2,
    width: isX ? GRIP_LINE_WIDTH_PX : '100%',
    height: isX ? '100%' : GRIP_LINE_WIDTH_PX,
    backgroundColor: color,
    opacity: snapped ? 1 : 0.6,
    pointerEvents: 'none',
  });

  return (
    <>
      <div style={bandStyle} />
      <div style={arrowTrackStyle}>
        <div style={shaftStyle} />
        {!leftClamped && <div style={nearArrowheadStyle} />}
        {!rightClamped && <div style={farArrowheadStyle} />}
      </div>
      <div style={labelStyle}>{label}</div>
      {/* An end panned/zoomed out of view has no grip: it is clamped to the edge, not there. */}
      {!leftClamped && (
        <div style={gripHitStyle(leftPx)} {...{ [NO_PAN_ATTRIBUTE]: true }} onPointerDown={onGripPointerDown('start')} onClick={(e) => e.stopPropagation()}>
          <div style={gripLineStyle(leftSnapped, leftColor)} />
        </div>
      )}
      {!rightClamped && (
        <div style={gripHitStyle(rightPx)} {...{ [NO_PAN_ATTRIBUTE]: true }} onPointerDown={onGripPointerDown('end')} onClick={(e) => e.stopPropagation()}>
          <div style={gripLineStyle(rightSnapped, rightColor)} />
        </div>
      )}
    </>
  );
};

interface PieCellProps {
  cell: PieGridCellModel;
  onPlotRenderComplete?: (plotId: string) => void;
  onCellContextMenu?: CellContextMenuHandler;
  onCellZoom?: CellZoomHandler;
}

const PieCell: React.FC<PieCellProps> = ({ cell, onPlotRenderComplete, onCellContextMenu, onCellZoom }) => {
  const dividers = useFacetDividers();
  const facetBg = cell.content.facetBackground;
  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    onCellContextMenu?.(cell.id, e.clientX, e.clientY);
  };
  const doubleTap = useDoubleTap(onCellZoom && (() => onCellZoom(cell.id)));

  return (
    <div className={styles.plotWrapper} style={buildBaseCellStyle(cell, dividers)} onContextMenu={handleContextMenu} {...doubleTap}>
      {facetBg?.isMixed && (
        <Tooltip title="Mixed values in background field" placement="top" arrow>
          <DoNotDisturbAltIcon
            sx={{
              position: 'absolute',
              top: 2,
              right: 2,
              width: 14,
              height: 14,
              color: T.chartGlyphMuted,
              zIndex: 1,
            }}
          />
        </Tooltip>
      )}
      <div className={styles.observablePlotContainer}>
        <PieSvgRenderer
          pieSpec={cell.content.pieSpec}
          tooltipConfig={cell.content.tooltipConfig}
          plotId={cell.id}
          onRenderComplete={onPlotRenderComplete}
        />
      </div>
    </div>
  );
};

interface TableCellProps {
  cell: TableGridCellModel;
  /** The colour scheme's cell background, which a fill is mixed with. */
  cellBackground: string;
  /** Opens the cell menu (Reset Facet Sizes). A table cell has no Zoom facet, so also no double tap. */
  onCellContextMenu?: CellContextMenuHandler;
}

/**
 * Combined table cell: symbols (Tableau "Marks") and text rows (Tableau
 * "Label"/"Text") coexist in the same cell. The symbol fills the cell as a
 * background layer and the text is centered on top of it (z-stacked); when
 * only one is present the cell behaves like a pure symbol or pure text cell.
 * Text size follows the Labels font-size slider via `content.fontSize`.
 * The Background field fills the cell (`buildBaseCellStyle`).
 * The tooltip is drawn by `TableCellTooltip`, which finds the cell by its id attribute.
 */
const TableCell: React.FC<TableCellProps> = ({ cell, cellBackground, onCellContextMenu }) => {
  const dividers = useFacetDividers();
  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    onCellContextMenu?.(cell.id, e.clientX, e.clientY);
  };

  const { symbols, rows, fontSize, facetBackground } = cell.content;
  // Text on a fill takes the ink that reads on it; a row coloured by the Color field keeps its colour.
  const ink = inkOnFill(facetBackground?.backgroundColor, cellBackground);
  const hasSymbols = symbols.length > 0;
  const hasText = rows.length > 0;

  return (
    <div
      className={styles.tableCell}
      style={buildBaseCellStyle(cell, dividers)}
      onContextMenu={handleContextMenu}
      {...{ [TABLE_CELL_ID_ATTRIBUTE]: cell.id }}
    >
      {hasSymbols && <SymbolStack symbols={symbols} idPrefix={cell.id} />}
      {hasText && (
        <div
          className={styles.tableCellText}
          style={{
            ...(fontSize !== undefined ? { fontSize: `${fontSize}px` } : {}),
            ...(ink ? { color: ink } : {}),
          }}
        >
          {/* Values only: the tooltip of the cell names the field of each row. */}
          {rows.map((row, idx) => (
            <span
              key={`${cell.id}-row-${idx}`}
              className={styles.textRow}
              style={{
                ...(row.source === 'measure' ? { fontVariantNumeric: 'tabular-nums' } : {}),
                ...(row.color ? { color: row.color } : {}),
                ...(row.bold ? { fontWeight: 700 } : {}),
                ...(row.italic ? { fontStyle: 'italic' } : {}),
              }}
            >
              {row.value}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

interface SymbolStackProps {
  symbols: MarkSymbolSpec[];
  idPrefix: string;
}

const SymbolStack: React.FC<SymbolStackProps> = ({ symbols, idPrefix }) => {
  const placements = buildSymbolPreviewLayout(symbols.length);
  return (
    <svg
      className={styles.symbolPreviewStack}
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {placements.map((placement) => {
        const symbol = symbols[placement.index];
        const cx = placement.cx * 100;
        const cy = placement.cy * 100;
        const side = symbolAreaToSideLength(symbol.size) * placement.scale;
        return renderSymbolMark(symbol, cx, cy, side, `${idPrefix}-symbol-${placement.index}`);
      })}
    </svg>
  );
};

function renderSymbolMark(
  symbol: { symbol: string; color: string; opacity?: number },
  cx: number,
  cy: number,
  side: number,
  key: string,
): React.ReactNode {
  const half = side / 2;
  const fill = symbol.color;
  const opacity = symbol.opacity ?? 1;
  const common = { className: styles.symbolMark, fill, opacity };
  switch (symbol.symbol) {
    case 'square':
      return (
        <rect
          key={key}
          {...common}
          x={cx - half}
          y={cy - half}
          width={side}
          height={side}
        />
      );
    case 'triangle':
      return (
        <polygon
          key={key}
          {...common}
          points={`${cx},${cy - half} ${cx + half},${cy + half} ${cx - half},${cy + half}`}
        />
      );
    case 'diamond':
      return (
        <polygon
          key={key}
          {...common}
          points={`${cx},${cy - half} ${cx + half},${cy} ${cx},${cy + half} ${cx - half},${cy}`}
        />
      );
    case 'cross':
    case 'plus':
      return (
        <g key={key} {...common}>
          <rect x={cx - half} y={cy - side * 0.18} width={side} height={side * 0.36} />
          <rect x={cx - side * 0.18} y={cy - half} width={side * 0.36} height={side} />
        </g>
      );
    case 'circle':
    default:
      return <circle key={key} {...common} cx={cx} cy={cy} r={half} />;
  }
}

interface EmptyCellProps {
  cell: EmptyGridCellModel;
}

const EmptyCell: React.FC<EmptyCellProps> = ({ cell }) => {
  const dividers = useFacetDividers();
  return <div className={styles.emptyCell} style={buildBaseCellStyle(cell, dividers)} />;
};

// Memoize to prevent re-renders when props haven't changed. Use the default
// shallow comparator so newly-added props are checked automatically. A previous
// partial comparator ignored callback props and risked silently skipping
// updates when those callbacks carried fresh state.
export default React.memo(PlotArea);
