// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { BAR_STEP_PX, DEFAULT_CHART_COLOR, BAND_PADDING, MIN_BAND_TRACKS, MIN_SERIES_PANES, MIN_BAR_STEP_PX } from '../../config/chartLayoutConfig';
import { Field } from '../../types';
import { LabelConfig } from '../types';
import { getFieldColumnName } from '../helpers/fields';
import { SharedDomains } from './facetDomains';
import type { ValueAxisInfo } from '../domains/axisRange';
import { declareCategoryAxis } from '../domains/categoryAxis';
import { CellGenerator, CellResult, PositionedPlot } from './facetCoordinator';
import { BarBuildParams, buildBarOptions, computeBandPaddingFromSizeField, createStackOrder, resolveMeasureAlias, SINGLE_CATEGORY_COLUMN } from '../chartTypes/barCore';
import { BarLayoutMarkStyle, markStyleOf, stacksRows } from '../helpers/chartTypeResolver';
import { getResultColumnName, getFieldDisplayName } from '../../utils/fieldUtils';
import { createLegacyLabelMark, prepareLabelData, LabelRenderConfig } from '../utils/labelUtils';
import { createTooltipFieldsGetter } from '../utils/tooltipUtils';
import { columnHasTimes, formatDateAxisTick } from '../utils/dateFormatUtils';
import { normalizeCategoryForChart } from '../../datetime/chartDateTimeNormalizer';
import { warnIfNonUtc } from '../../datetime/utcWarnings';
import { boxPlot } from '../chartTypes/boxPlot';
import { swarmDots } from '../utils/swarmDots';
import { parseDateTimeText } from '../../datetime/datetimeDisplayFormat';
import { minMax } from '../utils/minMax';
import { createAxisRangeLookup, createValueAxisStartLookup } from '../utils/fieldOverrides';
import { SHARE_COLUMN } from '../utils/shareAxis';
import { buildLineStyleEncoding } from '../utils/lineStyleUtils';
import { isMeasureValuesField } from '../../utils/syntheticFields';
import { barLayoutLayers } from '../grid/cellChartType';
import { applyMarkOverride, MarkSettings } from '../grid/markSettings';
import { layersToDraw, StyledMeasureLayer } from '../grid/measureLayers';
import { dotLabelMark } from '../grid/dotLabels';
import { mergeLayers } from '../grid/mergeLayers';
import { MANUAL_NO_SHAPE, resolveManualShapeOption } from '../utils/shapeUtils';

type MarkEncoding = Pick<BarBuildParams, 'shapeField' | 'manualShape' | 'scaleRows' | 'percent' | 'line'>;

/**
 * Create a cell generator for multi-measure bar charts and tick strips.
 * This handles the special case of bar charts with multiple measures on one axis,
 * as well as continuous dimension tick strips.
 *
 * @param xFields - Fields on the X axis
 * @param yFields - Fields on the Y axis
 * @param barOrientation - Whether bars extend horizontally (barX) or vertically (barY)
 * @param categoryAxis - Which axis contains the category ('x' or 'y')
 * @param categoryField - The field used for categories (can be null for single-bar charts);
 *   its band domain is read per cell from `sharedDomains.categorical`
 * @param colorField - Optional color encoding field
 * @param bandPadding - Band padding for bar spacing
 * @param labelCfg - Label configuration for data labels
 * @param manualColor - Manual color override when no color field is present
 * @param tooltipFields - Additional fields to show in tooltips
 * @param barStepPx - Pixels per category
 * @returns A CellGenerator function for use with the facet coordinator
 */
