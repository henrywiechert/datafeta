// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { Field } from '../../types';
import { DEFAULT_CHART_COLOR } from '../../config/chartLayoutConfig';
import { getResultColumnName, getFieldDisplayName } from '../../utils/fieldUtils';
import { getFieldColumnName } from '../helpers/fields';
import { buildLineOptions } from './lineChart';
import { scatterChart } from './scatterChart';
import { tickStrip } from './tickStrip';
import { boxPlot } from './boxPlot';
import { ganttChart } from './ganttChart';
import { buildCdfOptions } from './cdfChart';
import { buildDensityOptions } from './densityChart';
import { buildHeatmapOptions } from './heatmapChart';
import { CellChartType, resolveBarLayoutMarkStyle, resolveChartTypeForPair } from '../helpers/chartTypeResolver';
import { isDateMeasure } from '../helpers/dateMeasure';
import { buildBarOptions, deriveCategories, resolveMeasureAlias, computeBandPaddingFromSizeField, Orientation } from './barCore';
import { deriveColorScaleInfo } from '../utils/colorSchemeUtils';
import { declareValueAxis, ValueAxisInfo } from '../domains/axisRange';
import { declareBandAxes } from '../domains/categoryAxis';
import { sortCategoriesByMeasure } from '../utils/categoryOrder';

// Types and helpers extracted to separate files
import { ChartContext, ChartHandler, PairChartRequest } from './cellChartTypes';
import { aggregateValues, resolveXYColumns, messageOptions, scatterForDimOnly, resolveColumnInData } from './cellChartHelpers';

// Re-export types for external consumers
export type { Domains, ChartContext, ChartHandler, PairChartRequest } from './cellChartTypes';

// ---------- Value Axes ------------------------------------------------------

function valueAxisOf(measure: Field, ctx: ChartContext): ValueAxisInfo | undefined {
  // A range and a start at zero are for numbers.
  if (isDateMeasure(measure)) return undefined;
  const start = ctx.valueAxisStartOf?.(measure);
  if (ctx.axisRangeOf) return { fieldId: measure.id, range: ctx.axisRangeOf(measure), start };
  return start && { fieldId: measure.id, start, noRange: true };
}

/** Declare the axes of a scatter chart that show a measure. */
function withValueAxes(options: Plot.PlotOptions, xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  for (const [axis, field] of [['x', xf], ['y', yf]] as const) {
    const info = field.type === 'measure' ? valueAxisOf(field, ctx) : undefined;
    if (info) declareValueAxis(options, axis, info);
  }
  return options;
}

// ---------- Unified Bar Creation --------------------------------------------

/**
 * Create a bar chart with the specified orientation.
 * Consolidates the logic from createBarX and createBarY.
 */
