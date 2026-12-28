// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { generatePairChartOptions } from '../chartTypes/cellCharts';
import { Field, UserChartType } from '../../types';
import { lineColorSplitsSeries, stacksLineSeries } from '../../utils/lineColorEncoding';
import { createCellChartTypeResolver, ResolvedCell, sheetLineVariant } from './cellChartType';
import { applyMarkOverride, MarkSettings } from './markSettings';
import { layersToDraw, measureLayersDomain, needsBandAxis, StyledMeasureLayer } from './measureLayers';
import { dotLabelMark } from './dotLabels';
import { mergeLayers } from './mergeLayers';
import { deriveCategories } from '../chartTypes/barCore';
import type { PairChartRequest } from '../chartTypes/cellChartTypes';
import { getFieldColumnName } from '../helpers/fields';
import { DATE_DOT_RADIUS, isDateMeasure } from '../helpers/dateMeasure';
import { CartesianPlotsConfig } from '../types';
import { deriveColorScaleInfo, applyMeasureNameColorOverrides, resolveContextColorChannel } from '../utils/colorSchemeUtils';
import { applyOverlays } from '../overlays';
import { STACK_OUTER_COLUMN } from '../chartTypes/lineChart/stackedArea';
import { cellChartTypeToUserType, OVERLAY_META } from '../overlays/types';
import { rebaseLineCell } from '../chartTypes/lineChart/seriesRebase';
import { applyEventLayer } from '../layers/eventLayerMarks';
import { createAxisRangeLookup, createValueAxisStartLookup } from '../utils/fieldOverrides';
import { categoryOrderOf, sortCategoriesByMeasure } from '../utils/categoryOrder';
import { MANUAL_NO_SHAPE, resolveManualShapeOption } from '../utils/shapeUtils';
import { toViewportNumber } from '../viewport/chartViewport';
import { isMeasureValuesField } from '../../utils/syntheticFields';

export type CartesianPlot = {
  id: string;
  title: string;
  options: Plot.PlotOptions;
  position: { row: number; col: number };
  xField?: Field;
  yField?: Field;
};

/**
 * Build plot specs for all X×Y candidate pairs using a structured config object.
 */