export function createBarCellGenerator(
  xFields: Field[],
  yFields: Field[],
  barOrientation: 'barX' | 'barY',
  categoryAxis: 'x' | 'y',
  categoryField: Field | null,
  colorField?: Field | null,
  bandPadding?: number,
  labelCfg?: LabelConfig,
  manualColor?: string,
  tooltipFields?: Field[],
  categoryTickFormat?: (d: any) => string,
  markStyle: BarLayoutMarkStyle = 'bar',
  sizeField?: Field,
  sizeRange?: [number, number],
  manualSize?: number,
  areaFillOpacity?: number,
  barStepPx: number = BAR_STEP_PX,
): CellGenerator {
  return (cellData, cellContext, sharedDomains, facetPosition, facetCellContext): CellResult => {
    // Combine row and column facet fields for tooltip display
    const allFacetFields = facetCellContext 
      ? [...facetCellContext.rowFacetFields, ...facetCellContext.colFacetFields]
      : [];
    
    const orientedFields = barOrientation === 'barX' ? xFields : yFields;
    const seriesFields = orientedFields.filter((f) => 
      f.type === 'measure' || (f.type === 'dimension' && f.flavour === 'continuous')
    );
    
    // Normalize categories: convert Date objects to formatted strings for band scale compatibility
    // Observable Plot band scales don't handle Date objects correctly, causing mismatched bars
    const categoryColumnName = categoryField ? getFieldColumnName(categoryField) : undefined;
    const cellCategoryDomain = categoryColumnName ? sharedDomains.categorical?.[categoryColumnName] : undefined;
    const rawCategories = cellCategoryDomain && cellCategoryDomain.length > 0
      ? cellCategoryDomain
      : [' '];
    const bandNorm = normalizeCategoryForChart({ domain: rawCategories, rows: cellData, categoryColumn: categoryColumnName });
    if (bandNorm.hasDateLike) {
      warnIfNonUtc(rawCategories, 'Category domain contains offsetful datetimes');
      if (categoryColumnName) {
        const colVals = cellData.map((r) => r?.[categoryColumnName]).filter((v) => v !== undefined && v !== null);
        warnIfNonUtc(colVals, 'Category data contains offsetful datetimes');
      }
    }
    const categories = bandNorm.domain || [' '];
    const normalizedCellData = bandNorm.rows;

    // Size, shape and line style scales cover all facets. Their field can be the
    // category itself, whose dates are text in the cell rows.
    const encodesCategory = [sizeField, cellContext.shapeField, cellContext.lineStyleField]
      .some((field) => field && getFieldColumnName(field) === categoryColumnName);
    const allRows = cellContext.queryResult.rows;
    const scaleRows = encodesCategory
      ? normalizeCategoryForChart({ rows: allRows, categoryColumn: categoryColumnName }).rows
      : allRows;
    const sheetLineStyle = buildLineStyleEncoding(cellContext.lineStyleField, cellContext.manualLineStyle, scaleRows);
    const markEncodingOf = (
      style: BarLayoutMarkStyle,
      { lineVariant = cellContext.lineVariant, lineStyle = sheetLineStyle, percent = cellContext.stackPercent } = {},
    ): MarkEncoding => ({
      shapeField: cellContext.shapeField,
      manualShape: cellContext.manualShape,
      scaleRows,
      percent,
      line: style === 'line' || style === 'area' ? {
        variant: lineVariant,
        lineColorMode: cellContext.lineColorMode,
        lineStyle,
        seriesLabels: cellContext.lineSeriesLabels,
        seriesLabelFontSize: labelCfg?.fontSize,
      } : undefined,
    });

    // Calculate base dimensions based on category count (scaled for band thickness)
    const thicknessScale = cellContext.bandThicknessScale ?? 1;
    const minBarStep = Math.min(MIN_BAR_STEP_PX, barStepPx);
    const baseRowHeight = categoryAxis === 'y' 
      ? Math.max(barStepPx * MIN_BAND_TRACKS, categories.length * barStepPx) * thicknessScale
      : 'fr';
    const baseColWidth = categoryAxis === 'x' 
      ? Math.max(barStepPx * MIN_BAND_TRACKS, categories.length * barStepPx) * thicknessScale
      : 'fr';
    const minBandSize = Math.max(minBarStep * MIN_BAND_TRACKS, categories.length * minBarStep) * thicknessScale;
    
    // Calculate grid dimensions for multi-series layouts
    const baseColsPerFacet = barOrientation === 'barX' ? Math.max(MIN_SERIES_PANES, seriesFields.length) : 1;
    const baseRowsPerFacet = barOrientation === 'barY' ? Math.max(MIN_SERIES_PANES, seriesFields.length) : 1;
    
    const plots: PositionedPlot[] = [];
    const colorColumnName = colorField ? getResultColumnName(colorField) : undefined;
    
    const valueAxisStartOf = createValueAxisStartLookup(cellContext);
    const axisRangeOf = createAxisRangeLookup(cellContext);

    /** Measure Values whose members have settings of their own: a chart per layer, on common axes. */
    const buildLayeredBarOptions = (valueField: Field, layers: StyledMeasureLayer[], zeroBaseline: boolean): Plot.PlotOptions => {
      const sheet: MarkSettings = {
        manualColor, sizeRange, manualSize,
        lineVariant: cellContext.lineVariant ?? 'line',
        areaFillOpacity,
        lineStyle: sheetLineStyle,
        labels: labelCfg,
      };
      const charts = layersToDraw(layers, normalizedCellData, cellContext.measureValuesSourceFields!).map(({ layer, rows }) => {
        const settings = applyMarkOverride(sheet, layer.override);
        const drawsDots = layer.markStyle === 'dot';
        const chart = buildMeasureBarOptions(
          rows,
          valueField,
          barOrientation,
          categoryColumnName,
          categories,
          colorField,
          colorColumnName,
          sharedDomains,
          computeBandPaddingFromSizeField(allRows, sizeField, { manualSize: settings.manualSize }),
          drawsDots ? undefined : settings.labels,
          settings.manualColor,
          tooltipFields,
          allFacetFields,
          categoryField,
          categoryTickFormat,
          layer.markStyle,
          sizeField,
          settings.sizeRange,
          settings.manualSize,
          settings.areaFillOpacity,
          zeroBaseline,
          markEncodingOf(layer.markStyle, {
            lineVariant: layer.lineVariant,
            lineStyle: settings.lineStyle,
            percent: layers.length === 1 && cellContext.stackPercent,
          }),
          { range: axisRangeOf(valueField), start: valueAxisStartOf(valueField) },
        );
        const dotLabels = drawsDots && dotLabelMark({
          rows,
          labels: settings.labels,
          valueColumn: resolveMeasureAlias(valueField),
          valueAxis: barOrientation === 'barX' ? 'x' : 'y',
          other: categoryColumnName ?? (() => categories[0]),
          radius: sizeField ? undefined : settings.manualSize,
          hollow: !!cellContext.shapeField || resolveManualShapeOption(cellContext.manualShape) !== MANUAL_NO_SHAPE,
          colorScale: sharedDomains.colorScale,
          colorField,
          manualColor: settings.manualColor,
        });
        return dotLabels ? { ...chart, marks: [...(chart.marks ?? []), dotLabels] } : chart;
      });
      if (layers.length === 1) return charts[0];

      const valueColumn = resolveMeasureAlias(valueField);
      return mergeLayers({
        layers: charts,
        valueAxis: barOrientation === 'barX' ? 'x' : 'y',
        valueColumn,
        valueDomain: sharedDomains.measure[valueColumn] ?? [0, 1],
      });
    };

    // Create a subplot per series
    for (let s = 0; s < Math.max(1, seriesFields.length); s++) {
      const f = seriesFields[s] || orientedFields.find((ff) => ff.type === 'measure')!;
      const isMeasure = f.type === 'measure';
      let options: Plot.PlotOptions;
      let title: string;
      
      if (isMeasure) {
        const zeroBaseline = valueAxisStartOf(f) !== 'fit';
        const layers = isMeasureValuesField(f) ? barLayoutLayers(cellContext, f) : [];
        options = layers.length > 1 || layers[0]?.override || (labelCfg && layers[0]?.markStyle === 'dot')
          ? buildLayeredBarOptions(f, layers, zeroBaseline)
          : buildMeasureBarOptions(
              normalizedCellData,
              f,
              barOrientation,
              categoryColumnName,
              categories,
              colorField,
              colorColumnName,
              sharedDomains,
              bandPadding,
              labelCfg,
              manualColor,
              tooltipFields,
              allFacetFields,
              categoryField,
              categoryTickFormat,
              markStyle,
              sizeField,
              sizeRange,
              manualSize,
              areaFillOpacity,
              zeroBaseline,
              markEncodingOf(markStyle),
              { range: axisRangeOf(f), start: valueAxisStartOf(f) },
            );
        title = resolveMeasureAlias(f);
      } else {
        const useBoxPlot = cellContext.distributionVariant === 'box-plot';
        options = useBoxPlot
          ? buildBoxPlotOptions(
              normalizedCellData,
              f,
              barOrientation,
              categoryAxis,
              categoryColumnName,
              categories,
              sharedDomains,
              cellContext,
              categoryField,
            )
          : buildTickStripOptions(
              normalizedCellData,
              f,
              barOrientation,
              categoryColumnName,
              categories,
              colorField,
              colorColumnName,
              sharedDomains,
              bandPadding,
              manualColor,
              cellContext.tooltipFields,
              allFacetFields,
              categoryField,
              cellContext.distributionVariant === 'beeswarm' ? { radius: manualSize } : undefined,
            );
        title = getResultColumnName(f);
      }
      // The band domain has text for dates; the filter needs the values themselves.
      declareCategoryAxis(
        options,
        categoryAxis,
        categoryField,
        cellCategoryDomain ?? [],
        orientedFields.filter((field) => field.type === 'measure').map((field) => field.id),
        categoryColumnName ? columnHasTimes(allRows, categoryColumnName) : undefined,
      );
      
      plots.push({
        id: `series-${s}`,
        title,
        options,
        position: {
          row: barOrientation === 'barY' ? s : 0,
          col: barOrientation === 'barX' ? s : 0,
        },
        xField: barOrientation === 'barX' ? f : (categoryField ?? undefined),
        yField: barOrientation === 'barY' ? f : (categoryField ?? undefined),
      });
    }
    
    return {
      plots,
      columns: baseColsPerFacet,
      rows: baseRowsPerFacet,
      columnSizes: Array.from({ length: baseColsPerFacet }, () => baseColWidth as any),
      rowSizes: Array.from({ length: baseRowsPerFacet }, () => baseRowHeight as any),
      minColumnSizes: categoryAxis === 'x'
        ? Array.from({ length: baseColsPerFacet }, () => minBandSize)
        : undefined,
      minRowSizes: categoryAxis === 'y'
        ? Array.from({ length: baseRowsPerFacet }, () => minBandSize)
        : undefined,
    };
  };
}