function createBar(
  data: any[],
  measure: Field,
  categoryDimension: Field | null,
  orientation: Orientation,
  ctx: ChartContext
): Plot.PlotOptions {
  const measureName = resolveMeasureAlias(measure);
  
  // Extract value domain from shared domains if available
  const valueDomain = (ctx.sharedBarDomains?.[measureName] ?? ctx.sharedMeasureDomains?.[measureName]) as [number, number] | undefined;
  
  // Get category column and domain
  const categoryColumn = categoryDimension ? getFieldColumnName(categoryDimension) : undefined;
  let categoriesDomain: string[] | undefined;
  
  if (categoryColumn) {
    const sharedCatDomain = ctx.sharedCategoricalDomains?.[categoryColumn];
    categoriesDomain = sortCategoriesByMeasure(
      Array.isArray(sharedCatDomain) ? sharedCatDomain : deriveCategories(data, categoryColumn),
      data,
      categoryColumn,
      [measure],
    );
  }
  
  const dynamicPadding = computeBandPaddingFromSizeField(data, ctx.sizeField, {
    manualSize: ctx.manualSize,
  }) ?? 0.1;
  const colorField = ctx.color.field ?? undefined;
  const colorColumn = colorField ? getResultColumnName(colorField) : undefined;
  // A layer's rows are not all rows of the cell; the shared scale keeps its colors.
  const colorScale = colorField
    ? (ctx.sharesPane && ctx.colorScaleInfo) || deriveColorScaleInfo(data, ctx.color)
    : null;
  
  // Don't use valueDomainOverride for stacked bars (no category but has color)
  const useStackedDomain = !categoryColumn && colorColumn;
  
  return buildBarOptions({
    data,
    measureName,
    measureFormat: measure.valueFormat,
    orientation,
    categoryColumn,
    categoryField: categoryDimension ?? undefined,
    categoryTickFormat: orientation === 'vertical' ? ctx.xTickFormat : ctx.yTickFormat,
    categoriesDomain,
    colorColumn,
    colorField,
    colorScale,
    bandPadding: dynamicPadding,
    zeroBaseline: ctx.valueAxisStartOf?.(measure) !== 'fit',
    valueAxis: valueAxisOf(measure, ctx),
    valueDomainOverride: useStackedDomain ? undefined : valueDomain,
    tooltipFields: ctx.tooltipFields,
    manualColor: colorField ? undefined : (ctx.color.manual || undefined),
    markStyle: ctx.markStyle,
    sizeField: ctx.sizeField,
    sizeRange: ctx.sizeRange,
    manualSize: ctx.manualSize,
    shapeField: ctx.shapeField,
    manualShape: ctx.manualShape,
    scaleRows: ctx.sizeScaleData,
    areaFillOpacity: ctx.areaFillOpacity,
    percent: ctx.stackPercent,
    line: {
      variant: ctx.lineVariant,
      lineColorMode: ctx.lineColorMode,
      lineStyle: ctx.lineStyle,
      seriesLabels: ctx.lineSeriesLabels,
      seriesLabelFontSize: ctx.labelCfg?.fontSize,
    },
    labels: {
      measure: getFieldDisplayName(measure),
      category: categoryDimension ? getFieldDisplayName(categoryDimension) : undefined,
    },
  });
}

// ---------- Chart Type Handlers ---------------------------------------------

function tryBarLayoutForDiscreteCategory(
  data: any[],
  xf: Field,
  yf: Field,
  ctx: ChartContext,
  markStyle: NonNullable<ChartContext['markStyle']>,
): Plot.PlotOptions | null {
  const xfDiscrete = xf.type === 'dimension' && xf.flavour === 'discrete';
  const yfDiscrete = yf.type === 'dimension' && yf.flavour === 'discrete';
  if (xf.type === 'measure' && yfDiscrete) {
    return createBar(data, xf, yf, 'horizontal', { ...ctx, markStyle });
  }
  if (yf.type === 'measure' && xfDiscrete) {
    return createBar(data, yf, xf, 'vertical', { ...ctx, markStyle });
  }
  return null;
}

function rowsSplitByUnionSource(data: any[]): boolean {
  if (!Array.isArray(data) || data.length < 2) return false;
  const sources = new Set(
    data.map((row) => `${row?._source_database ?? ''}\0${row?._source_table ?? ''}`)
  );
  // Identical keys mean the columns are absent or constant, so this is not a
  // per-table split.
  return sources.size > 1 && !sources.has('\0');
}

/** A numeric domain widened to reach zero; anything else as it is. */
function withZero(domain: any): any {
  if (!Array.isArray(domain) || domain.length !== 2) return domain;
  const [lower, upper] = domain;
  if (typeof lower !== 'number' || typeof upper !== 'number') return domain;
  return [Math.min(lower, 0), Math.max(upper, 0)];
}

