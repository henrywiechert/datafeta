// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import * as Plot from '@observablehq/plot';
import ObservablePlot from '../ObservablePlot';
import { keepYTickLabelsInside } from '../keepTickLabelsInside';
import { GridResultModel, getPlotGridCellAtRow } from '../../../observable-plot-generator/gridModel';
import { MIN_GRID_ROW_PX } from '../../../config/chartLayoutConfig';
import { DEFAULT_DIVIDER_PX, dividerBorder, dividerPx, useFacetDividers } from './utils/facetDividers';
import { categoryTicksFor } from './utils/categoryTicks';
import type { PopoverAnchor } from './labelPopoverControls';
import { isContinuousNumericDomain, numericTickFormatFor } from '../../../observable-plot-generator/utils/numericTickFormat';
import type { ViewportController } from './viewport/viewportController';
import { AXIS_LIVE_UPDATE_INTERVAL_MS, liveAxisDomain, useLiveViewportVersion } from './viewport/useViewportPreview';
import AxisViewportBar from './viewport/AxisViewportBar';
import AxisZoomGutter from './viewport/AxisZoomGutter';
import { useAxisRangePreview } from './hooks/useAxisRangePreview';
import { previewDomain } from './utils/axisRangeDrag';
import { getViewportAxes } from '../../../observable-plot-generator/viewport/chartViewport';
import type { ValueAxisActions } from '../../../utils/valueAxisActions';
import AxisRangeControl from './AxisRangeControl';
import CategoryAxisControl from './CategoryAxisControl';
import type { CategoryAxisActions } from '../../../utils/categoryAxisActions';

interface YAxesProps {
  grid: GridResultModel;
  rows: number;
  dynamicYAxisPx: number;
  rowHeights: number[]; // actual track heights in px per row
  hasRowFacets: boolean;
  /** Live pan/zoom viewport: ticks follow a gesture before the chart regenerates. */
  viewportController?: ViewportController;
  /** Y has independent per-facet domains, so the zoom wheel over the gutter cannot zoom it. */
  yIndependent?: boolean;
  /** Edits the range and the start of a value axis; without it (dashboards) ranges are only shown. */
  valueAxisActions?: ValueAxisActions;
  /** Filters by categories selected on an axis; without it (dashboards) nothing can be selected. */
  categoryAxisActions?: CategoryAxisActions;
  /** Font size of category labels; missing: the default size. */
  categoryFontSize?: number;
  /** Opens the style popover of the axis labels. */
  onEditLabels?: (anchor: PopoverAnchor) => void;
}

/**
 * Build axis-only plot options for external gutters.
 */
function buildYAxisOptions(
  domain: any,
  gutterPx: number,
  type?: string,
  padding?: number,
  ticks?: any,
  tickFormat?: any,
  reverse?: boolean,
) {
  const isCategorical = type === 'band';

  const first = Array.isArray(domain) ? domain[0] : undefined;
  const isDateString = typeof first === 'string' && /^\d{4}-\d{2}-\d{2}/.test(first);
  const isDateRange = !isCategorical && Array.isArray(domain) && domain.length === 2 &&
    ((first instanceof Date || domain[1] instanceof Date) || isDateString);

  return {
    frame: null,
    marginLeft: Math.max(12, gutterPx - 2),
    marginRight: 0,
    marginTop: 0,
    marginBottom: 0,
    inset: 0,
    x: { axis: null },
    y: {
      label: '',
      domain: domain ?? [0, 1],
      type: isCategorical ? 'band' : (isDateRange ? 'utc' : undefined),
      labelArrow: null,
      nice: false,
      ...(padding !== undefined && isCategorical ? { padding } : {}),
      ...(ticks !== undefined ? { ticks } : {}),
      ...(tickFormat !== undefined ? { tickFormat } : {}),
      ...(reverse ? { reverse } : {}),
    },
    marks: [Plot.axisY()],
  } as any;
}