export function generateCartesianPlots(config: CartesianPlotsConfig): CartesianPlot[] {
  const {
    data,
    xCandidates,
    yCandidates,
    sharedDomains,
    encoding,
    labels: labelCfg,
    tooltipFields,
    facetFields,
    overrides,
    fieldOverrides,
    fieldOverrideTargets,
    allFields,
    globalChartType,
    lineVariant = 'line',
    stackPercent = false,
    areaFillOpacity,
    lineColorMode = 'alongPath',
    lineSeriesLabels = 'off',
    distributionVariant = 'tick-strip',
    measureValuesSourceFields,
    repeatedMeasureValues,
    bandThicknessScale,
    chartViewport,
    rebaseSeries = false,
    valueAxisStart,
    categoryOrders,
    overlays: overlayConfigs,
    eventLayer,
  } = config;

  // Extract encoding options
  // Normalize the ColorChannel back to the optional/undefined shape these
  // scalar paths historically used: `null` field and empty scheme/manual map
  // to `undefined` (byte-identical downstream — every consumer coalesces with
  // `||`/`??`), while bias/reversed concrete defaults (0/false) already match
  // the prior positional defaults.
  const colorField = encoding?.color?.field ?? undefined;
  const colorScheme = encoding?.color?.scheme || undefined;
  const colorBias = encoding?.color?.bias;
  const colorReversed = encoding?.color?.reversed;
  const manualColor = encoding?.color?.manual || undefined;
  const sizeField = encoding?.size?.field;
  const sizeRange = encoding?.size?.range;
  const manualSize = encoding?.size?.manual;
  const sizeScaleData = encoding?.size?.scaleData;
  const shapeField = encoding?.shape?.field;
  const manualShape = encoding?.shape?.manual;
  const lineStyle = encoding?.lineStyle;
  const thicknessScale = bandThicknessScale;

  // Combine measure and numeric domains
  const sharedMeasureDomains = sharedDomains.measure;

  const plots: CartesianPlot[] = [];

  // Use provided numeric domains if available (from faceting), otherwise use those from sharedDomains
  const sharedNumeric = sharedDomains.numeric;

  // Compute a shared color domain across the entire grid when a color field is present
  // Use provided color scale if available (from faceting), otherwise compute from local data
  let sharedColorScale = sharedDomains.colorScale !== undefined
    ? sharedDomains.colorScale
    : (colorField ? deriveColorScaleInfo(data, resolveContextColorChannel({ colorField, colorScheme, colorBias, colorReversed, colorCategories: encoding?.color?.categories })) : null);
  
  // Apply per-measure color overrides if color field is MeasureNames
  sharedColorScale = applyMeasureNameColorOverrides(
    sharedColorScale,
    colorField,
    measureValuesSourceFields,
    fieldOverrides
  );

  // Build lookup map for fields
  const fieldById: Record<string, Field> = {};
  (allFields || []).forEach((f) => {
    if (!fieldById[f.id]) {
      fieldById[f.id] = f;
    }
  });

  const resolveCell = createCellChartTypeResolver({
    overrides,
    fieldOverrides,
    fieldOverrideTargets,
    globalChartType,
    lineVariant,
    distributionVariant,
    measureValuesSourceFields,
    repeatedMeasureValues,
    colorField,
    splitFields: [lineStyle?.field, ...(facetFields ?? [])],
  });

  const valueAxisStartOf = createValueAxisStartLookup({ valueAxisStart, fieldOverrides });
  const axisRangeOf = createAxisRangeLookup({ fieldOverrides });

  const sheetSettings: MarkSettings = {
    colorField, colorScheme, colorBias, colorReversed, manualColor,
    sizeField, sizeRange, manualSize,
    lineVariant: sheetLineVariant(globalChartType, lineVariant),
    areaFillOpacity,
    lineStyle,
    labels: labelCfg,
  };

  /** The chart of a pair of fields, or of one layer of it. */
  const buildChart = (
    settings: MarkSettings,
    request: Pick<PairChartRequest, 'data' | 'xField' | 'yField'> & Partial<PairChartRequest>,
  ): Plot.PlotOptions => {
    const options = generatePairChartOptions({
      sharedMeasureDomains: { ...sharedMeasureDomains, ...sharedNumeric },
      sharedBarDomains: sharedMeasureDomains,
      color: {
        field: settings.colorField ?? null,
        scheme: settings.colorScheme ?? '',
        bias: settings.colorBias ?? 0,
        reversed: settings.colorReversed ?? false,
        manual: settings.manualColor ?? '',
        categories: encoding?.color?.categories,
      },
      sizeField: settings.sizeField || undefined,
      sizeRange: settings.sizeRange,
      manualSize: settings.manualSize,
      sizeScaleData,
      bandThicknessScale: thicknessScale,
      labelCfg: settings.labels,
      tooltipFields,
      facetFields,
      sharedCategoricalDomains: sharedDomains.categorical,
      chartViewport,
      shapeField,
      manualShape,
      lineStyle: settings.lineStyle,
      distributionVariant,
      lineVariant: settings.lineVariant,
      stackPercent,
      areaFillOpacity: settings.areaFillOpacity,
      lineColorMode,
      lineSeriesLabels,
      valueAxisStartOf,
      axisRangeOf,
      colorScaleInfo: sharedColorScale,
      xTickFormat: config.xTickFormat,
      yTickFormat: config.yTickFormat,
      ...request,
    });

    const customTooltip = (options as any).__customTooltip;
    if (sharedColorScale && customTooltip?.getPinnedComparison && customTooltip.comparisonColorContext) {
      customTooltip.comparisonColorContext.scale = sharedColorScale;
      customTooltip.comparisonColorContext.field = colorField;
    }
    return options;
  };

  /** Measure Values drawn as dots, labelled in the dots where the labels fit. */
  const buildDots = (
    settings: MarkSettings,
    request: { data: any[]; xField: Field; yField: Field } & Partial<PairChartRequest>,
  ): Plot.PlotOptions => {
    const options = buildChart({ ...settings, labels: undefined }, request);
    const valueAxis = isMeasureValuesField(request.yField) ? 'y' : 'x';
    const [valueField, otherField] = valueAxis === 'y' ? [request.yField, request.xField] : [request.xField, request.yField];
    const labels = dotLabelMark({
      rows: request.data,
      labels: settings.labels,
      valueColumn: getFieldColumnName(valueField),
      valueAxis,
      other: getFieldColumnName(otherField),
      radius: settings.sizeField ? undefined : settings.manualSize,
      hollow: !!shapeField || resolveManualShapeOption(manualShape) !== MANUAL_NO_SHAPE,
      colorScale: sharedColorScale,
      colorField: settings.colorField,
      manualColor: settings.manualColor,
    });
    return labels ? { ...options, marks: [...(options.marks ?? []), labels] } : options;
  };

  /** Measure Values drawn in several ways: a chart per layer, on common axes. */
  const buildLayeredChart = (xField: Field, yField: Field, layers: StyledMeasureLayer[]): Plot.PlotOptions => {
    const members = measureValuesSourceFields!;
    const valueAxis = isMeasureValuesField(yField) ? 'y' : 'x';
    const [valueField, otherField] = valueAxis === 'y' ? [yField, xField] : [xField, yField];
    const otherColumn = getFieldColumnName(otherField);
    const bandAxis = needsBandAxis(layers);

    const drawn = layersToDraw(layers, data, members);

    // Sorted by the values of all layers, so every layer has the same order.
    const categories = bandAxis
      ? sortCategoriesByMeasure(deriveCategories(data, otherColumn, categoryOrderOf(categoryOrders, otherField)), data, otherColumn, [valueField])
      : undefined;
    const layerValueField = { ...valueField, barSortOrder: undefined };

    const charts = drawn.map(({ layer, rows }) => {
      const settings = applyMarkOverride({ ...sheetSettings, lineVariant: layer.lineVariant }, layer.override, fieldById);
      return (layer.markStyle === 'dot' ? buildDots : buildChart)(settings, {
        data: rows,
        xField: valueAxis === 'x' ? layerValueField : xField,
        yField: valueAxis === 'y' ? layerValueField : yField,
        sharesPane: true,
        stackPercent: false,
        ...(bandAxis
          ? { bandMark: layer.markStyle, sharedCategoricalDomains: { ...sharedDomains.categorical, [otherColumn]: categories! } }
          : { overrides: { global: layer.chartType === 'line' ? 'line' : 'scatter' } }),
      });
    });

    // Like a line chart, fit the value axis to what is visible while zoomed.
    const domainOf = (rows: any[]) => measureLayersDomain({
      rows, layers, members, valueField,
      categoryFields: [otherField],
      bandAxis,
      valueAxisStart: valueAxisStartOf(valueField),
    });
    const window = bandAxis ? undefined : chartViewport?.[otherColumn];
    const visibleRows = window && data.filter((row) => {
      const position = toViewportNumber(row[otherColumn]);
      return position !== null && position >= window.min && position <= window.max;
    });
    const valueColumn = getFieldColumnName(valueField);
    const sharedDomain = sharedMeasureDomains[valueColumn] ?? domainOf(data) ?? [0, 1];
    let options = mergeLayers({
      layers: charts,
      valueAxis,
      valueColumn,
      valueDomain: (visibleRows && domainOf(visibleRows)) ?? sharedDomain,
      valueExtent: sharedDomain,
    });

    // An overlay summarises the layers it works with, but each measure once. One that hides the marks goes first, or it hides other overlays.
    const chartTypeOf = (layer: StyledMeasureLayer): UserChartType => (bandAxis ? 'bar' : layer.chartType);
    const overlays = (overlayConfigs ?? []).filter((overlay) => overlay.enabled);
    for (const overlay of [...overlays].sort((a, b) => Number(!!b.hideSourceData) - Number(!!a.hideSourceData))) {
      const applicableTo = OVERLAY_META.find((meta) => meta.type === overlay.type)?.applicableTo;
      const summarised = drawn.filter(({ layer }) => layer.markStyle !== 'area' && applicableTo?.has(chartTypeOf(layer)));
      if (summarised.length === 0) continue;
      const seen = new Set<string>();
      const rows = summarised.flatMap((entry) => {
        const isNew = entry.layer.members.some(({ id }) => !seen.has(id));
        entry.layer.members.forEach(({ id }) => seen.add(id));
        return isNew ? entry.rows : [];
      });
      options = applyOverlays(options, [overlay], {
        data: rows,
        xColumn: getFieldColumnName(xField),
        yColumn: getFieldColumnName(yField),
        chartType: chartTypeOf(summarised[0].layer),
        orientation: valueAxis,
        colorColumn: colorField && lineColorSplitsSeries(colorField, lineColorMode) ? getFieldColumnName(colorField) : undefined,
      });
    }
    return options;
  };

  const buildSingleChart = (
    xField: Field,
    yField: Field,
    { cellOverride, chartTypeOverrides, cellChartType }: ResolvedCell,
  ): Plot.PlotOptions => {
    const overridden = applyMarkOverride(sheetSettings, cellOverride, fieldById);
    const dotsForDates = (isDateMeasure(xField) || isDateMeasure(yField))
      && (cellOverride?.chartType ?? globalChartType ?? 'scatter') !== 'scatter';
    const settings = dotsForDates ? { ...overridden, manualSize: DATE_DOT_RADIUS } : overridden;
    const cellColorField = settings.colorField;
    const stacksSeries = cellChartType === 'line' && stacksLineSeries({
      lineVariant: settings.lineVariant,
      colorField: cellColorField,
      lineColorMode,
      lineStyleField: lineStyle?.field,
    });

    // Series rebase (index to first visible = 100): swap in rebased rows
    // and an "(index)" measure label for line cells. Stacked series are left
    // alone: a sum of indexes says nothing. Nor does an index of percent
    // changes, which can start at zero or below.
    const showsPercent = xField.valueFormat === 'percent' || yField.valueFormat === 'percent';
    const rebased = rebaseSeries && !stacksSeries && !showsPercent
      ? rebaseLineCell({
          data,
          xField,
          yField,
          cellChartType,
          colorField: cellColorField,
          lineColorMode,
          lineStyleField: lineStyle?.field,
          chartViewport,
        })
      : null;
    const cellData = rebased?.data ?? data;

    const drawsValueDots = cellChartType === 'scatter'
      && ((isMeasureValuesField(yField) && xField.type === 'dimension') || (isMeasureValuesField(xField) && yField.type === 'dimension'));
    const options = (drawsValueDots ? buildDots : buildChart)(settings, {
      data: cellData,
      xField: rebased?.xField ?? xField,
      yField: rebased?.yField ?? yField,
      overrides: chartTypeOverrides,
      // A range set for the values says nothing about their index.
      ...(rebased && { axisRangeOf: undefined }),
    });
    if (!overlayConfigs?.length) return options;

    // Apply statistical overlays (regression, moving average, Bollinger bands)
    // Determine orientation: dependent (value) axis — Y for most charts, X for barX/tickX/ganttX
    const depAxis: 'x' | 'y' = (cellChartType === 'barX' || cellChartType === 'tickX' || cellChartType === 'boxX' || cellChartType === 'ganttX') ? 'x' : 'y';
    const xColumn = getFieldColumnName(xField);
    const yColumn = getFieldColumnName(yField);
    return applyOverlays(options, overlayConfigs, {
      data: cellData,
      xColumn,
      yColumn,
      stackedColumns: stacksSeries
        ? {
            xColumn: xField.type === 'measure' ? STACK_OUTER_COLUMN : xColumn,
            yColumn: xField.type === 'measure' ? yColumn : STACK_OUTER_COLUMN,
          }
        : undefined,
      chartType: cellChartTypeToUserType(cellChartType),
      orientation: depAxis,
      colorColumn: cellColorField && lineColorSplitsSeries(cellColorField, lineColorMode)
        ? getFieldColumnName(cellColorField)
        : undefined,
    });
  };

  for (let r = 0; r < yCandidates.length; r++) {
    for (let c = 0; c < xCandidates.length; c++) {
      const xField = xCandidates[c];
      const yField = yCandidates[r];
      const cell = resolveCell(xField, yField);
      let options = cell.layers
        ? buildLayeredChart(xField, yField, cell.layers)
        : buildSingleChart(xField, yField, cell);

      if (eventLayer) {
        options = applyEventLayer(options, eventLayer, { xField, yField, data });
      }

      // Apply shared color domain to keep color mapping consistent across the grid
      if (sharedColorScale) {
        const colorLabel = colorField?.columnName;
        const sharedConfig = sharedColorScale.kind === 'continuous' || sharedColorScale.kind === 'seriesGradient'
          ? {
              type: 'linear',
              domain: sharedColorScale.domain as [number, number],
              range: sharedColorScale.range,
              clamp: true,
              label: colorLabel,
            }
          : {
              type: 'ordinal' as any,
              domain: sharedColorScale.domain as any[],
              range: sharedColorScale.range,
              label: colorLabel,
            };

        options = {
          ...options,
          color: {
            ...(options as any).color,
            ...sharedConfig,
          } as any,
        };
      }
      const title = buildCellTitle(xField, yField);
      plots.push({ id: `cell-${r}-${c}`, title, options, position: { row: r, col: c }, xField, yField });
    }
  }

  return plots;
}

function buildCellTitle(xField: Field, yField: Field): string {
  const xLabel = xField.type === 'measure' ? `${xField.aggregation || 'sum'}(${xField.columnName})` : xField.columnName;
  const yLabel = yField.type === 'measure' ? `${yField.aggregation || 'sum'}(${yField.columnName})` : yField.columnName;
  return `${yLabel} vs ${xLabel}`;
}

// buildLabelConfig moved to utils/configBuilder.ts