function handleScatter(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  // Measure vs discrete category: keep bar layout (band + zero baseline) and
  // draw a single dot at each bar's measure value.
  const barLayout = tryBarLayoutForDiscreteCategory(data, xf, yf, ctx, 'dot');
  if (barLayout) return barLayout;

  const { xCol, yCol } = resolveXYColumns(xf, yf);
  
  // Apply shared domains: measures use numeric domains, discrete dimensions use categorical domains
  const xDomain = xf.type === 'measure' 
    ? ctx.sharedMeasureDomains?.[xCol] 
    : (xf.type === 'dimension' && xf.flavour === 'discrete' 
        ? ctx.sharedCategoricalDomains?.[xCol] 
        : ctx.sharedMeasureDomains?.[xCol]);
  const yDomain = yf.type === 'measure' 
    ? ctx.sharedMeasureDomains?.[yCol] 
    : (yf.type === 'dimension' && yf.flavour === 'discrete' 
        ? ctx.sharedCategoricalDomains?.[yCol] 
        : ctx.sharedMeasureDomains?.[yCol]);
  // "From zero": a measure's axis reaches zero.
  const fromZero = (field: Field, domain: any) =>
    field.type === 'measure' && ctx.valueAxisStartOf?.(field) === 'zero' ? withZero(domain) : domain;
  const domainOptions = {
    x: getFieldDisplayName(xf),
    y: getFieldDisplayName(yf),
    ...(xDomain || yDomain ? { domain: { x: fromZero(xf, xDomain), y: fromZero(yf, yDomain) } } : {}),
    viewport: ctx.chartViewport,
    valueFormats: { x: xf.valueFormat, y: yf.valueFormat },
  };
  const hasDiscreteColor = (ctx.color.field ?? undefined)?.flavour === 'discrete';

  // A dimension on a non-axis channel (Tooltip/Detail, Shape, or a discrete
  // Size field) disaggregates the marks: the query is grouped by it, so the
  // data already has one row per group and each row is its own point. Only
  // collapse to a single global-aggregate dot when no such dimension exists.
  const hasDetailDimension =
    (ctx.tooltipFields || []).some((f) => f.type === 'dimension') ||
    !!ctx.shapeField ||
    ctx.sizeField?.type === 'dimension';

  // A union with no color still returns one row per table. Those rows share
  // the default color; collapsing them would need a median of medians, which
  // is not the median, and the dot is dropped.
  const hasSourceSplit = rowsSplitByUnionSource(data);

  // Special-case: measure vs measure with no disaggregating dimension should be
  // a single dot (global aggregate).
  if (xf.type === 'measure' && yf.type === 'measure' && !hasDiscreteColor && !hasDetailDimension && !hasSourceSplit) {
    const single = [{
      [xCol]: aggregateValues(data, xCol, (xf as any).aggregation),
      [yCol]: aggregateValues(data, yCol, (yf as any).aggregation)
    }];
    return withValueAxes(scatterChart(
      single, xCol, yCol, domainOptions,
      ctx.color,
      ctx.sizeField, ctx.sizeRange, ctx.manualSize, ctx.sizeScaleData,
      ctx.labelCfg, ctx.tooltipFields, ctx.facetFields, ctx.shapeField, ctx.manualShape
    ), xf, yf, ctx);
  }
  
  return withValueAxes(scatterChart(
    data, xCol, yCol, domainOptions,
    ctx.color,
    ctx.sizeField, ctx.sizeRange, ctx.manualSize, ctx.sizeScaleData,
    ctx.labelCfg, ctx.tooltipFields, ctx.facetFields, ctx.shapeField, ctx.manualShape
  ), xf, yf, ctx);
}

function handleLine(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  const lineMark = ctx.lineVariant === 'stackedArea' ? 'area' : 'line';
  const barLayout = tryBarLayoutForDiscreteCategory(data, xf, yf, ctx, lineMark);
  if (barLayout) return barLayout;

  // Measure vs continuous dimension: the line runs along the dimension.
  const measureOnX = xf.type === 'measure' && yf.type === 'dimension';
  const measureOnY = xf.type === 'dimension' && yf.type === 'measure';
  if (measureOnX || measureOnY) {
    const xCol = getFieldColumnName(xf);
    const yCol = getFieldColumnName(yf);
    return buildLineOptions({
      data,
      xColumn: xCol,
      yColumn: yCol,
      orientation: measureOnX ? 'vertical' : 'horizontal',
      labels: { x: getFieldDisplayName(xf), y: getFieldDisplayName(yf) },
      domain: { x: ctx.sharedMeasureDomains?.[xCol], y: ctx.sharedMeasureDomains?.[yCol] },
      color: ctx.color,
      sizeField: ctx.sizeField,
      sizeRange: ctx.sizeRange,
      manualSize: ctx.manualSize,
      sizeScaleData: ctx.sizeScaleData,
      labelCfg: ctx.labelCfg,
      tooltipFields: ctx.tooltipFields,
      facetFields: ctx.facetFields,
      xField: xf,
      yField: yf,
      variant: ctx.lineVariant,
      percent: ctx.stackPercent,
      areaFillOpacity: ctx.areaFillOpacity,
      lineColorMode: ctx.lineColorMode,
      seriesLabels: ctx.lineSeriesLabels,
      includeZero: ctx.valueAxisStartOf?.(measureOnX ? xf : yf) === 'zero',
      valueAxis: valueAxisOf(measureOnX ? xf : yf, ctx),
      colorScaleInfo: ctx.colorScaleInfo,
      lineStyle: ctx.lineStyle,
      chartViewport: ctx.chartViewport,
    });
  }
  
  // Fallback: both measures or both dimensions → scatter
  const { xCol, yCol } = resolveXYColumns(xf, yf);
  return withValueAxes(scatterChart(
    data, xCol, yCol, { x: getFieldDisplayName(xf), y: getFieldDisplayName(yf), viewport: ctx.chartViewport },
    ctx.color,
    ctx.sizeField, ctx.sizeRange, ctx.manualSize, ctx.sizeScaleData,
    ctx.labelCfg, ctx.tooltipFields, ctx.facetFields, undefined, ctx.manualShape
  ), xf, yf, ctx);
}

