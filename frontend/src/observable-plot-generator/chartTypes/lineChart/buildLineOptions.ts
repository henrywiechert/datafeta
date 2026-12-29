// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { DEFAULT_AREA_FILL_OPACITY } from '../../../config/chartLayoutConfig';
import { fillsToZero, type LineSeriesLabelMode } from '../../../types/field';
import { getResultColumnName } from '../../../utils/fieldUtils';
import { resolveContextColorChannel } from '../../utils/colorSchemeUtils';
import { createLegacyLabelMark, prepareLabelData, LabelRenderConfig } from '../../utils/labelUtils';
import { prepareLineData, toXNumber } from './dataPrep';
import { attachLineDomainMetadata, attachLineDomainReceiver, buildLineAxes, padIndependentDomain, recomputeDependentDomain } from './domains';
import { buildLineLayer, lineSeriesParts } from './lineLayer';
import { seriesEndLabelTexts } from './marks';
import { describeShares } from '../../utils/shareAxis';
import { LINE_ORIENTATION } from './orientation';
import { compareSeriesRows, prepareStackedLineData, STACK_MIDDLE_COLUMN, STACK_OUTER_COLUMN } from './stackedArea';
import { declareValueAxis, shareAxis } from '../../domains/axisRange';
import { declareViewportAxis, domainExtent } from '../../viewport/chartViewport';
import { getWindowCalcSpec } from '../../../utils/windowCalcUtils';
import type { ViewportRange } from '../../viewport/chartViewport';
import type { LineBuildParams, XKind } from './types';

/** Rows whose independent value falls inside the viewport (for fitting the dependent axis). */
function rowsInViewport(rows: any[], column: string, axisKind: XKind, viewport: ViewportRange): any[] {
  return rows.filter((row) => {
    const x = toXNumber(row?.[column], axisKind);
    return x != null && x >= viewport.min && x <= viewport.max;
  });
}

/**
 * Natural extent of the independent axis over all rows (including the series
 * end-label gutter and the caller's shared domain): the viewport's zoom-out limit.
 */
function independentExtent(
  rows: any[],
  column: string,
  axisKind: XKind,
  labelTexts: string[],
  fontSize: number | undefined,
  sharedDomain: unknown
): [number, number] | null {
  const padded = domainExtent(padIndependentDomain(rows, column, axisKind, labelTexts, fontSize));
  const shared = domainExtent(sharedDomain);
  if (!padded) return shared;
  if (!shared) return padded;
  return [Math.min(padded[0], shared[0]), Math.max(padded[1], shared[1])];
}

/** Value axis of 100% areas: from the lowest to the highest edge, without headroom. */
function stackedShareDomain(rows: any[], positionColumn: string): [number, number] {
  let [min, max] = [0, 0];
  for (const row of rows) {
    min = Math.min(min, row[positionColumn]);
    max = Math.max(max, row[positionColumn]);
  }
  const round = (value: number) => Math.round(value * 1e9) / 1e9;
  return min === 0 && max === 0 ? [0, 1] : [round(min), round(max)];
}

/**
 * Unified line chart builder supporting both horizontal (x=independent) and vertical (y=independent) orientations.
 */
