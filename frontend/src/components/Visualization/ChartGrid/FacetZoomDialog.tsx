// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect } from 'react';
import { Dialog, DialogTitle, DialogContent, IconButton } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import * as Plot from '@observablehq/plot';
import { GridResultModel, getPlotGridCellById } from '../../../observable-plot-generator/gridModel';
import { clipsAxis, getValueAxes } from '../../../observable-plot-generator/domains/axisRange';
import { clipMarks, flatMarks } from '../../../observable-plot-generator/utils/plotMarks';
import ObservablePlot from '../ObservablePlot';
import { keepXTickLabelsInside } from '../keepTickLabelsInside';
import { formatNumericTick, isContinuousNumericDomain } from '../../../observable-plot-generator/utils/numericTickFormat';
import {
  categoryLabelsOf,
  computeZoomBandXAxis,
  computeZoomBandYAxis,
  computeZoomRotatedLabels,
  dateCategoryLabelOf,
} from './utils/layoutUtils';
import { getCategoryAxes } from '../../../observable-plot-generator/domains/categoryAxis';
import { formatBin } from '../../../utils/binningUtils';
import { rescaleZoomPlotAxes } from './utils/rescaleZoomAxes';
import { fittingTimeTickInterval } from './utils/timeAxisTicks';
import { useFullscreenPortalTarget } from '../../../hooks/useFullscreenPortalTarget';
import type { CellSourceSize } from './PlotArea';

/**
 * Default a continuous numeric axis to the compact SI tick formatter, matching
 * the external gutter axes (XAxes/YAxes). The zoom dialog renders the cell's
 * own scale options directly, so without this large values would fall back to
 * Observable Plot defaults (full numbers) here.
 */
function withCompactNumericTicks(axisOptions: any): any {
  if (!axisOptions || axisOptions.tickFormat !== undefined) return axisOptions;
  if (!isContinuousNumericDomain(axisOptions.domain, axisOptions.type)) return axisOptions;
  return { ...axisOptions, tickFormat: formatNumericTick };
}

/** Font size of the dialog's chart, axis labels included. */
const ZOOM_FONT_PX = 14;
/** What Plot leaves free right of the frame when no margin is set. */
const PLOT_MARGIN_RIGHT_PX = 20;

const ESC_UNLOCK_FALLBACK_MS = 1000;
/** Cancels a scheduled Esc unlock (so a re-opened dialog keeps its lock). */
let cancelPendingUnlock: (() => void) | null = null;

interface FacetZoomDialogProps {
  grid: GridResultModel;
  plotId: string | null;
  onClose: () => void;
  /** Rendered size of the source cell; marks are scaled up from it. */
  sourceSize?: CellSourceSize;
  autoExpandPinnedComparison?: boolean;
  onAutoExpandPinnedComparisonChange?: (enabled: boolean) => void;
}

/**
 * Modal overlay that enlarges a single facet cell for closer inspection.
 * Renders the cell's plot with axes intact (no suppressAxes), rescaled to this
 * cell's data, except for axes with a fixed range. No filter changes, no
 * re-query — purely a client-side view.
 * Dots and line strokes grow with the enlargement (see scaleMarkSizes).
 */