function handleBarX(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  // barX expects a measure on X and optional category on Y
  if (xf.type !== 'measure') {
    // If X is not a measure, try Y
    if (yf.type === 'measure') {
      // Swap: use Y as measure, X as category (render as barY)
      return createBar(data, yf, xf.type === 'dimension' ? xf : null, 'vertical', ctx);
    }
    // Neither is a measure: fallback to scatter
    const { xCol, yCol } = resolveXYColumns(xf, yf);
    return scatterChart(
      data, xCol, yCol, { x: getFieldDisplayName(xf), y: getFieldDisplayName(yf), viewport: ctx.chartViewport },
      ctx.color,
      ctx.sizeField, ctx.sizeRange, ctx.manualSize, ctx.sizeScaleData,
      ctx.labelCfg, ctx.tooltipFields, ctx.facetFields, undefined, ctx.manualShape
    );
  }
  
  // X is a measure - check if Y is also a measure (measure vs measure)
  if (yf.type === 'measure') {
    // Aggregate to single bar
    const { xCol } = resolveXYColumns(xf, yf);
    const aggData = [{ [xCol]: aggregateValues(data, xCol, xf.aggregation) }];
    const noColorCtx = { ...ctx, colorField: undefined, sizeField: undefined, sizeRange: undefined };
    return createBar(aggData, xf, null, 'horizontal', noColorCtx);
  }
  
  return createBar(data, xf, yf.type === 'dimension' ? yf : null, 'horizontal', ctx);
}

function handleBarY(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  // barY expects a measure on Y and optional category on X
  if (yf.type !== 'measure') {
    // If Y is not a measure, try X
    if (xf.type === 'measure') {
      // Swap: use X as measure, Y as category (render as barX)
      return createBar(data, xf, yf.type === 'dimension' ? yf : null, 'horizontal', ctx);
    }
    // Neither is a measure: fallback to scatter
    const { xCol, yCol } = resolveXYColumns(xf, yf);
    return scatterChart(
      data, xCol, yCol, { x: getFieldDisplayName(xf), y: getFieldDisplayName(yf), viewport: ctx.chartViewport },
      ctx.color,
      ctx.sizeField, ctx.sizeRange, ctx.manualSize, ctx.sizeScaleData,
      ctx.labelCfg, ctx.tooltipFields, ctx.facetFields, undefined, ctx.manualShape
    );
  }
  
  // Y is a measure - check if X is also a measure (measure vs measure)
  if (xf.type === 'measure') {
    // Aggregate to single bar
    const { yCol } = resolveXYColumns(xf, yf);
    const aggData = [{ [yCol]: aggregateValues(data, yCol, yf.aggregation) }];
    const noColorCtx = { ...ctx, colorField: undefined, sizeField: undefined, sizeRange: undefined };
    return createBar(aggData, yf, null, 'vertical', noColorCtx);
  }
  
  return createBar(data, yf, xf.type === 'dimension' ? xf : null, 'vertical', ctx);
}

