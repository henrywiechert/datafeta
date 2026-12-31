// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState, useCallback } from 'react';
import * as Plot from '@observablehq/plot';
import ObservablePlot from '../ObservablePlot';
import { keepXTickLabelsInside } from '../keepTickLabelsInside';
import { GridResultModel, getPlotGridCellAtCol, getXAxisLabelAtCol, hasFacetHeaders } from '../../../observable-plot-generator/gridModel';
import { GRID_DIVIDER_COLOR } from '../../../config/chartLayoutConfig';
import { dividerBorder, useFacetDividers } from './utils/facetDividers';
import AxisLabel from './AxisLabel';
import AxisLabelStylePopover from './AxisLabelStylePopover';
import { XAxisLabelStyle } from '../../../contexts/VisualizationContext/types';
import { categoryTicksFor, gridHasCategories } from './utils/categoryTicks';
import { xCategoryLabelRoomPx } from './utils/layoutUtils';
import { fittingTimeTicks } from './utils/timeAxisTicks';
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

// Approximate horizontal room per numeric tick label; keeps narrow/faceted
// columns from crowding ticks together.
const NUMERIC_X_TICK_SPACING_PX = 70;

interface XAxesProps {
  grid: GridResultModel;
  columns: number;
  plotTemplateColumns: string;
  totalContentWidthPx: number;
  dynamicXAxisPx: number;
  /** Pixel height of the field-name row under the tick scale. */
  xLabelRowPx: number;
  /** Lifted from VisualizationContext so this memoized component isn't invalidated by unrelated reducer changes. */
  xAxisLabelStyle: XAxisLabelStyle;
  onXAxisLabelStyleChange: (updates: Partial<XAxisLabelStyle>) => void;
  /**
   * When false, the tick-scale row is skipped and only the bottom label row is
   * rendered. Used by axis-less charts (e.g. pie) that still want the shared
   * measure-field label header without numeric/categorical tick axes.
   */
  renderScales?: boolean;
  /** Live pan/zoom viewport: ticks follow a gesture before the chart regenerates. */
  viewportController?: ViewportController;
  /** X has independent per-facet domains, so the zoom wheel over the gutter cannot zoom it. */
  xIndependent?: boolean;
  /** Edits the range and the start of a value axis; without it (dashboards) ranges are only shown. */
  valueAxisActions?: ValueAxisActions;
  /** Filters by categories selected on an axis; without it (dashboards) nothing can be selected. */
  categoryAxisActions?: CategoryAxisActions;
}

function buildXAxisOptions(
  label: string | undefined,
  domain: any,
  gutterPx: number,
  type?: string,
  padding?: number,
  ticks?: any,
  tickFormat?: any,
  tickSpacing?: number,
) {
  // If the cell options explicitly say 'band', respect that — it's a categorical
  // axis regardless of whether the values look like dates.
  const isCategorical = type === 'band';

  const first = Array.isArray(domain) ? domain[0] : undefined;
  const isDateString = typeof first === 'string' && /^\d{4}-\d{2}-\d{2}/.test(first);
  const isDateRange = !isCategorical && Array.isArray(domain) && domain.length === 2 &&
    ((first instanceof Date || domain[1] instanceof Date) || isDateString);

  // For categorical band scales with many items (like timeline timestamps),
  // limit the number of ticks to avoid overcrowding.
  const domainLength = Array.isArray(domain) ? domain.length : 0;
  const maxTicksForBand = isCategorical && domainLength > 10 ? Math.min(20, Math.ceil(domainLength / 2)) : undefined;

  return {
    frame: null,
    height: Math.max(16, gutterPx),
    marginLeft: 0,
    marginRight: 0,
    marginTop: 0,
    marginBottom: Math.max(12, gutterPx - 2),
    inset: 0,
    y: { axis: null },
    x: {
      label: '',
      domain: domain ?? [0, 1],
      type: isCategorical ? 'band' : (isDateRange ? 'utc' : undefined),
      labelArrow: null,
      nice: false,
      ...(padding !== undefined && isCategorical ? { padding } : {}),
      ...(ticks !== undefined ? { ticks } : {}),
      ...(tickSpacing !== undefined ? { tickSpacing } : {}),
      ...(tickFormat !== undefined ? { tickFormat } : {}),
      ...(maxTicksForBand ? { ticks: maxTicksForBand } : {}),
    },
    marks: [Plot.axisX()],
  } as any;
}

