// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { getResultColumnName } from '../../utils/fieldUtils';
import { ColorScaleInfo } from '../utils/colorSchemeUtils';
import { DEFAULT_AREA_FILL_OPACITY, DEFAULT_CHART_COLOR, BAND_PADDING, SIZE_DEFAULTS_BY_CHART_TYPE } from '../../config/chartLayoutConfig';
import { CategoryOrder, Field } from '../../types';
import { BarLayoutMarkStyle, keepsZero, markStyleOf, stacksRows } from '../helpers/chartTypeResolver';
import { DATE_DOT_RADIUS, isDateMeasure } from '../helpers/dateMeasure';
import { createTooltipFieldsGetter } from '../utils/tooltipUtils';
import { createSizeScale } from '../utils/sizeUtils';
import { deriveShapeScaleInfo, getSymbolForValue, MANUAL_NO_SHAPE, resolveManualShapeOption } from '../utils/shapeUtils';
import { fitValueDomain, ValueDomain } from '../domains/measureDomains';
import { computeSharedNumericDomains } from '../domains/numericDomains';
import { axisBreakMark } from '../utils/axisBreak';
import { declareValueAxis, shareAxis, ValueAxisInfo } from '../domains/axisRange';
import { categoryIdentity, sortedUniqueValues } from '../utils/categoryOrder';
import { formatPercent } from '../../utils/valueFormat';
import { formatDateAxisTick } from '../utils/dateFormatUtils';
import { describeShares, SHARE_COLUMN, shareDomain, withCategoryShares } from '../utils/shareAxis';
import { groupRowsBySeries } from './lineChart/dataPrep';
import { attachLineDomainMetadata, attachLineDomainReceiver } from './lineChart/domains';
import { buildLineLayer, LineLayerParams, lineSeriesParts } from './lineChart/lineLayer';
import { compareSeriesRows, stackCategoryRows } from './lineChart/stackedArea';

export type Orientation = 'vertical' | 'horizontal';

/** Category column of rows drawn without a category: they sit on one blank band. */
export const SINGLE_CATEGORY_COLUMN = '__single_category';

/** Stroke of tick marks on the bar layout: 3px at the default size of 40. */
const TICK_WIDTH_PER_SIZE = 0.075;

interface ComputeDomainOpts {
  zeroBaseline?: boolean; // force start at 0; false fits the domain to the data
  padRatio?: number;      // headroom ratio, default 0.05
}

export interface BarBuildParams {
  data: any[];
  measureName: string;          // alias in data
  orientation: Orientation;
  categoryColumn?: string;      // undefined => single bar
  categoryField?: Field;
  categoriesDomain?: string[];  // consistent ordering if provided
  categoryTickFormat?: (d: any) => string; // dynamically sized category tick formatter
  colorColumn?: string;
  colorField?: Field;           // the full Field object for the color encoding
  colorScale?: ColorScaleInfo | null;
  bandPadding?: number;         // override band padding
  /**
   * True (default) starts the measure axis at zero. False fits it to the data
   * (the `valueDomainOverride` is then expected to be fitted too): bars start
   * at the axis edge and the axis gets a break mark. Stacked bars and areas
   * keep zero.
   */
  zeroBaseline?: boolean;
  /** Whose values the measure axis shows, and their fixed range. */
  valueAxis?: Pick<ValueAxisInfo, 'fieldId' | 'range' | 'start'>;
  valueDomainOverride?: ValueDomain;
  tooltipFields?: Field[];    // additional fields to show in tooltip
  /**
   * Optional manual color used when there is no color field.
   * When provided and no colorColumn is set, bars will use this as their fill.
   */
  manualColor?: string;
  /**
   * Optional facet fields to display in tooltips for context.
   * These are shown at the top of the tooltip when the chart is part of a faceted grid.
   */
  facetFields?: Field[];
  /**
   * Optional display labels for measure and category axes.
   * If not provided, measureName and categoryColumn are used as labels.
   */
  labels?: { measure?: string; category?: string };
  /**
   * The original measure Field, used to enrich tooltip labels with aggregation info.
   */
  measureField?: Field;
  /** How to show the measure's values, where no `measureField` is given */
  measureFormat?: Field['valueFormat'];
  /**
   * Mark drawn on the bar layout (band category axis, zero-based measure axis).
   * `'dot'` / `'line'` / `'area'` keep that layout when the user overrides the
   * auto-detected bar chart. `'tick'` is a short line across the band. Defaults
   * to `'bar'`.
   */
  markStyle?: BarLayoutMarkStyle;
  /** Size encoding for `'dot'` (radius) and `'line'`/`'area'` (stroke). Ignored for bars. */
  sizeField?: Field;
  sizeRange?: [number, number];
  manualSize?: number;
  /** Shape encoding for `'dot'`. Ignored for the other marks. */
  shapeField?: Field;
  manualShape?: string;
  /**
   * Rows the size and shape scales are built from, so facets share them and
   * match the legends. Defaults to `data`.
   */
  scaleRows?: any[];
  /** Fill opacity for `'area'` marks and filled lines. */
  areaFillOpacity?: number;
  /** Stacked bars and areas show shares of the total (100%). */
  percent?: boolean;
  /** Settings of the `'line'` and `'area'` marks. Ignored for the other marks. */
  line?: Partial<Pick<LineLayerParams, 'variant' | 'lineColorMode' | 'lineStyle' | 'seriesLabels' | 'seriesLabelFontSize'>>;
}