function handleTickX(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  // Tick strip along X axis - expects continuous data on X
  const xDim = xf.type === 'dimension' && xf.flavour === 'continuous' ? xf : null;
  const xMeasure = xf.type === 'measure' && xf.flavour === 'continuous' ? xf : null;
  const xContinuous = xDim || xMeasure;
  const category = yf.type === 'dimension' && yf.flavour === 'discrete' ? yf : null;
  
  if (xContinuous) {
    const xCol = xDim 
      ? getResultColumnName(xDim) 
      : getResultColumnName({ ...xMeasure!, aggregation: xMeasure!.aggregation || 'sum' } as any);
    return tickStrip(
      { 
        xFields: [xf],
        yFields: [yf],
        queryResult: { columns: [], rows: data, row_count: data?.length || 0 } as any,
        color: ctx.color,
        sizeField: ctx.sizeField,
        sizeRange: ctx.sizeRange,
        distributionVariant: ctx.distributionVariant,
        manualSize: ctx.manualSize
      },
      'x',
      xCol,
      category ? getResultColumnName(category) : undefined,
      { dimension: getFieldDisplayName(xContinuous), category: category ? getFieldDisplayName(category) : undefined },
      ctx.sharedMeasureDomains
    );
  }
  
  // If X is discrete but Y has continuous data, swap to tickY
  if (yf.flavour === 'continuous') {
    const yCol = yf.type === 'measure' 
      ? getResultColumnName({ ...yf, aggregation: yf.aggregation || 'sum' } as any)
      : getResultColumnName(yf);
    const xCategory = xf.type === 'dimension' && xf.flavour === 'discrete' ? xf : null;
    return tickStrip(
      { 
        xFields: [xf],
        yFields: [yf],
        queryResult: { columns: [], rows: data, row_count: data?.length || 0 } as any,
        color: ctx.color,
        sizeField: ctx.sizeField,
        sizeRange: ctx.sizeRange,
        distributionVariant: ctx.distributionVariant,
        manualSize: ctx.manualSize
      },
      'y',
      yCol,
      xCategory ? getResultColumnName(xCategory) : undefined,
      { dimension: getFieldDisplayName(yf), category: xCategory ? getFieldDisplayName(xCategory) : undefined },
      ctx.sharedMeasureDomains
    );
  }
  
  // Both discrete - fallback to scatter
  const { xCol, yCol } = resolveXYColumns(xf, yf);
  return scatterChart(
    data, xCol, yCol, { x: getFieldDisplayName(xf), y: getFieldDisplayName(yf), viewport: ctx.chartViewport },
    ctx.color,
    ctx.sizeField, ctx.sizeRange, ctx.manualSize, ctx.sizeScaleData,
    ctx.labelCfg, ctx.tooltipFields, ctx.facetFields, undefined, ctx.manualShape
  );
}

function handleTickY(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  // Tick strip along Y axis - expects continuous data on Y
  const yDim = yf.type === 'dimension' && yf.flavour === 'continuous' ? yf : null;
  const yMeasure = yf.type === 'measure' && yf.flavour === 'continuous' ? yf : null;
  const yContinuous = yDim || yMeasure;
  const category = xf.type === 'dimension' && xf.flavour === 'discrete' ? xf : null;
  
  if (yContinuous) {
    const yCol = yDim 
      ? getResultColumnName(yDim) 
      : getResultColumnName({ ...yMeasure!, aggregation: yMeasure!.aggregation || 'sum' } as any);
    return tickStrip(
      {
        xFields: [xf],
        yFields: [yf],
        queryResult: { columns: [], rows: data, row_count: data?.length || 0 } as any,
        color: ctx.color,
        sizeField: ctx.sizeField,
        sizeRange: ctx.sizeRange,
        distributionVariant: ctx.distributionVariant,
        manualSize: ctx.manualSize,
        xTickFormat: ctx.xTickFormat,
        yTickFormat: ctx.yTickFormat,
      },
      'y',
      yCol,
      category ? getResultColumnName(category) : undefined,
      { dimension: getFieldDisplayName(yContinuous), category: category ? getFieldDisplayName(category) : undefined },
      ctx.sharedMeasureDomains
    );
  }
  
  // If Y is discrete but X has continuous data, swap to tickX
  if (xf.flavour === 'continuous') {
    const xCol = xf.type === 'measure' 
      ? getResultColumnName({ ...xf, aggregation: xf.aggregation || 'sum' } as any)
      : getResultColumnName(xf);
    const yCategory = yf.type === 'dimension' && yf.flavour === 'discrete' ? yf : null;
    return tickStrip(
      { 
        xFields: [xf],
        yFields: [yf],
        queryResult: { columns: [], rows: data, row_count: data?.length || 0 } as any,
        color: ctx.color,
        sizeField: ctx.sizeField,
        sizeRange: ctx.sizeRange,
        distributionVariant: ctx.distributionVariant,
        manualSize: ctx.manualSize,
        xTickFormat: ctx.xTickFormat,
        yTickFormat: ctx.yTickFormat,
      },
      'x',
      xCol,
      yCategory ? getResultColumnName(yCategory) : undefined,
      { dimension: getFieldDisplayName(xf), category: yCategory ? getFieldDisplayName(yCategory) : undefined },
      ctx.sharedMeasureDomains
    );
  }
  
  // Both discrete - fallback to scatter
  const { xCol, yCol } = resolveXYColumns(xf, yf);
  return scatterChart(
    data, xCol, yCol, { x: getFieldDisplayName(xf), y: getFieldDisplayName(yf), viewport: ctx.chartViewport },
    ctx.color,
    ctx.sizeField, ctx.sizeRange, ctx.manualSize, ctx.sizeScaleData,
    ctx.labelCfg, ctx.tooltipFields, ctx.facetFields, undefined, ctx.manualShape
  );
}