function buildBoxPlotOptions(
  cellData: any[],
  dimensionField: Field,
  barOrientation: 'barX' | 'barY',
  categoryAxis: 'x' | 'y',
  categoryColumnName: string | undefined,
  categories: any[],
  sharedDomains: SharedDomains,
  cellContext: any,
  categoryField?: Field | null,
): Plot.PlotOptions {
  const dimCol = getResultColumnName(dimensionField);
  const dimensionLabel = getFieldDisplayName(dimensionField);
  const categoryLabel = categoryField ? getFieldDisplayName(categoryField) : (categoryColumnName || ' ');
  const axisDomain = sharedDomains.numeric?.[dimCol] as [number, number] | [Date, Date] | undefined;

  return boxPlot(
    {
      ...cellContext,
      queryResult: { columns: [], rows: cellData, row_count: cellData.length } as any,
      categoryAxisDescriptor: categoryColumnName
        ? {
            axis: categoryAxis,
            columnName: categoryColumnName,
            domain: categories,
          }
        : undefined,
    },
    barOrientation === 'barX' ? 'x' : 'y',
    dimCol,
    categoryColumnName,
    {
      dimension: dimensionLabel,
      category: categoryLabel,
    },
    axisDomain,
    sharedDomains.colorScale,
  );
}