const XAxes: React.FC<XAxesProps> = ({
  grid,
  columns,
  plotTemplateColumns,
  totalContentWidthPx,
  dynamicXAxisPx,
  xLabelRowPx,
  xAxisLabelStyle,
  onXAxisLabelStyleChange,
  renderScales = true,
  viewportController,
  xIndependent,
  valueAxisActions,
  categoryAxisActions,
}) => {
  const dividers = useFacetDividers();
  useLiveViewportVersion(viewportController, AXIS_LIVE_UPDATE_INTERVAL_MS);
  const [rangePreview, setRangePreview] = useAxisRangePreview(grid.cells);
  const [xLabelPopoverAnchor, setXLabelPopoverAnchor] = useState<PopoverAnchor | null>(null);

  const handleXLabelClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    setXLabelPopoverAnchor(event.currentTarget);
  }, []);

  const handleXLabelPopoverClose = useCallback(() => {
    setXLabelPopoverAnchor(null);
  }, []);

  const facetPresent = hasFacetHeaders(grid);
  const colSizes = grid.layout?.columnSizes;
  const hasFlexible = !colSizes || colSizes.some((c) => typeof c !== 'number');
  const containerWidthStyle = hasFlexible ? '100%' : `${totalContentWidthPx}px`;

  const categoryOrientation = xAxisLabelStyle.categoryOrientation ?? 'vertical';
  const categoryLabelRoomPx = xCategoryLabelRoomPx(dynamicXAxisPx, xAxisLabelStyle.categoryFontSize, categoryOrientation);

  return (
    <>
      {/* Bottom X scales */}
      {renderScales && (
      <div style={{ gridColumn: 1, gridRow: facetPresent ? 3 : 2 }}>
        <div style={{ display: 'grid', gridTemplateColumns: plotTemplateColumns, minWidth: `${totalContentWidthPx}px`, width: containerWidthStyle }}>
          {Array.from({ length: columns }).map((_, c) => {
            const sample = getPlotGridCellAtCol(grid, c);
            const xLabel = (sample?.content.options as any)?.x?.label;
            const viewportColumn = getViewportAxes(sample?.content.options)?.x?.column;
            const xDomain = previewDomain(liveAxisDomain(sample?.content.options, 'x', viewportController), sample?.content.options, 'x', rangePreview);
            const xType = (sample?.content.options as any)?.x?.type;
            const xPadding = (sample?.content.options as any)?.x?.padding;
            const xTicks = (sample?.content.options as any)?.x?.ticks;
            const xTickFormat = (sample?.content.options as any)?.x?.tickFormat;
            // Default continuous numeric axes to a compact SI formatter so large
            // values render as "2M" rather than overlapping full numbers.
            const xIsNumeric = isContinuousNumericDomain(xDomain, xType);
            const categoryTicks = categoryTicksFor(sample?.content.options, 'x', categoryLabelRoomPx, xAxisLabelStyle.categoryFontSize);
            const effectiveXTickFormat = categoryTicks
              ? categoryTicks.tickFormat
              : xTickFormat ?? (xIsNumeric ? numericTickFormatFor(xDomain) : undefined);
            const xTickSpacing = xIsNumeric && xTicks === undefined ? NUMERIC_X_TICK_SPACING_PX : undefined;
            // Category tick rotation is controlled independently of the field-name
            // label (xAxisLabelStyle.orientation) via categoryOrientation, so users
            // can e.g. keep a horizontal axis label while turning crowded heatmap
            // categories vertical. Continuous numeric/date axes keep their numbers
            // horizontal; band axes and size-encoded heatmap axes (flagged via
            // __discreteAxes) are treated as categorical.
            const xRotate = categoryTicks
              ? (categoryOrientation === 'vertical' ? -90 : categoryOrientation === 'angled' ? -45 : 0)
              : 0;
            const axisOptions = buildXAxisOptions(xLabel, xDomain, dynamicXAxisPx, xType, xPadding, xTicks, effectiveXTickFormat, xTickSpacing);
            const axisMark = (ticks: unknown) => Plot.axisX({ tickRotate: xRotate as any, ...(ticks !== undefined ? { ticks } : {}), ...(xTickSpacing !== undefined ? { tickSpacing: xTickSpacing } : {}), ...(effectiveXTickFormat !== undefined ? { tickFormat: effectiveXTickFormat } : {}), ...categoryTicks?.mark } as any);
            return (
              <AxisZoomGutter
                key={`x-axis-${c}`}
                options={sample?.content.options}
                axis="x"
                controller={viewportController}
                independent={xIndependent}
                style={{
                  gridColumn: c + 1,
                  position: 'relative',
                  borderRight: c < columns - 1 ? dividerBorder(dividers.afterColumn, c) : undefined,
                  borderTop: `1px solid ${GRID_DIVIDER_COLOR}`,
                }}
              >
                <ObservablePlot onPlotReady={categoryTicks ? undefined : keepXTickLabelsInside} options={{
                  ...axisOptions,
                  marks: [axisMark(xTicks)],
                  // Dates need more room than Plot's ticks leave them; the cells draw their grid on the same ticks (see PlotArea).
                  __forFrame: (width) => {
                    const ticks = fittingTimeTicks(axisOptions.x, width);
                    return ticks ? { marks: [axisMark(ticks)] } : {};
                  },
                }} />
                <AxisRangeControl
                  options={sample?.content.options}
                  axis="x"
                  actions={valueAxisActions}
                  onPreview={setRangePreview}
                  zoomed={viewportColumn !== undefined && viewportController?.get(viewportColumn) !== undefined}
                />
                <CategoryAxisControl
                  options={sample?.content.options}
                  axis="x"
                  actions={categoryAxisActions}
                  onEditLabels={setXLabelPopoverAnchor}
                />
                <AxisViewportBar options={sample?.content.options} axis="x" controller={viewportController} />
              </AxisZoomGutter>
            );
          })}
        </div>
      </div>
      )}

      {/* Bottom X field-name labels: last explicit track (row 4 faceted / 3 otherwise). */}
      <div style={{ gridColumn: 1, gridRow: facetPresent ? 4 : 3 }}>
        <div style={{ display: 'grid', gridTemplateColumns: plotTemplateColumns, minWidth: `${totalContentWidthPx}px`, width: containerWidthStyle }}>
          {Array.from({ length: columns }).map((_, c) => {
            const xLabel = getXAxisLabelAtCol(grid, c);
            return (
              <div
                key={`x-label-${c}`}
                style={{
                  gridColumn: c + 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '2px',
                  textAlign: 'center',
                  minHeight: `${xLabelRowPx}px`,
                }}
              >
                <AxisLabel
                  label={xLabel || ''}
                  axis="x"
                  style={xAxisLabelStyle}
                  onClick={handleXLabelClick}
                />
              </div>
            );
          })}
        </div>
      </div>

      <AxisLabelStylePopover
        anchorEl={xLabelPopoverAnchor}
        onClose={handleXLabelPopoverClose}
        axis="x"
        hasCategories={gridHasCategories(grid, 'x')}
        style={xAxisLabelStyle}
        onChange={onXAxisLabelStyleChange}
      />
    </>
  );
};

// Memoize to prevent re-renders when props haven't changed
export default React.memo(XAxes, (prevProps, nextProps) => {
  return (
    prevProps.columns === nextProps.columns &&
    prevProps.plotTemplateColumns === nextProps.plotTemplateColumns &&
    prevProps.totalContentWidthPx === nextProps.totalContentWidthPx &&
    prevProps.dynamicXAxisPx === nextProps.dynamicXAxisPx &&
    prevProps.xLabelRowPx === nextProps.xLabelRowPx &&
    prevProps.renderScales === nextProps.renderScales &&
    prevProps.viewportController === nextProps.viewportController &&
    prevProps.xIndependent === nextProps.xIndependent &&
    prevProps.valueAxisActions === nextProps.valueAxisActions &&
    prevProps.categoryAxisActions === nextProps.categoryAxisActions &&
    prevProps.grid.cells === nextProps.grid.cells &&
    prevProps.grid.headers === nextProps.grid.headers &&
    prevProps.grid.layout === nextProps.grid.layout &&
    prevProps.xAxisLabelStyle === nextProps.xAxisLabelStyle &&
    prevProps.onXAxisLabelStyleChange === nextProps.onXAxisLabelStyleChange
  );
});