function handleBoxX(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  const xContinuous = xf.flavour === 'continuous' ? xf : (yf.flavour === 'continuous' ? yf : null);
  const category = yf.type === 'dimension' && yf.flavour === 'discrete' ? yf : null;

  if (!xContinuous) {
    return handleTickX(data, xf, yf, ctx);
  }

  const xCol = xContinuous.type === 'measure'
    ? getResultColumnName({ ...xContinuous, aggregation: xContinuous.aggregation || 'sum' } as any)
    : getResultColumnName(xContinuous);

  return boxPlot(
    {
      xFields: [],
      yFields: [],
      queryResult: { columns: [], rows: data, row_count: data?.length || 0 } as any,
      color: ctx.color,
      categoryAxisDescriptor: category
        ? { axis: 'y', columnName: getResultColumnName(category), domain: ctx.sharedCategoricalDomains?.[getResultColumnName(category)] }
        : undefined,
    },
    'x',
    xCol,
    category ? getResultColumnName(category) : undefined,
    {
      dimension: getFieldDisplayName(xContinuous),
      category: category ? getFieldDisplayName(category) : undefined,
    },
    ctx.sharedMeasureDomains?.[xCol] as [number, number] | [Date, Date] | undefined,
  );
}

function handleBoxY(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  const yContinuous = yf.flavour === 'continuous' ? yf : (xf.flavour === 'continuous' ? xf : null);
  const category = xf.type === 'dimension' && xf.flavour === 'discrete' ? xf : null;

  if (!yContinuous) {
    return handleTickY(data, xf, yf, ctx);
  }

  const yCol = yContinuous.type === 'measure'
    ? getResultColumnName({ ...yContinuous, aggregation: yContinuous.aggregation || 'sum' } as any)
    : getResultColumnName(yContinuous);

  return boxPlot(
    {
      xFields: [],
      yFields: [],
      queryResult: { columns: [], rows: data, row_count: data?.length || 0 } as any,
      color: ctx.color,
      categoryAxisDescriptor: category
        ? { axis: 'x', columnName: getResultColumnName(category), domain: ctx.sharedCategoricalDomains?.[getResultColumnName(category)] }
        : undefined,
    },
    'y',
    yCol,
    category ? getResultColumnName(category) : undefined,
    {
      dimension: getFieldDisplayName(yContinuous),
      category: category ? getFieldDisplayName(category) : undefined,
    },
    ctx.sharedMeasureDomains?.[yCol] as [number, number] | [Date, Date] | undefined,
  );
}

function handleDot(data: any[], xf: Field, yf: Field, _ctx: ChartContext): Plot.PlotOptions {
  const xCol = xf.columnName;
  const yCol = yf.columnName;
  return {
    x: { label: getFieldDisplayName(xf) },
    y: { label: getFieldDisplayName(yf) },
    marks: [Plot.dot(data, { x: xCol, y: yCol, fill: DEFAULT_CHART_COLOR, r: 2 })],
  };
}