const FacetZoomDialog: React.FC<FacetZoomDialogProps> = ({
  grid,
  plotId,
  onClose,
  sourceSize,
  autoExpandPinnedComparison,
  onAutoExpandPinnedComparisonChange,
}) => {
  // Portal into the fullscreen element when active so the dialog is painted
  // above the fullscreen layer instead of behind it (defaults to document.body).
  const portalTarget = useFullscreenPortalTarget();
  const cell = getPlotGridCellById(grid, plotId);

  // In browser fullscreen, Esc is consumed by the browser (exits fullscreen) and
  // never reaches the page, so the dialog would stay open. While the dialog is
  // open, ask the browser (Keyboard Lock API, Chromium only) to deliver Esc to
  // the page so it closes the dialog first; the next Esc exits fullscreen.
  // The unlock is deferred until the Esc key is released (or a short fallback
  // timeout): the dialog closes on keydown, and unlocking right then would let
  // that same key press also exit fullscreen.
  useEffect(() => {
    const keyboard = (navigator as any).keyboard;
    if (!document.fullscreenElement || typeof keyboard?.lock !== 'function') return undefined;
    cancelPendingUnlock?.();
    Promise.resolve(keyboard.lock(['Escape'])).catch(() => {});
    return () => {
      const unlock = () => {
        cancelPendingUnlock?.();
        keyboard.unlock?.();
      };
      const timer = window.setTimeout(unlock, ESC_UNLOCK_FALLBACK_MS);
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.key === 'Escape') unlock();
      };
      document.addEventListener('keyup', onKeyUp, true);
      cancelPendingUnlock = () => {
        window.clearTimeout(timer);
        document.removeEventListener('keyup', onKeyUp, true);
        cancelPendingUnlock = null;
      };
    };
  }, []);

  if (!cell) return null;

  // Strip explicit margins AND intrinsic width/height from the grid-optimised
  // options. Grid cells size themselves via CSS grid tracks (bar/tick-strip) or
  // baked-in width/height (box-plot); in the dialog we want every chart type to
  // fill the container instead, so we drop those and let ObservablePlot use the
  // observed dialog size.
  const {
    marginLeft: _ml,
    marginRight: _mr,
    marginTop: _mt,
    marginBottom: _mb,
    width: _w,
    height: _h,
    ...restOptions
  } = cell.content.options as any;
  // Compact ticks need the original domain to detect a numeric range; rescale
  // then drops that domain so Plot autoscales this cell.
  const { x: rescaledX, y: rescaledY } = rescaleZoomPlotAxes({
    ...restOptions,
    x: withCompactNumericTicks(restOptions.x),
    y: withCompactNumericTicks(restOptions.y),
  });
  const xAxis = rescaledX ?? restOptions.x;
  const yAxis = rescaledY ?? restOptions.y;

  // Band Y (horizontal charts): size left margin from longest label + ellipsis.
  const yIsBand = yAxis?.type === 'band' && Array.isArray(yAxis?.domain);
  const bandY = yIsBand ? computeZoomBandYAxis(categoryLabelsOf({ ...restOptions, y: yAxis }, 'y')) : null;
  const marginLeft = bandY ? bandY.marginPx : 80;

  // Band X (vertical charts): horizontal labels with single-line ellipsis.
  // Clears any char-truncating tickFormat from bar options.
  const xIsBand = xAxis?.type === 'band' && Array.isArray(xAxis?.domain);
  const bandX = xIsBand
    ? computeZoomBandXAxis(Array.isArray(xAxis.domain) ? xAxis.domain.length : 1)
    : null;
  const xIsBins = getCategoryAxes(restOptions)?.x?.field.binWidth !== undefined;
  const rotatedX = bandX && xIsBins
    ? computeZoomRotatedLabels(categoryLabelsOf({ ...restOptions, x: xAxis }, 'x'))
    : undefined;
  const marginBottom = rotatedX?.marginBottom ?? (bandX ? bandX.marginBottomPx : 50);

  const bandAxisMarks: Plot.Markish[] = [];
  const bandLabelOf = (axis: 'x' | 'y') => {
    const binWidth = getCategoryAxes(restOptions)?.[axis]?.field.binWidth;
    const dateLabel = dateCategoryLabelOf(restOptions, axis);
    return (value: unknown) =>
      (binWidth !== undefined ? formatBin(value, binWidth) : dateLabel?.(value)) ?? String(value ?? '');
  };
  // Without a format, a number axis would write its bins as plain numbers, and a timeline its whole dates.
  const binTicks = (axis: 'x' | 'y') =>
    (getCategoryAxes(restOptions)?.[axis]?.field.binWidth !== undefined || dateCategoryLabelOf(restOptions, axis)
      ? { tickFormat: bandLabelOf(axis) }
      : {});
  if (bandY) {
    bandAxisMarks.push(
      Plot.axisY({
        textOverflow: 'ellipsis',
        lineWidth: bandY.lineWidthEm,
        title: bandLabelOf('y'),
        ...binTicks('y'),
      } as any),
    );
  }
  if (bandX) {
    bandAxisMarks.push(
      Plot.axisX({
        textOverflow: 'ellipsis',
        lineWidth: bandX.lineWidthEm,
        marginBottom: bandX.marginBottomPx,
        title: bandLabelOf('x'),
        ...binTicks('x'),
        ...rotatedX,
      } as any),
    );
  }

  // An axis with a fixed range keeps it, so marks beyond it have to be cut. The
  // grid cell cuts them at its border, but here the axes are drawn around the frame.
  // The same goes for marks that span the shared domain (`__cellDomains`).
  const marks = (['x', 'y'] as const)
    .filter((axis) => restOptions.__cellDomains?.[axis]
      || (getValueAxes(restOptions)?.[axis]?.range && clipsAxis(restOptions, axis)))
    .reduce(clipMarks, flatMarks(restOptions));

  const timeTicksOfX = bandX ? undefined : fittingTimeTickInterval(xAxis, ZOOM_FONT_PX);

  const zoomedOptions: Plot.PlotOptions = {
    ...restOptions,
    ...(xAxis ? { x: bandX ? { ...xAxis, axis: null, tickFormat: undefined } : xAxis } : {}),
    ...(yAxis ? { y: bandY ? { ...yAxis, axis: null } : yAxis } : {}),
    marks: [...marks, ...bandAxisMarks],
    marginLeft,
    marginBottom,
    style: { ...(restOptions.style ?? {}), fontSize: `${ZOOM_FONT_PX}px` },
    // Dates on X need more room than Plot's ticks leave them, as in the grid (see XAxes).
    ...(timeTicksOfX
      ? { __forFrame: (width: number) => ({ x: { ...xAxis, ticks: timeTicksOfX(width - marginLeft - PLOT_MARGIN_RIGHT_PX) } }) }
      : {}),
  };

  return (
    <Dialog
      open={true}
      onClose={onClose}
      container={portalTarget}
      fullWidth
      maxWidth="xl"
      PaperProps={{ sx: { height: '80vh' } }}
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pr: 1 }}>
        {cell.metadata?.title || 'Facet zoom'}
        <IconButton size="small" onClick={onClose} aria-label="Close zoom">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', p: 2, overflow: 'hidden' }}>
        <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
          <ObservablePlot
            options={zoomedOptions}
            plotId={`zoom-${cell.id}`}
            onPlotReady={bandX ? undefined : keepXTickLabelsInside}
            markScaleReference={sourceSize}
            autoExpandPinnedComparison={autoExpandPinnedComparison}
            onAutoExpandPinnedComparisonChange={onAutoExpandPinnedComparisonChange}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default FacetZoomDialog;