// ---------- Measure Bar Chart Builder ---------------------------------------

function buildMeasureBarOptions(
  cellData: any[],
  measureField: Field,
  barOrientation: 'barX' | 'barY',
  categoryColumnName: string | undefined,
  categories: any[],
  colorField: Field | null | undefined,
  colorColumnName: string | undefined,
  sharedDomains: SharedDomains,
  bandPadding: number | undefined,
  labelCfg: LabelConfig | undefined,
  manualColor: string | undefined,
  tooltipFields: Field[] | undefined,
  facetFields?: Field[],
  categoryField?: Field | null,
  categoryTickFormat?: (d: any) => string,
  markStyle: BarLayoutMarkStyle = 'bar',
  sizeField?: Field,
  sizeRange?: [number, number],
  manualSize?: number,
  areaFillOpacity?: number,
  zeroBaseline: boolean = true,
  markEncoding: MarkEncoding = {},
  valueAxis?: Pick<ValueAxisInfo, 'range' | 'start'>,
): Plot.PlotOptions {
  const measureName = resolveMeasureAlias(measureField);
  const valueDomain = (sharedDomains.measure as any)[measureName] || [0, 1];
  
  // Use the global band padding computed from size field
  const dynamicPadding = bandPadding ?? BAND_PADDING;

  // Don't use valueDomainOverride for stacked bars (no category but has color)
  // Let buildBarOptions calculate the correct stacked domain
  const useStackedDomain = !categoryColumnName && colorColumnName;

  // Note: Sorting is handled globally in generateFacetedGrid (before cell generation)
  // so all facets share the same category order.
  const sortedCategories = categories;

  // Use barCore.buildBarOptions()
  const options = buildBarOptions({
    data: cellData,
    measureName,
    orientation: barOrientation === 'barX' ? 'horizontal' : 'vertical',
    categoryColumn: categoryColumnName,
    categoryField: categoryField ?? undefined,
    categoryTickFormat,
    categoriesDomain: sortedCategories,
    colorColumn: colorColumnName,
    colorField: colorField ?? undefined,
    colorScale: sharedDomains.colorScale,
    bandPadding: dynamicPadding,
    zeroBaseline,
    valueAxis: { fieldId: measureField.id, ...valueAxis },
    valueDomainOverride: useStackedDomain ? undefined : (valueDomain as [number, number]),
    tooltipFields: tooltipFields,
    // When there's no color field, use the global/manual bar color for fill
    manualColor: colorField ? undefined : manualColor,
    facetFields: facetFields,
    measureField: measureField,
    markStyle,
    sizeField,
    sizeRange,
    manualSize,
    ...markEncoding,
    areaFillOpacity,
    labels: {
      measure: getFieldDisplayName(measureField),
      category: categoryField ? getFieldDisplayName(categoryField) : undefined,
    },
  });
  
  // Add labels if configured
  if (labelCfg) {
    addBarLabels(options, cellData, measureName, barOrientation, categoryColumnName, colorColumnName, labelCfg, sharedDomains.colorScale, markStyleOf(measureField, markStyle), markEncoding.line?.lineStyle?.field, markEncoding.percent);
  }
  
  return options;
}