function handleGanttX(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  // Horizontal Gantt: continuous dimension on X (start), discrete dimension on Y (categories)
  // Size field is used for duration, not thickness
  const startField = xf.flavour === 'continuous' ? xf : (yf.flavour === 'continuous' ? yf : xf);
  const categoryField = yf.type === 'dimension' && yf.flavour === 'discrete' ? yf : 
                        (xf.type === 'dimension' && xf.flavour === 'discrete' ? xf : null);
  
  const startColumn = resolveColumnInData(data, startField);
  const durationColumn = ctx.sizeField ? resolveColumnInData(data, ctx.sizeField) : undefined;
  const categoryColumn = categoryField ? resolveColumnInData(data, categoryField) : undefined;
  
  // Merge measure and categorical domains for ganttChart
  // The category domain ensures all categories appear even when facet has no data in zoom range
  const mergedDomains = {
    ...ctx.sharedMeasureDomains,
    ...(categoryColumn && ctx.sharedCategoricalDomains?.[categoryColumn] 
      ? { [categoryColumn]: ctx.sharedCategoricalDomains[categoryColumn] } 
      : {}),
  };
  
  const result = ganttChart(
    {
      xFields: [],
      yFields: [],
      queryResult: { columns: [], rows: data, row_count: data?.length || 0 } as any,
      color: ctx.color,
      manualSize: ctx.manualSize,
      bandThicknessScale: ctx.bandThicknessScale,
      tooltipFields: ctx.tooltipFields,
      chartViewport: ctx.chartViewport,
    },
    'x',
    startColumn,
    durationColumn,
    categoryColumn,
    {
      start: getFieldDisplayName(startField),
      duration: ctx.sizeField ? getFieldDisplayName(ctx.sizeField) : undefined,
      category: categoryField ? getFieldDisplayName(categoryField) : undefined,
    },
    mergedDomains,
    1.0, // zoomLevel
    ctx.labelCfg // label configuration
  );
  
  return result.options;
}

function handleGanttY(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  // Vertical Gantt: continuous dimension on Y (start), discrete dimension on X (categories)
  // Size field is used for duration, not thickness
  const startField = yf.flavour === 'continuous' ? yf : (xf.flavour === 'continuous' ? xf : yf);
  const categoryField = xf.type === 'dimension' && xf.flavour === 'discrete' ? xf :
                        (yf.type === 'dimension' && yf.flavour === 'discrete' ? yf : null);
  
  const startColumn = resolveColumnInData(data, startField);
  const durationColumn = ctx.sizeField ? resolveColumnInData(data, ctx.sizeField) : undefined;
  const categoryColumn = categoryField ? resolveColumnInData(data, categoryField) : undefined;
  
  // Merge measure and categorical domains for ganttChart
  // The category domain ensures all categories appear even when facet has no data in zoom range
  const mergedDomains = {
    ...ctx.sharedMeasureDomains,
    ...(categoryColumn && ctx.sharedCategoricalDomains?.[categoryColumn] 
      ? { [categoryColumn]: ctx.sharedCategoricalDomains[categoryColumn] } 
      : {}),
  };
  
  const result = ganttChart(
    {
      xFields: [],
      yFields: [],
      queryResult: { columns: [], rows: data, row_count: data?.length || 0 } as any,
      color: ctx.color,
      manualSize: ctx.manualSize,
      bandThicknessScale: ctx.bandThicknessScale,
      tooltipFields: ctx.tooltipFields,
      chartViewport: ctx.chartViewport,
    },
    'y',
    startColumn,
    durationColumn,
    categoryColumn,
    {
      start: getFieldDisplayName(startField),
      duration: ctx.sizeField ? getFieldDisplayName(ctx.sizeField) : undefined,
      category: categoryField ? getFieldDisplayName(categoryField) : undefined,
    },
    mergedDomains,
    1.0, // zoomLevel
    ctx.labelCfg // label configuration
  );
  
  return result.options;
}