export const ORIENTATION = {
  vertical: {
    measure: 'y' as const,
    category: 'x' as const,
    bar: Plot.barY,
    tick: Plot.tickY,
    rule: Plot.ruleY,
    pointer: 'xy' as const,
    sizeProp: 'width' as const
  },
  horizontal: {
    measure: 'x' as const,
    category: 'y' as const,
    bar: Plot.barX,
    tick: Plot.tickX,
    rule: Plot.ruleX,
    pointer: 'xy' as const,
    sizeProp: 'height' as const
  }
} as const;

// ---------- Domain & Extent -------------------------------------------------
function numericExtent(rows: any[], col: string): [number, number] {
  let min = Infinity, max = -Infinity;
  for (const r of rows) {
    const v = r[col];
    if (typeof v === 'number' && isFinite(v)) {
      if (v < min) min = v; if (v > max) max = v;
    }
  }
  if (min === Infinity) return [0, 0];
  return [min, max];
}

export function computeValueDomain(rows: any[], measureName: string, opts: ComputeDomainOpts = {}): [number, number] {
  const { zeroBaseline = true, padRatio = 0.05 } = opts;
  const [minVal, maxVal] = numericExtent(rows, measureName);
  if (minVal === 0 && maxVal === 0) return [0, 1];
  if (zeroBaseline) {
    // Negative-only data: let bars extend below 0 with the upper clamped at 0
    if (maxVal <= 0) {
      // Optional small padding below min to prevent bar touching axis if span > 0
      if (minVal < maxVal) {
        const span = Math.abs(maxVal - minVal);
        const pad = span * padRatio;
        return [minVal - pad, 0];
      }
      return [minVal, 0];
    }
    // Positive-only data: clamp lower at 0 and pad upper
    if (minVal >= 0) {
      const upper = maxVal * (1 + padRatio);
      return [0, upper];
    }
    // Mixed negative & positive: include full span with padding both sides, keeping 0 inside domain
    const span = maxVal - minVal;
    const pad = span * padRatio;
    return [minVal - pad, maxVal + pad];
  }
  return fitValueDomain(minVal, maxVal, padRatio);
}