export function buildLineOptions(params: LineBuildParams): Plot.PlotOptions {
  const {
    data,
    xColumn,
    yColumn,
    orientation,
    labels,
    domain,
    sizeField,
    sizeRange,
    manualSize,
    sizeScaleData,
    labelCfg,
    tooltipFields,
    facetFields,
    xField,
    yField,
    variant = 'line',
    percent = false,
    areaFillOpacity = DEFAULT_AREA_FILL_OPACITY,
    lineColorMode = 'alongPath',
    seriesLabels = 'off',
    includeZero = false,
    valueAxis,
    colorScaleInfo,
    lineStyle,
    chartViewport,
  } = params;
  const color = resolveContextColorChannel(params as any);
  const colorField = color.field ?? undefined;

  const O = LINE_ORIENTATION[orientation];
  const independentColumn = orientation === 'horizontal' ? xColumn : yColumn;
  const dependentColumn = orientation === 'horizontal' ? yColumn : xColumn;
  const colorColumnName = colorField ? getResultColumnName(colorField) : undefined;
  // The brush can't filter on a table calculation, so its value axis takes a viewport.
  const calcValueAxis = !!getWindowCalcSpec((orientation === 'horizontal' ? yField : xField)?.windowCalc);
  const seriesParts = lineSeriesParts(colorField, lineColorMode, lineStyle?.field);
  const seriesColumns = seriesParts.map((part) => part.column);
  const viewportRange = chartViewport?.[independentColumn];
  const stacked = variant === 'stackedArea';
  const prepare = (viewport: ViewportRange | undefined) => (stacked
    ? prepareStackedLineData({
        data,
        independentColumn,
        dependentColumn,
        seriesColumns,
        compareSeries: compareSeriesRows(seriesParts, colorColumnName, colorScaleInfo),
        percent,
        viewport,
      })
    : prepareLineData({ data, independentColumn, dependentColumn, seriesColumns, orientation, viewport }));
  const { clean, budgetedSorted, dotData, axisKind, seriesGroups } = prepare(viewportRange);
  /** Where the marks sit on the value axis. */
  const positionColumn = stacked ? STACK_OUTER_COLUMN : dependentColumn;
  const declareMeasureAxis = (options: Plot.PlotOptions) => {
    if (!valueAxis) return;
    declareValueAxis(options, O.dependentAxis, percent && stacked
      ? shareAxis(valueAxis.fieldId)
      : { ...valueAxis, keepsZero: fillsToZero(variant), ...(stacked && { shares: false }) });
  };

  if (clean.length === 0) {
    // An empty facet cell still owns an axis gutter when it leads its grid row
    // or column, so it keeps the caller's domain and adopts the harmonized one.
    const emptyOptions: Plot.PlotOptions = {
      x: { label: labels?.x || xColumn, domainKey: xColumn, grid: true, domain: domain?.x } as any,
      y: { label: labels?.y || yColumn, domainKey: yColumn, grid: true, domain: domain?.y } as any,
      marks: [],
    };
    attachLineDomainReceiver({ plotOptions: emptyOptions, axis: O.dependentAxis, column: dependentColumn });
    attachLineDomainReceiver({ plotOptions: emptyOptions, axis: O.independentAxis, column: independentColumn });
    declareViewportAxis(emptyOptions, O.independentAxis, { column: independentColumn });
    if (calcValueAxis) declareViewportAxis(emptyOptions, O.dependentAxis, { column: dependentColumn });
    declareMeasureAxis(emptyOptions);
    return emptyOptions;
  }

  // Always compute the dependent-axis domain from the actually-plotted data.
  // The caller-supplied domain (from computeSharedMeasureDomains) may use
  // bar-chart stacking logic that inflates the range far beyond any individual
  // value - wrong for line charts. For faceted grids the coordinator will
  // harmonize per-cell domains into a shared scale afterwards.
  // With a viewport, fit the dependent axis to what is visible.
  const plotData = budgetedSorted.length > 0 ? budgetedSorted : clean;
  const visibleData = viewportRange ? rowsInViewport(plotData, independentColumn, axisKind, viewportRange) : plotData;
  const dependentDomain = percent && stacked ? stackedShareDomain : recomputeDependentDomain;
  const recomputedDependent = dependentDomain(
    visibleData.length > 0 ? visibleData : plotData,
    positionColumn,
    fillsToZero(variant) || includeZero
  );
  let effectiveDomain = domain;
  if (recomputedDependent) {
    effectiveDomain = {
      ...domain,
      [O.dependentAxis]: recomputedDependent,
    };
  }

  // Grid cells clip overflow, so 'end' labels need room carved out of the scale;
  // where the axis has no numeric domain to pad, fall back to labelling inside.
  // The gutter is sized from the same labels the mark will emit, so both must
  // be derived from the same inputs.
  const labelTexts = seriesLabels === 'off' ? [] : seriesEndLabelTexts({
    seriesGroups,
    colorColumnName,
    seriesColumns,
  });
  // While zoomed the viewport replaces the independent domain, leaving no
  // gutter to pad, so 'end' labels fall back to being drawn inside.
  const paddedIndependent = seriesLabels === 'end' && seriesGroups && !viewportRange
    ? padIndependentDomain(plotData, independentColumn, axisKind, labelTexts, labelCfg?.fontSize)
    : undefined;
  if (paddedIndependent) {
    effectiveDomain = {
      ...effectiveDomain,
      [O.independentAxis]: paddedIndependent,
    };
  }
  const effectiveSeriesLabels: LineSeriesLabelMode =
    seriesLabels === 'end' && !paddedIndependent ? 'endInside' : seriesLabels;

  const xLabel = labels?.x || xColumn;
  const yLabel = labels?.y || yColumn;
  // axisKind describes the independent axis, which is y for vertical lines.
  const independentIsTime = axisKind === 'time';
  const xIsTime = (O.independentAxis === 'x' && independentIsTime) || (effectiveDomain?.x?.[0] instanceof Date);
  const yIsTime = (O.independentAxis === 'y' && independentIsTime) || (effectiveDomain?.y?.[0] instanceof Date);

  const axes = buildLineAxes({
    xColumn,
    yColumn,
    labels,
    effectiveDomain,
    xIsTime,
    yIsTime,
  });

  const plotOptions: Plot.PlotOptions = {
    ...axes,
    ...buildLineLayer({
      rows: budgetedSorted,
      dotRows: dotData,
      seriesGroups,
      seriesParts,
      xColumn,
      yColumn,
      xLabel,
      yLabel,
      orientation,
      color,
      colorScaleInfo,
      lineColorMode,
      lineStyle,
      sizeField,
      sizeRange,
      manualSize,
      sizeScaleData,
      variant,
      areaFillOpacity,
      seriesLabels: effectiveSeriesLabels,
      seriesLabelFontSize: labelCfg?.fontSize,
      tooltipFields,
      facetFields,
      xField,
      yField,
    }),
  };

  if (labelCfg) {
    // Stacked rows include zeros for gaps, which have no label; the groups don't.
    const labelRows = stacked && seriesGroups ? Array.from(seriesGroups.values()).flat() : budgetedSorted;
    // In the middle of its segment: above the edge a label would read as the next series' value.
    const labelColumn = stacked && seriesGroups ? STACK_MIDDLE_COLUMN : positionColumn;
    const labelConfig: LabelRenderConfig = {
      data: labelRows,
      xColumn,
      yColumn,
      labelFields: labelCfg.labelFields,
      labelsEnabled: labelCfg.labelsEnabled,
      samplingStrategy: labelCfg.samplingStrategy,
      samplingThreshold: labelCfg.samplingThreshold,
      sampleEvery: labelCfg.sampleEvery,
      fontSize: labelCfg.fontSize,
      percentColumns: labelCfg.percentColumns,
      chartType: O.chartType
    };
    const prepared = prepareLabelData(labelConfig);
    const labelMark = createLegacyLabelMark(
      prepared,
      labelConfig,
      orientation === 'horizontal' ? xColumn : labelColumn,
      orientation === 'horizontal' ? labelColumn : yColumn,
    );
    if (labelMark) {
      (plotOptions.marks = plotOptions.marks || []).push(labelMark as any);
    }
  }

  if (percent && stacked) {
    const [label, field] = orientation === 'horizontal' ? [yLabel, yField] : [xLabel, xField];
    describeShares(plotOptions, O.dependentAxis, label, field);
  }

  // Metadata for facet-grid harmonization: the coordinator merges per-cell
  // domains so all facets share the same scale (see harmonizeLineChartDomains).
  attachLineDomainMetadata({
    plotOptions,
    axis: O.dependentAxis,
    column: dependentColumn,
    domain: recomputedDependent,
  });

  // The label gutter must be identical in every facet cell, otherwise cells
  // sharing an external axis gutter would disagree about the scale.
  attachLineDomainMetadata({
    plotOptions,
    axis: O.independentAxis,
    column: independentColumn,
    domain: paddedIndependent,
  });

  const extent = (axisKind === 'time' || axisKind === 'number')
    ? independentExtent(
        clean,
        independentColumn,
        axisKind,
        seriesLabels === 'end' && seriesGroups ? labelTexts : [],
        labelCfg?.fontSize,
        domain?.[O.independentAxis]
      )
    : null;
  if (extent) {
    declareViewportAxis(plotOptions, O.independentAxis, {
      column: independentColumn,
      extent,
      temporal: axisKind === 'time',
    });
  }
  // The extent covers all rows, not only the visible ones, so zooming the
  // independent axis doesn't narrow how far the value view can go.
  const calcExtent = calcValueAxis
    ? dependentDomain(stacked ? prepare(undefined).budgetedSorted : clean, positionColumn, fillsToZero(variant) || includeZero)
    : undefined;
  if (calcExtent) {
    declareViewportAxis(plotOptions, O.dependentAxis, { column: dependentColumn, extent: calcExtent });
  }
  declareMeasureAxis(plotOptions);

  return plotOptions;
}