function addBarLabels(
  options: Plot.PlotOptions,
  cellData: any[],
  measureName: string,
  barOrientation: 'barX' | 'barY',
  categoryColumnName: string | undefined,
  colorColumnName: string | undefined,
  labelCfg: LabelConfig,
  colorScale: SharedDomains['colorScale'],
  markStyle: BarLayoutMarkStyle,
  lineStyleField?: Field,
  percent?: boolean,
): void {
  // Without a category the single bar sits on a blank band; give the labels that category.
  const labelCategoryColumn = categoryColumnName ?? SINGLE_CATEGORY_COLUMN;
  const rows = categoryColumnName ? cellData : cellData.map((row) => ({ ...row, [labelCategoryColumn]: ' ' }));
  let labelData = rows;
  const orientation = barOrientation === 'barX' ? 'horizontal' : 'vertical';
  
  // With color (stacked bars) the labels use the raw rows: Plot.stackY will handle the stacking.
  const seriesColumn = colorColumnName
    ?? (markStyle === 'area' && lineStyleField ? getResultColumnName(lineStyleField) : undefined);
  const sharesShown = Boolean(percent) && stacksRows(markStyle);
  if (seriesColumn && (markStyle === 'area' || sharesShown)) {
    // The dots of an area are already in stack order, which includes the line
    // style; the rows of 100% charts have the shares.
    labelData = (options as any).__customTooltip.data;
    if (!categoryColumnName) labelData = labelData.map((row) => ({ ...row, [labelCategoryColumn]: ' ' }));
  } else if (!seriesColumn && stacksRows(markStyle)) {
    // Without color, one label per category shows its total
    const aggregatedMap = new Map<string, any>();
    for (const row of rows) {
      const key = String(row[labelCategoryColumn]);
      if (!aggregatedMap.has(key)) {
        aggregatedMap.set(key, {
          [measureName]: 0,
          [labelCategoryColumn]: row[labelCategoryColumn]
        });
      }
      const existing = aggregatedMap.get(key);
      const val = row[measureName];
      if (typeof val === 'number' && isFinite(val)) {
        existing[measureName] += val;
      }
    }
    labelData = Array.from(aggregatedMap.values());
  }
  
  // Bars and areas are stacked whenever we have a color field; labels of dots
  // and lines sit at the row's own value.
  const isStacked = !!seriesColumn && stacksRows(markStyle);
  
  const labelConfig: LabelRenderConfig = {
    data: labelData,
    xColumn: orientation === 'vertical' ? labelCategoryColumn : measureName,
    yColumn: orientation === 'vertical' ? measureName : labelCategoryColumn,
    labelFields: labelCfg.labelFields as any[],
    labelsEnabled: labelCfg.labelsEnabled,
    samplingStrategy: labelCfg.samplingStrategy,
    samplingThreshold: labelCfg.samplingThreshold,
    sampleEvery: labelCfg.sampleEvery,
    fontSize: labelCfg.fontSize,
    percentColumns: labelCfg.percentColumns,
    chartType: 'bar',
    orientation,
    colorColumn: seriesColumn,
    isStacked: isStacked,
    // Stack labels in the bars' segment order, or they land on the wrong segments.
    stackOrder: colorColumnName ? createStackOrder(colorScale, colorColumnName) : undefined,
  };
  
  const prepared = prepareLabelData(labelConfig);
  const mark = createLegacyLabelMark(
    prepared,
    labelConfig,
    sharesShown && orientation === 'horizontal' ? SHARE_COLUMN : labelConfig.xColumn,
    sharesShown && orientation === 'vertical' ? SHARE_COLUMN : labelConfig.yColumn,
  );
  if (mark) {
    (options.marks = options.marks || []).push(mark as any);
  }
}