function handleCdf(data: any[], _xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  const valueColumn = yf.columnName;
  return buildCdfOptions({
    data,
    valueColumn,
    valueLabel: getFieldDisplayName(yf),
    color: ctx.color,
    manualSize: ctx.manualSize,
    tooltipFields: ctx.tooltipFields,
    facetFields: ctx.facetFields,
  });
}

function handleDensity(data: any[], xf: Field, _yf: Field, ctx: ChartContext): Plot.PlotOptions {
  const valueColumn = getResultColumnName(xf);
  return buildDensityOptions({
    data,
    valueColumn,
    valueLabel: getFieldDisplayName(xf),
    color: ctx.color,
    densityParams: ctx.densityParams,
  });
}

function handlePieMessage(): Plot.PlotOptions {
  return messageOptions('Pie charts are available as a global chart type.');
}

function handleMapMessage(): Plot.PlotOptions {
  return messageOptions('Map charts are available as a global chart type.');
}

function handleHeatmap(data: any[], xf: Field, yf: Field, ctx: ChartContext): Plot.PlotOptions {
  return buildHeatmapOptions({
  data,
    xField: xf,
    yField: yf,
  color: ctx.color,
    manualSize: ctx.manualSize,
    labelFields: ctx.labelCfg?.labelFields,
    labelFontSize: ctx.labelCfg?.fontSize,
    tooltipFields: ctx.tooltipFields,
    facetFields: ctx.facetFields,
    xTickFormat: ctx.xTickFormat,
    yTickFormat: ctx.yTickFormat,
  });
}

// ---------- Chart Type Registry ---------------------------------------------

/**
 * Registry mapping chart types to their handler functions.
 * Enables clean dispatch without giant switch statements.
 */
const CHART_HANDLERS: Record<CellChartType, ChartHandler> = {
  scatter: handleScatter,
  line: handleLine,
  barX: handleBarX,
  barY: handleBarY,
  tickX: handleTickX,
  tickY: handleTickY,
  boxX: handleBoxX,
  boxY: handleBoxY,
  dot: handleDot,
  ganttX: handleGanttX,
  ganttY: handleGanttY,
  cdf: handleCdf,
  density: handleDensity,
  pie: handlePieMessage,
  heatmap: handleHeatmap,
  map: handleMapMessage,
};

// ---------- Public API ------------------------------------------------------

/**
 * Generate PlotOptions for a single cell given X/Y fields and optional shared measure domains.
 * Supports overrides for chart type selection.
 */
export function generatePairChartOptions(request: PairChartRequest): Plot.PlotOptions {
  const { data, xField, yField, overrides, bandMark, ...settings } = request;

  // Bundle context for cleaner parameter passing
  const ctx: ChartContext = {
    ...settings,
    color: settings.color ?? { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
    markStyle: resolveBarLayoutMarkStyle(overrides?.global, settings.lineVariant),
  };

  if (!xField && !yField) {
    return messageOptions('No fields');
  }

  // Handle single-field cases
  if (xField && !yField) {
    if (xField.type === 'measure') {
      return createBar(data, xField, null, 'horizontal', ctx);
    }
    return scatterForDimOnly(data, xField, ctx);
  }
  
  if (!xField && yField) {
    if (yField.type === 'measure') {
      return createBar(data, yField, null, 'vertical', ctx);
    }
    return scatterForDimOnly(data, yField, ctx);
  }

  // Both fields present - use registry dispatch
  const xf = xField!;
  const yf = yField!;
  if (bandMark) {
    const bandCtx = { ...ctx, markStyle: bandMark };
    const options = xf.type === 'measure' ? handleBarX(data, xf, yf, bandCtx) : handleBarY(data, xf, yf, bandCtx);
    declareBandAxes(options, { x: xf, y: yf });
    return options;
  }
  const resolved: CellChartType = resolveChartTypeForPair(xf, yf, overrides);
  const selected: CellChartType = settings.distributionVariant === 'box-plot'
    ? (resolved === 'tickX' ? 'boxX' : resolved === 'tickY' ? 'boxY' : resolved)
    : resolved;
  const handler = CHART_HANDLERS[selected];
  if (!handler) {
    return messageOptions('Unsupported combination');
  }
  
  const options = handler(data, xf, yf, ctx);
  declareBandAxes(options, { x: xf, y: yf });
  return options;
}