const YAxes: React.FC<YAxesProps> = ({ grid, rows, dynamicYAxisPx, rowHeights, hasRowFacets, viewportController, yIndependent, valueAxisActions, categoryAxisActions, categoryFontSize, onEditLabels }) => {
  useLiveViewportVersion(viewportController, AXIS_LIVE_UPDATE_INTERVAL_MS);
  const [rangePreview, setRangePreview] = useAxisRangePreview(grid.cells);
  const dividers = useFacetDividers();

  return (
    <>
      {/* Left external y-axes gutter */}
      {Array.from({ length: rows }).map((_, r) => {
        const sample = getPlotGridCellAtRow(grid, r);
        const viewportColumn = getViewportAxes(sample?.content.options)?.y?.column;
        const yDomain = previewDomain(liveAxisDomain(sample?.content.options, 'y', viewportController), sample?.content.options, 'y', rangePreview);
        const yType = (sample?.content.options as any)?.y?.type;
        const yPadding = (sample?.content.options as any)?.y?.padding;
        const yTicks = (sample?.content.options as any)?.y?.ticks;
        const yReverse = (sample?.content.options as any)?.y?.reverse;
        const yTickFormat = (sample?.content.options as any)?.y?.tickFormat;
        // Default continuous numeric axes to a compact SI formatter so large
        // values render as "2M" rather than long, gutter-widening numbers.
        const yIsNumeric = isContinuousNumericDomain(yDomain, yType);
        const categoryTicks = categoryTicksFor(sample?.content.options, 'y', dynamicYAxisPx, categoryFontSize);
        const effectiveYTickFormat = categoryTicks
          ? categoryTicks.tickFormat
          : yTickFormat ?? (yIsNumeric ? numericTickFormatFor(yDomain) : undefined);
        // The plot beside the axis loses the line below it; a thicker line takes more of the track.
        const widerLinePx = Math.max(0, dividerPx(dividers.afterRow, r) - DEFAULT_DIVIDER_PX);
        const trackHeightPx = Math.max(1, (rowHeights[r] ?? MIN_GRID_ROW_PX) - widerLinePx);
        return (
          <AxisZoomGutter
            key={`y-axis-${r}`}
            options={sample?.content.options}
            axis="y"
            controller={viewportController}
            independent={yIndependent}
            style={{
              gridColumn: hasRowFacets ? 3 : 2,
              gridRow: r + 1,
              overflow: 'hidden',
              position: 'relative',
              borderBottom: r < rows - 1 ? dividerBorder(dividers.afterRow, r) : undefined,
            }}
          >
            <ObservablePlot onPlotReady={categoryTicks ? undefined : keepYTickLabelsInside} options={{ ...buildYAxisOptions(yDomain, dynamicYAxisPx, yType, yPadding, yTicks, effectiveYTickFormat, yReverse), height: trackHeightPx, marks: [Plot.axisY({ ...(yTicks !== undefined ? { ticks: yTicks } : {}), ...(effectiveYTickFormat !== undefined ? { tickFormat: effectiveYTickFormat } : {}), ...categoryTicks?.mark })] as any }} />
            <AxisRangeControl
              options={sample?.content.options}
              axis="y"
              actions={valueAxisActions}
              onPreview={setRangePreview}
              zoomed={viewportColumn !== undefined && viewportController?.get(viewportColumn) !== undefined}
            />
            <CategoryAxisControl
              options={sample?.content.options}
              axis="y"
              actions={categoryAxisActions}
              onEditLabels={onEditLabels}
            />
            <AxisViewportBar options={sample?.content.options} axis="y" controller={viewportController} />
          </AxisZoomGutter>
        );
      })}
    </>
  );
};

// Memoize to prevent re-renders when props haven't changed
export default React.memo(YAxes, (prevProps, nextProps) => {
  if (
    prevProps.rows !== nextProps.rows ||
    prevProps.dynamicYAxisPx !== nextProps.dynamicYAxisPx ||
    prevProps.hasRowFacets !== nextProps.hasRowFacets ||
    prevProps.viewportController !== nextProps.viewportController ||
    prevProps.yIndependent !== nextProps.yIndependent ||
    prevProps.valueAxisActions !== nextProps.valueAxisActions ||
    prevProps.categoryAxisActions !== nextProps.categoryAxisActions ||
    prevProps.categoryFontSize !== nextProps.categoryFontSize ||
    prevProps.onEditLabels !== nextProps.onEditLabels
  ) {
    return false;
  }

  if (prevProps.rowHeights !== nextProps.rowHeights) {
    if (prevProps.rowHeights.length !== nextProps.rowHeights.length) {
      return false;
    }
    for (let i = 0; i < prevProps.rowHeights.length; i++) {
      if (prevProps.rowHeights[i] !== nextProps.rowHeights[i]) {
        return false;
      }
    }
  }

  if (prevProps.grid.cells !== nextProps.grid.cells) {
    return false;
  }

  return true;
});