// ---------- Tick Strip Builder ----------------------------------------------

function buildTickStripOptions(
  cellData: any[],
  dimensionField: Field,
  barOrientation: 'barX' | 'barY',
  categoryColumnName: string | undefined,
  categories: any[],
  colorField: Field | null | undefined,
  colorColumnName: string | undefined,
  sharedDomains: SharedDomains,
  bandPadding: number | undefined,
  manualColor: string | undefined,
  tooltipFields: Field[] | undefined,
  facetFields?: Field[],
  categoryField?: Field | null,
  /** Draw a beeswarm instead of ticks. */
  swarm?: { radius?: number },
): Plot.PlotOptions {
  const dimCol = getResultColumnName(dimensionField);
  const dimensionLabel = getFieldDisplayName(dimensionField);
  const categoryLabel = categoryField ? getFieldDisplayName(categoryField) : (categoryColumnName || ' ');
  
  // Use shared domain from sharedDomains.numeric for consistent scales across facets
  // Fall back to computing from cell data only if no shared domain exists
  let axisDomain: [number, number] | [Date, Date] | undefined = 
    sharedDomains.numeric?.[dimCol] as [number, number] | [Date, Date] | undefined;
  
  if (!axisDomain) {
    axisDomain = computeAxisDomainFromData(cellData, dimCol);
  }
  
  // Use color field if present, otherwise use manual color or default
  const tickStroke = colorColumnName || manualColor || DEFAULT_CHART_COLOR;
  
  let options: Plot.PlotOptions;
  
  // Tick marks with hover dots, or the dots of a beeswarm. These use the whole
  // band, as the size sets their radius and not the thickness of the ticks.
  const category = categoryColumnName || (() => categories[0]);
  const padding = swarm ? BAND_PADDING : bandPadding;
  const marksOf = (tick: typeof Plot.tickX | typeof Plot.tickY, tickConfig: any, hoverDotConfig: any): Plot.Markish[] => swarm
    ? [swarmDots(cellData, {
        orientation: barOrientation === 'barX' ? 'x' : 'y',
        value: dimCol,
        category,
        fill: tickStroke,
        radius: swarm.radius,
      })]
    : [tick(cellData, tickConfig), Plot.dot(cellData, hoverDotConfig)];
  const isTimeDomain = axisDomain?.[0] instanceof Date;

  if (barOrientation === 'barX') {
    const tickConfig = { x: dimCol, y: category, stroke: tickStroke, strokeWidth: 1.5 };
    const hoverDotConfig = { x: dimCol, y: category, r: 6, fill: 'transparent', stroke: 'transparent', strokeWidth: 0 };
    options = {
      x: axisDomain 
        ? {
            label: dimensionLabel,
            domainKey: dimCol,
            domain: axisDomain,
            nice: false,
            grid: true,
            ...(isTimeDomain ? { type: 'utc' as any, tickFormat: formatDateAxisTick } : {}),
          } as any
        : { label: dimensionLabel, domainKey: dimCol, grid: true } as any,
      y: { label: categoryLabel, type: 'band', domain: categories, padding } as any,
      marks: marksOf(Plot.tickX, tickConfig, hoverDotConfig)
    };
  } else {
    const tickConfig = { y: dimCol, x: category, stroke: tickStroke, strokeWidth: 1.5 };
    const hoverDotConfig = { y: dimCol, x: category, r: 6, fill: 'transparent', stroke: 'transparent', strokeWidth: 0 };
    options = {
      y: axisDomain 
        ? {
            label: dimensionLabel,
            domainKey: dimCol,
            domain: axisDomain,
            nice: false,
            grid: true,
            ...(isTimeDomain ? { type: 'utc' as any, tickFormat: formatDateAxisTick } : {}),
          } as any
        : { label: dimensionLabel, domainKey: dimCol, grid: true } as any,
      x: { label: categoryLabel, type: 'band', domain: categories, padding } as any,
      marks: marksOf(Plot.tickY, tickConfig, hoverDotConfig)
    };
  }
  
  // Add color scale configuration if color field is present
  if (colorColumnName && sharedDomains.colorScale) {
    addColorScaleConfig(options, colorField, sharedDomains);
  }
  
  // Add custom tooltip configuration
  addTickStripTooltip(options, cellData, dimCol, categoryColumnName, colorField, tooltipFields, facetFields, dimensionField, categoryField);
  
  return options;
}