/** Whether two rows share a category (or, without one, the single bar): Plot stacks them. */
function rowsShareCategory(rows: any[], categoryColumn?: string): boolean {
  if (!categoryColumn) return rows.length > 1;
  const seen = new Set<any>();
  for (const row of rows) {
    const key = categoryIdentity(row?.[categoryColumn]);
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

/**
 * Where bars start on a value axis that leaves out zero: its edge nearest to
 * zero. Null when zero is inside the domain (bars start there as usual).
 */
export function cutBarBaseline(domain: [number, number]): number | null {
  if (domain[0] > 0) return domain[0];
  if (domain[1] < 0) return domain[1];
  return null;
}

// ---------- Band Padding (Size Field Mapping) -------------------------------
export interface BandPaddingOptions {
  stat?: 'median' | 'mean';
  minPadding?: number; // thickest
  maxPadding?: number; // thinnest
  defaultPadding?: number;
  manualSize?: number; // User-defined manual size (used when no size field, 1-50 range)
}

export function computeBandPaddingFromSizeField(rows: any[], sizeField?: Field, opts: BandPaddingOptions = {}): number | undefined {
  const { stat = 'median', minPadding = 0, maxPadding = 0.95, defaultPadding = BAND_PADDING, manualSize } = opts;
  
  // If no size field, use manualSize to determine band padding
  if (!sizeField) {
    if (manualSize !== undefined) {
      // manualSize is in 1-50 range, normalize to 0..1
      const sizeNorm = (manualSize - 1) / (50 - 1); // 0..1
      // Larger size → smaller padding (thicker bars)
      const padding = maxPadding - (maxPadding - minPadding) * sizeNorm;
      return Math.max(minPadding, Math.min(maxPadding, padding));
    }
    return undefined;
  }
  
  // With size field: compute band padding based on field value statistics
  const col = getResultColumnName({ ...sizeField, aggregation: sizeField.aggregation || 'sum' } as any);
  const values = rows.map(r => r[col]).filter(v => typeof v === 'number' && isFinite(v)) as number[];
  if (values.length === 0) return defaultPadding;
  values.sort((a,b)=>a-b);
  const dataMin = values[0];
  const dataMax = values[values.length - 1];
  
  if (dataMin === dataMax) {
    // All values are the same - use middle of range
    return defaultPadding;
  }
  
  // Compute the representative metric value (median or mean)
  const metric = stat === 'mean' ? (values.reduce((a,b)=>a+b,0)/values.length) : (values[Math.floor(values.length/2)]);
  
  // Normalize metric within data range
  const norm = (metric - dataMin) / (dataMax - dataMin); // 0..1
  
  // Larger normalized value → smaller padding (thicker bars)
  const padding = maxPadding - (maxPadding - minPadding) * norm;
  return Math.max(minPadding, Math.min(maxPadding, padding));
}

// ---------- Categories & Aggregation ---------------------------------------
export function deriveCategories(data: any[], categoryColumn?: string, order?: CategoryOrder): any[] {
  return categoryColumn ? sortedUniqueValues(data, categoryColumn, order) : [' '];
}

/**
 * Stack order shared by the bar marks and their label marks: Plot stacks in
 * input order unless told otherwise, so both must sort segments identically.
 */
export function createStackOrder(colorScale: ColorScaleInfo | null | undefined, colorColumn: string) {
  const categoricalColorOrder = colorScale?.kind === 'categorical'
    ? new Map((colorScale.domain as any[]).map((value, idx) => [value, idx]))
    : null;
  return (d: any): number | string => {
    const value = d?.[colorColumn];
    const indexed = categoricalColorOrder?.get(value);
    if (typeof indexed === 'number') return indexed;
    return String(value ?? '');
  };
}

/** Shape channels of a dot mark. Symbols are hollow, as in scatter charts. */
function dotShapeConfig(scaleRows: any[], fill: any, shapeField?: Field, manualShape?: string): any {
  const manualSymbol = resolveManualShapeOption(manualShape);
  if (!shapeField && manualSymbol === MANUAL_NO_SHAPE) return {};

  let symbol: any = manualSymbol;
  if (shapeField) {
    const shapeColumn = getResultColumnName(shapeField);
    const shapeScale = deriveShapeScaleInfo(scaleRows, shapeField);
    symbol = (d: any) => getSymbolForValue(d?.[shapeColumn], shapeScale);
  }
  // Without pointerEvents only the outline of a hollow symbol could be hovered.
  return { symbol, stroke: fill, fill: 'none', strokeWidth: 1.5, pointerEvents: 'all' };
}

function createBarLayoutMarks(params: {
  markStyle: BarLayoutMarkStyle;
  orientation: Orientation;
  markData: any[];
  baseConfig: any;
  sizeField?: Field;
  sizeColumn?: string;
  sizeRange?: [number, number];
  manualSize?: number;
  shapeField?: Field;
  manualShape?: string;
  scaleRows: any[];
  /** Bars start here instead of at zero (see cutBarBaseline); null for zero. */
  barBaseline?: number | null;
}): Plot.Markish[] {
  const {
    markStyle,
    orientation,
    markData,
    baseConfig,
    sizeField,
    sizeColumn,
    sizeRange,
    manualSize,
    shapeField,
    manualShape,
    scaleRows,
    barBaseline = null,
  } = params;
  const O = ORIENTATION[orientation];

  if (markStyle === 'dot') {
    const sizeScale = createSizeScale(
      scaleRows,
      sizeField ?? null,
      sizeRange ?? [4, 20],
      manualSize ?? SIZE_DEFAULTS_BY_CHART_TYPE.scatter,
    );
    const dotConfig: any = {
      ...baseConfig,
      r: sizeField
        ? (d: any) => sizeScale.getSizeForValue(d?.[sizeColumn!])
        : sizeScale.getDefaultSize(),
      ...dotShapeConfig(scaleRows, baseConfig.fill, shapeField, manualShape),
    };
    return [Plot.dot(markData, dotConfig)];
  }

  if (markStyle === 'tick') {
    const { fill, ...rest } = baseConfig;
    const tickConfig = { ...rest, stroke: fill, strokeWidth: (manualSize ?? SIZE_DEFAULTS_BY_CHART_TYPE.tick) * TICK_WIDTH_PER_SIZE };
    return [O.tick(markData, tickConfig)];
  }

  if (barBaseline !== null) {
    // Explicit ends instead of the measure channel: no implicit stack from zero.
    const { [O.measure]: measure, ...rest } = baseConfig;
    return [O.bar(markData, { ...rest, [`${O.measure}1`]: () => barBaseline, [`${O.measure}2`]: measure })];
  }
  return [O.bar(markData, baseConfig)];
}

/**
 * The series of a line or area over a discrete axis, drawn like those of any other line
 * chart. `rows` are in axis order. The line code names an orientation by the
 * direction of the line, the bar code by the direction of the bars.
 */
function buildCategoryLineLayer(rows: any[], categories: any[], measureLabel: string, params: BarBuildParams): Plot.PlotOptions {
  const { measureName, measureField, categoryField, colorField, sizeField, manualSize, line } = params;
  const upright = params.orientation === 'vertical';
  const categoryColumn = params.categoryColumn ?? SINGLE_CATEGORY_COLUMN;
  const variant = params.markStyle === 'area' ? 'stackedArea' : line?.variant ?? 'line';
  const lineRows = params.categoryColumn ? rows : rows.map((row) => ({ ...row, [categoryColumn]: categories[0] }));
  const rowsWithValue = lineRows.filter((row) => Number.isFinite(row[measureName]));

  const lineColorMode = line?.lineColorMode ?? 'alongPath';
  const seriesParts = lineSeriesParts(colorField, lineColorMode, line?.lineStyle?.field);
  const seriesColumns = seriesParts.map((part) => part.column);
  const seriesLabels = line?.seriesLabels ?? 'off';

  const { areaRows, dotRows, seriesGroups } = variant === 'stackedArea'
    ? stackCategoryRows({
        rows: rowsWithValue,
        independentColumn: categoryColumn,
        dependentColumn: measureName,
        seriesColumns,
        compareSeries: compareSeriesRows(seriesParts, params.colorColumn, params.colorScale),
        percent: params.percent,
      })
    // A missing value leaves a gap in the line and has no dot or end label.
    : {
        areaRows: lineRows,
        dotRows: rowsWithValue,
        seriesGroups: seriesColumns.length > 0 ? groupRowsBySeries(rowsWithValue, seriesColumns) : undefined,
      };

  const category = { column: categoryColumn, label: params.labels?.category ?? categoryColumn, field: categoryField };
  const measure = { column: measureName, label: measureLabel, field: measureField };
  const [x, y] = upright ? [category, measure] : [measure, category];

  return buildLineLayer({
    rows: areaRows,
    dotRows,
    seriesGroups,
    seriesParts,
    xColumn: x.column,
    yColumn: y.column,
    xLabel: x.label,
    yLabel: y.label,
    xField: x.field,
    yField: y.field,
    orientation: upright ? 'horizontal' : 'vertical',
    color: { field: colorField ?? null, scheme: '', bias: 0, reversed: false, manual: params.manualColor ?? '' },
    colorScaleInfo: params.colorScale,
    lineColorMode,
    lineStyle: line?.lineStyle,
    sizeField: sizeField?.type === 'measure' ? { ...sizeField, aggregation: sizeField.aggregation || 'sum' } : sizeField,
    sizeRange: params.sizeRange ?? [1, 8],
    manualSize: manualSize ?? SIZE_DEFAULTS_BY_CHART_TYPE.line,
    sizeScaleData: params.scaleRows ?? rows,
    variant,
    areaFillOpacity: params.areaFillOpacity ?? DEFAULT_AREA_FILL_OPACITY,
    // A discrete axis has no room to reserve past its last category.
    seriesLabels: seriesLabels === 'end' ? 'endInside' : seriesLabels,
    seriesLabelFontSize: line?.seriesLabelFontSize,
    tooltipFields: params.tooltipFields,
    tooltipExcludeColumns: params.categoryColumn ? [] : [SINGLE_CATEGORY_COLUMN],
    facetFields: params.facetFields,
  });
}

// ---------- Builder ---------------------------------------------------------
export function buildBarOptions(requested: BarBuildParams): Plot.PlotOptions {
  const datesShown = isDateMeasure(requested.measureField);
  const params: BarBuildParams = datesShown && requested.markStyle !== 'dot'
    ? { ...requested, markStyle: markStyleOf(requested.measureField, requested.markStyle ?? 'bar'), manualSize: DATE_DOT_RADIUS }
    : requested;
  const {
    data,
    measureName,
    orientation,
    categoryColumn,
    categoryField,
    categoriesDomain,
    colorColumn,
    colorField,
    colorScale,
    bandPadding = BAND_PADDING,
    zeroBaseline = true,
    valueDomainOverride,
    tooltipFields = [],
    manualColor,
    facetFields,
    labels,
    measureField,
    measureFormat = params.measureField?.valueFormat,
    markStyle = 'bar',
    sizeField,
    sizeRange,
    manualSize,
    shapeField,
    manualShape,
    scaleRows = data,
  } = params;

  // Use provided labels or fall back to column names
  const measureLabel = labels?.measure ?? measureName;
  const categoryLabel = labels?.category ?? categoryColumn;

  const O = ORIENTATION[orientation];
  const percent = Boolean(params.percent) && stacksRows(markStyle);
  const rows = percent ? withCategoryShares(data, measureName, categoryColumn) : data;
  const categories = categoriesDomain || deriveCategories(data, categoryColumn);

  // Compute domain, accounting for stacking when there's no category but there is color.
  const useStackedTotalDomain = !categoryColumn && !!colorColumn && stacksRows(markStyle);
  let domain: ValueDomain;
  if (datesShown) {
    domain = valueDomainOverride ?? computeSharedNumericDomains(data, [measureField], [])[measureName] ?? [0, 1];
  } else if (percent) {
    domain = shareDomain(rows, categoryColumn);
  } else if (valueDomainOverride) {
    domain = valueDomainOverride;
  } else if (useStackedTotalDomain) {
    const values = data
      .map(r => r[measureName])
      .filter(v => typeof v === 'number' && isFinite(v));
    const total = values.reduce((sum, v) => sum + v, 0);
    if (total === 0) {
      domain = [0, 1];
    } else if (total > 0) {
      const upper = total * (1 + (zeroBaseline ? 0.05 : 0));
      domain = [0, upper];
    } else { // total < 0 (all segments negative)
      const lower = total * (1 + (zeroBaseline ? 0.05 : 0)); // extend magnitude slightly
      domain = [lower, 0];
    }
  } else {
    domain = computeValueDomain(data, measureName, { zeroBaseline });
  }

  // A fitted axis: bars cannot start at zero, which is outside the frame.
  const rowsStack = stacksRows(markStyle) && rowsShareCategory(data, categoryColumn);
  const fitted = !percent && !zeroBaseline && !keepsZero(markStyle, params.line?.variant) && !rowsStack;
  // With a fixed range the axis is not known yet: the bars start at zero and are cut at the edge.
  const barBaseline = fitted && markStyle === 'bar' && !params.valueAxis?.range ? cutBarBaseline(domain as [number, number]) : null;
  if (!zeroBaseline && !fitted && cutBarBaseline(domain as [number, number]) !== null) {
    // Stacked marks need zero even when the shared domain was fitted for other cells.
    domain = [Math.min(domain[0] as number, 0), Math.max(domain[1] as number, 0)];
  }

  const fillValue = colorColumn
    ? (colorScale && colorScale.kind === 'continuous' && colorScale.accessor
        ? (d: any) => colorScale.accessor?.(d) ?? null
        : colorColumn)
    : (manualColor || DEFAULT_CHART_COLOR);

  // Build channels for tooltip - only include what we want to show
  const channels: any = {};
  
  // Add measure to channels with its label
  channels[measureName] = { value: measureName, label: measureLabel };
  
  // Add category to channels if present
  if (categoryColumn) {
    channels[categoryColumn] = { value: categoryColumn, label: categoryLabel };
  }
  
  // Add color field to channels when present (avoid duplicate)
  if (colorColumn && !channels[colorColumn]) {
    channels[colorColumn] = { value: colorColumn, label: colorColumn };
  }

  // Tooltip format: explicitly list what to show and hide everything else
  const tipFormat: any = {};
  
  // Enable all our custom channels
  Object.keys(channels).forEach(key => {
    tipFormat[key] = true;
  });
  
  // Disable built-in Observable Plot tooltip (we'll use custom tooltips)
  // Don't set title and tip on baseConfig

  const baseConfig: any = {
    [O.measure]: percent ? SHARE_COLUMN : measureName,
    fill: fillValue,
    [O.category]: categoryColumn ? categoryColumn : () => categories[0],
    channels: channels
  };

  // Enforce deterministic stack ordering whenever a color field is used.
  if (colorColumn) {
    baseConfig.z = colorColumn;
    baseConfig.order = createStackOrder(colorScale, colorColumn);
  }

  // Lines connect rows in input order, so rows follow the category axis, then
  // the stack order within a category.
  const categoryRank = new Map<any, number>(categories.map((value, idx) => [categoryIdentity(value), idx]));
  const rankOf = (row: any) =>
    categoryColumn ? categoryRank.get(categoryIdentity(row?.[categoryColumn])) ?? categories.length : 0;
  const markData = [...rows].sort((a, b) => {
    const rankDiff = rankOf(a) - rankOf(b);
    if (rankDiff !== 0 || !colorColumn) return rankDiff;
    const aOrder = baseConfig.order(a);
    const bOrder = baseConfig.order(b);
    if (typeof aOrder === 'number' && typeof bOrder === 'number') return aOrder - bOrder;
    return String(aOrder).localeCompare(String(bOrder), undefined, { numeric: true, sensitivity: 'base' });
  });

  const sizeColumn = sizeField ? getResultColumnName({
    ...sizeField,
    aggregation: sizeField.aggregation || (sizeField.type === 'measure' ? 'sum' : undefined),
  } as any) : undefined;
  if (sizeField && sizeColumn && !channels[sizeColumn] && markStyle !== 'bar') {
    channels[sizeColumn] = { value: sizeColumn, label: sizeField.columnName };
  }

  const axisCategory = {
    label: categoryLabel || ' ',
    domain: categories as any,
    type: 'band' as any,
    padding: bandPadding as any,
    grid: false,  // Disable grid on category axis to prevent shifting with padding changes
    ...(params.categoryTickFormat ? { tickFormat: params.categoryTickFormat } : {}),
    // Don't set explicit range - let Observable Plot compute it naturally
    // The suppressAxes function ensures margins are 0, so bands will fill available space
  };
  const axisMeasure = {
    label: measureLabel,
    grid: true,  // Keep grid on measure axis (stable, won't shift with band padding)
    domain: domain as any,
    nice: false,
    ...(measureFormat === 'percent' ? { tickFormat: formatPercent } : {}),
    ...(domain[0] instanceof Date ? { type: 'utc', tickFormat: formatDateAxisTick } : {}),
  } as any;

  const finishMeasureAxis = (options: Plot.PlotOptions) => {
    if (!percent) {
      // A range and a start at zero are for numbers.
      if (params.valueAxis && !datesShown) {
        declareValueAxis(options, O.measure, {
          ...params.valueAxis,
          keepsZero: rowsStack || keepsZero(markStyle, params.line?.variant),
          drawsBars: markStyle === 'bar',
          ...(stacksRows(markStyle) && { shares: false }),
        });
      }
      return options;
    }
    if (params.valueAxis) declareValueAxis(options, O.measure, shareAxis(params.valueAxis.fieldId));
    // Facets share the largest extent; an empty cell only adopts it.
    describeShares(options, O.measure, measureLabel, measureField);
    const info = { plotOptions: options, axis: O.measure, column: measureName };
    if (rows.length > 0) attachLineDomainMetadata({ ...info, domain: domain as [number, number] });
    else attachLineDomainReceiver(info);
    return options;
  };

  if (markStyle === 'line' || markStyle === 'area') {
    return finishMeasureAxis({
      ...buildCategoryLineLayer(markData, categories, measureLabel, params),
      [O.category]: axisCategory,
      [O.measure]: axisMeasure,
    } as Plot.PlotOptions);
  }

  const valueMarks = createBarLayoutMarks({
    markStyle,
    orientation,
    markData,
    baseConfig,
    sizeField,
    sizeColumn,
    sizeRange,
    manualSize,
    shapeField,
    manualShape,
    scaleRows,
    barBaseline,
  });
  if (barBaseline !== null) {
    valueMarks.push(axisBreakMark(O.measure, barBaseline < 0));
  }

  // NOTE: We intentionally do NOT set explicit height/width here.
  // The intrinsic size is communicated via rowSizes/columnSizes in PlotResult.layout,
  // which sets the CSS grid cell size. ObservablePlot then renders to fit the container.
  // This allows resize handles to work - when user resizes, the container changes,
  // and Observable Plot re-renders proportionally (band scale naturally scales).
  const plot: Plot.PlotOptions = {
    marks: valueMarks,
    // Size is handled by layout system, not here - enables resize handles
    [O.category]: axisCategory,
    [O.measure]: axisMeasure,
    // Dot sizes are already pixels; Plot would rescale them per facet otherwise.
    ...(markStyle === 'dot' ? { r: { type: 'identity' } } : {}),
  } as any;

  if (colorColumn && colorScale) {
    const colorConfig = colorScale.kind === 'continuous'
      ? {
          type: 'linear',
          domain: colorScale.domain as [number, number],
          range: colorScale.range,
          clamp: true,
        }
      : {
          type: 'ordinal' as any,
          domain: colorScale.domain as any[],
          range: colorScale.range,
        };

    (plot as any).color = {
      ...(plot as any).color,
      ...colorConfig,
      label: colorColumn,
    } as any;
  }

  // Add custom tooltip configuration
  const mainFields: Parameters<typeof createTooltipFieldsGetter>[0] = [
    { label: measureLabel, column: measureName, sourceField: measureField, valueFormat: measureFormat }
  ];
  
  if (categoryColumn) {
    mainFields.push({
      label: categoryLabel || categoryColumn,
      column: categoryColumn,
      sourceField: categoryField,
    });
  }
  
  // Pass tooltipFields directly to createTooltipFieldsGetter (color is read directly from DOM)
  (plot as any).__customTooltip = {
    enabled: true,
    data: markData,
    getFields: createTooltipFieldsGetter(
      mainFields,
      colorField,
      markStyle !== 'bar' ? sizeField : undefined,
      tooltipFields.length > 0 ? tooltipFields : undefined,
      undefined, // No excludeColumns
      facetFields,
      markStyle === 'dot' ? [shapeField] : undefined,
    )
  };

  return finishMeasureAxis(plot);
}

// ---------- Convenience to prepare measure alias ---------------------------
export function resolveMeasureAlias(field: Field): string {
  const agg = field.aggregation || 'sum';
  return getResultColumnName({ ...field, aggregation: agg } as any);
}