function computeAxisDomainFromData(
  cellData: any[],
  dimCol: string
): [number, number] | [Date, Date] | undefined {
  const isNumericOrDate = (v: any) =>
    (typeof v === 'number' && Number.isFinite(v)) ||
    v instanceof Date ||
    (typeof v === 'string' && parseDateTimeText(v) !== null);
  
  const values = cellData
    .map((row: any) => row[dimCol])
    .filter((v: any) => isNumericOrDate(v));
  
  if (values.length === 0) return undefined;
  
  const sample = values[0];
  if (typeof sample === 'number') {
    const nums = values as number[];
    return minMax(nums);
  } else {
    const toDate = (v: any) => (v instanceof Date ? v : parseDateTimeText(v)!);
    const dates = values.map(toDate);
    const [minTs, maxTs] = minMax(dates.map((d: Date) => d.getTime()));
    return [new Date(minTs), new Date(maxTs)];
  }
}

function addColorScaleConfig(
  options: Plot.PlotOptions,
  colorField: Field | null | undefined,
  sharedDomains: SharedDomains
): void {
  const colorScale = sharedDomains.colorScale;
  if (!colorScale) return;
  
  const colorConfig = colorScale.kind === 'continuous'
    ? {
        type: 'linear' as const,
        domain: colorScale.domain as [number, number],
        range: colorScale.range,
        clamp: true,
        label: colorField?.columnName,
      }
    : {
        type: 'ordinal' as const,
        domain: colorScale.domain as any[],
        range: colorScale.range,
        label: colorField?.columnName,
      };
  (options as any).color = colorConfig;
}

function addTickStripTooltip(
  options: Plot.PlotOptions,
  cellData: any[],
  dimCol: string,
  categoryColumnName: string | undefined,
  colorField: Field | null | undefined,
  tooltipFields: Field[] | undefined,
  facetFields?: Field[],
  dimensionField?: Field,
  categoryField?: Field | null
): void {
  const mainFields: { label: string; column: string; sourceField?: Field }[] = [
    { label: dimCol, column: dimCol, sourceField: dimensionField },
  ];
  if (categoryColumnName) {
    mainFields.push({
      label: categoryColumnName,
      column: categoryColumnName,
      sourceField: categoryField ?? undefined,
    });
  }
  (options as any).__customTooltip = {
    enabled: true,
    data: cellData,
    getFields: createTooltipFieldsGetter(
      mainFields,
      colorField || undefined,
      undefined, // No size field for tick strips
      tooltipFields,
      undefined, // No excludeColumns
      facetFields
    )
  };
}

