// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { BAND_PADDING, BAR_STEP_PX, histogramBarStepPx, MIN_BAND_TRACKS } from '../../config/chartLayoutConfig';
import { Field } from '../../types';
import { getFieldColumnName } from '../helpers/fields';
import { ChartGenerationContext, PlotResult } from '../types';
import { uniqueValuesForField, detectBarChartConfiguration, rowsWithValueToDraw } from './facetUtils';
import { FacetPlan } from './facetPlanner';
import { SharedDomains } from './facetDomains';
import { buildLabelConfig, buildCartesianPlotsConfig } from '../utils/configBuilder';
import { coordinateFacetedGrid, CellGenerator, CellResult, FacetCellContext } from './facetCoordinator';
import { computeBandPaddingFromSizeField } from '../chartTypes/barCore';
import { categoryOrderOf, sortCategoriesByMeasure } from '../utils/categoryOrder';
import { fillEmptyBins } from '../utils/binCategories';
import { cellNoteMark } from '../utils/cellNote';
import { formatBin } from '../../utils/binningUtils';
import { keepsZero, resolveBarLayoutMarkStyle, stacksRows } from '../helpers/chartTypeResolver';
import { createBarCellGenerator } from './barFacetGenerator';
import { generateCartesianPlots } from '../grid/coreGridGenerator';
import { cellChartTypeInputsOf, drawsBarCells } from '../grid/cellChartType';
import { eventLayerForFacetCell } from '../layers/eventLayerMarks';
import { buildCdfOptions } from '../chartTypes/cdfChart';
import { buildDensityOptions } from '../chartTypes/densityChart';
import { getDensityFieldsOnX } from '../../utils/densityUtils';
import { getResultColumnName, getFieldDisplayName } from '../../utils/fieldUtils';
import { planFacets } from './facetPlanner';
import { buildCategoryTickFormatter } from '../utils/categoryTickFormatter';
import { resolveContextColorChannel } from '../utils/colorSchemeUtils';
import { createValueAxisStartLookup } from '../utils/fieldOverrides';

/**
 * Chart-specific configuration derived from context and facet plan.
 * This bridges the gap between the simplified FacetPlan and chart-type-specific rendering needs.
 */
interface ChartConfig {
  categoryAxis: 'x' | 'y' | null;
  categoryField: Field | null;
  barOrientation: 'barX' | 'barY' | null;
  sharedCategoryDomain: any[] | null;
  effectiveRowFacetFields: Field[];
  effectiveColFacetFields: Field[];
}

/**
 * Determine chart-specific configuration from context.
 * Uses shared bar detection logic to ensure consistency with validation.
 */
function deriveChartConfig(
  context: ChartGenerationContext,
  plan: FacetPlan
): ChartConfig {
  const { xFields, yFields, queryResult } = context;
  const { rowFacetFields, colFacetFields } = plan;

  // Use shared detection logic for bar/tick strip charts
  const detection = detectBarChartConfiguration(xFields, yFields);
  const { barOrientation, categoryAxis, categoryField } = detection;

  let sharedCategoryDomain: any[] | null = null;

  // If we have a category axis, compute the shared domain
  if (categoryAxis) {
    if (categoryField) {
      // Only categories with a value to draw get a slot.
      sharedCategoryDomain = uniqueValuesForField(
        rowsWithValueToDraw(queryResult.rows, xFields, yFields),
        categoryField,
        context.categoryOrders,
      );
    } else {
      // Fallback single category when none present
      sharedCategoryDomain = [' '];
    }
  }

  // Effective facet fields exclude the one used for category axis
  const categoryFieldId = categoryField?.id;
  const effectiveRowFacetFields = rowFacetFields.filter((f) => f.id !== categoryFieldId);
  const effectiveColFacetFields = colFacetFields.filter((f) => f.id !== categoryFieldId);

  return {
    categoryAxis,
    categoryField,
    barOrientation,
    sharedCategoryDomain,
    effectiveRowFacetFields,
    effectiveColFacetFields,
  };
}

/** Number of different combinations of values the fields have; 1 without fields. */
function countCombinations(rows: any[], fields: Field[]): number {
  if (fields.length === 0) return 1;
  const columns = fields.map(getFieldColumnName);
  return new Set(rows.map((row) => JSON.stringify(columns.map((column) => row[column])))).size;
}

/**
 * Facet planner: If there are discrete fields present, facet the base chart by up to 2 fields
 * (first → rows, second → columns). For each facet combination, we regenerate the base chart
 * on the filtered subset. Discrete fields do not directly influence base chart type, except
 * for bar charts where a category axis can be injected if needed (see below).
 */
export function generateFacetedGrid(context: ChartGenerationContext, plan: FacetPlan): PlotResult {
  const { xFields, yFields, sizeField, manualSize } = context;
  const color = resolveContextColorChannel(context);
  const colorField = color.field ?? undefined;
  const manualColor = color.manual || undefined;
    
    // Derive chart-specific configuration from the simplified plan
    const chartConfig = deriveChartConfig(context, plan);
    const {
      categoryAxis,
      categoryField,
      barOrientation,
      sharedCategoryDomain,
      effectiveRowFacetFields,
      effectiveColFacetFields,
    } = chartConfig;
    
  // BAR path: Use coordinator with bar cell generator
  // Skip this path when Gantt is explicitly selected
  if (context.globalChartType !== 'gantt' && barOrientation && categoryAxis) {
    // Compute global band padding from size field if provided (applied to all facets)
    const globalBandPadding = computeBandPaddingFromSizeField(context.queryResult.rows, sizeField, {
      manualSize,
    }) ?? BAND_PADDING;
    
    // Get label configuration
    const labelCfg = buildLabelConfig(context);
    
    // "Sort by value" uses the full dataset, so all facets share one order.
    const orientedFields = barOrientation === 'barX' ? xFields : yFields;
    const sortedCategoryDomain = categoryField
      ? sortCategoriesByMeasure(
          sharedCategoryDomain || [],
          context.queryResult.rows,
          getFieldColumnName(categoryField),
          orientedFields.filter(f => f.type === 'measure'),
        )
      : sharedCategoryDomain || [];

    // Bins stand for ranges of a scale only as long as they are in its order.
    const binWidth = categoryField?.binWidth;
    const bins = categoryField && binWidth !== undefined
      && sortedCategoryDomain === sharedCategoryDomain
      && categoryOrderOf(context.categoryOrders, categoryField)?.mode !== 'manual'
      ? fillEmptyBins(sortedCategoryDomain, binWidth)
      : undefined;
    
    // Create tick formatter based on available pixels
    const formatCategory = buildCategoryTickFormatter(
      categoryAxis,
      undefined,
      categoryAxis === 'x' ? context.xAxisTickHeightPx : context.yAxisTickWidthPx
    );
    const tickFormat = binWidth !== undefined
      ? (value: unknown) => formatBin(value, binWidth) ?? formatCategory(value)
      : formatCategory;

    const markStyle = resolveBarLayoutMarkStyle(context.globalChartType, context.lineVariant);
    const facetsAlongBins = categoryAxis === 'x' ? effectiveColFacetFields : effectiveRowFacetFields;
    const barStepPx = bins?.complete
      ? histogramBarStepPx(categoryAxis, bins.categories.length * countCombinations(context.queryResult.rows, facetsAlongBins))
      : undefined;

    // Create a specialized cell generator for multi-measure bar charts
    const barCellGen = createBarCellGenerator(
      xFields,
      yFields,
      barOrientation,
      categoryAxis,
      categoryField,
      colorField,
      globalBandPadding,
      labelCfg,
      manualColor,
      context.tooltipFields,
      tickFormat,
      markStyle,
      sizeField,
      context.sizeRange,
      manualSize,
      context.areaFillOpacity,
      barStepPx,
    );
    
    const valueAxisStartOf = createValueAxisStartLookup(context);

    // Use the coordinator for chart-type-agnostic faceting
    const result = coordinateFacetedGrid({
      context,
      plan: { rowFacetFields: effectiveRowFacetFields, colFacetFields: effectiveColFacetFields },
      cellGenerator: barCellGen,
      categoryField,
      sharedCategoryDomain: bins?.categories ?? sortedCategoryDomain,
      compactCategoryAxis: categoryAxis,
      completeBins: bins?.complete,
      // Rows sharing a category stack by color, or without one (e.g. one row per
      // tooltip dimension value).
      stacked: stacksRows(markStyle),
      fitsData: (field) => valueAxisStartOf(field) === 'fit' && !keepsZero(markStyle, context.lineVariant),
    });
    const [firstPlot] = result.plots;
    if (bins && bins.omitted > 0 && firstPlot) {
      firstPlot.options = {
        ...firstPlot.options,
        marks: [
          ...(firstPlot.options.marks ?? []),
          cellNoteMark(
            `${bins.omitted.toLocaleString('en-US')} empty bins not shown`,
            'There are too many bins without rows. Choose a wider bin width, or filter out the outliers.',
            0,
            // Away from the start of the bars.
            barOrientation === 'barY' ? 'top-left' : 'bottom-right',
          ),
        ],
      };
    }
    return result;
  }
  
  // GENERIC PATH (scatter, line, etc.): Use coordinator with direct cartesian cell generator
  // This path is simpler than bar because there's no category axis complexity.
  // All discrete dimensions are used for faceting, continuous dimensions/measures go on X/Y axes.
  
  // Build candidates: only continuous dimensions and measures (discrete already used for faceting)
  // EXCEPTION: For Gantt charts, include discrete dimensions only on the category axis
  const isGanttSelected = context.globalChartType === 'gantt';
  const xHasContinuous = xFields.some(f => f.flavour === 'continuous');
  const yHasContinuous = yFields.some(f => f.flavour === 'continuous');
  const ganttCategoryAxis: 'x' | 'y' | null = isGanttSelected
    ? (xHasContinuous && !yHasContinuous ? 'y' : (!xHasContinuous && yHasContinuous ? 'x' : 'y'))
    : null;
  const ganttCategoryFieldId = ganttCategoryAxis === 'x'
    ? [...xFields].reverse().find((f) => f.type === 'dimension' && f.flavour === 'discrete')?.id
    : ganttCategoryAxis === 'y'
      ? [...yFields].reverse().find((f) => f.type === 'dimension' && f.flavour === 'discrete')?.id
      : undefined;
  // Discrete measures are excluded here too: they already went to faceting above.
  const xCandidates = xFields.filter(f => 
    f.flavour === 'continuous' ||
    (ganttCategoryAxis === 'x' && f.id === ganttCategoryFieldId)
  );
  const yCandidates = yFields.filter(f => 
    f.flavour === 'continuous' ||
    (ganttCategoryAxis === 'y' && f.id === ganttCategoryFieldId)
  );
  
  // Create a cell generator that directly calls generateCartesianPlots
  const cartesianCellGenerator: CellGenerator = (
    cellData: any[],
    cellContext: ChartGenerationContext,
    sharedDomains: SharedDomains,
    _facetPosition: { row: number; col: number },
    facetCellContext?: FacetCellContext
  ): CellResult => {
    // Combine row and column facet fields for tooltip display
    const facetFields = facetCellContext 
      ? [...facetCellContext.rowFacetFields, ...facetCellContext.colFacetFields]
      : [];
    
    // Build config using the factory function - much cleaner!
    const config = buildCartesianPlotsConfig(context, {
      data: cellData,
      sharedDomains,
      xCandidates,
      yCandidates,
      facetFields,
      eventLayer: eventLayerForFacetCell(context.eventLayer, facetCellContext),
    });
    
    const plots = generateCartesianPlots(config);
    
    // For Gantt charts, compute proper row/column sizes based on category count
    // This ensures facets maintain consistent height even when empty (no data in zoom range)
    // Note: Timeline axis uses 'fr' to fill available space - zoom is handled by domain, not by size
    let rowSizes: Array<number | 'fr'> | undefined;
    let columnSizes: Array<number | 'fr'> | undefined;
    
    if (isGanttSelected && ganttCategoryAxis) {
      // Get the Gantt category field
      const ganttCategoryField = ganttCategoryAxis === 'y'
        ? yCandidates.find(f => f.type === 'dimension' && f.flavour === 'discrete')
        : xCandidates.find(f => f.type === 'dimension' && f.flavour === 'discrete');
      
      if (ganttCategoryField) {
        const categoryColumnName = getFieldColumnName(ganttCategoryField);
        // Use shared categorical domain (from FULL data) to ensure consistent sizing across all facets
        const categories = sharedDomains.categorical?.[categoryColumnName] || [];
        const categoryCount = Math.max(MIN_BAND_TRACKS, categories.length);
        const thicknessScale = cellContext.bandThicknessScale ?? 1;
        const categoryAxisSize = categoryCount * BAR_STEP_PX * thicknessScale;
        
        if (ganttCategoryAxis === 'y') {
          // Horizontal Gantt: categories on Y axis, so set row height
          // Timeline axis (X) uses 'fr' - zoom is handled by the domain, not physical size
          rowSizes = Array.from({ length: yCandidates.length || 1 }, () => categoryAxisSize);
        } else {
          // Vertical Gantt: categories on X axis, so set column width
          // Timeline axis (Y) uses 'fr' - zoom is handled by the domain, not physical size
          columnSizes = Array.from({ length: xCandidates.length || 1 }, () => categoryAxisSize);
        }
      }
    }
    
    return {
      plots: plots.map(p => ({
        id: p.id,
        title: p.title,
        options: p.options,
        position: p.position,
        xField: p.xField,
        yField: p.yField,
      })),
      columns: xCandidates.length || 1,
      rows: yCandidates.length || 1,
      columnSizes,
      rowSizes,
    };
  };
  
  // For Gantt charts, identify the category field for shared domain computation
  const ganttCategoryField = isGanttSelected && ganttCategoryAxis
    ? (ganttCategoryAxis === 'y'
        ? yCandidates.find(f => f.type === 'dimension' && f.flavour === 'discrete')
        : xCandidates.find(f => f.type === 'dimension' && f.flavour === 'discrete'))
    : null;
  
  // Compute shared category domain for Gantt from FULL dataset (all facets)
  const ganttSharedCategoryDomain = ganttCategoryField
    ? uniqueValuesForField(context.queryResult.rows, ganttCategoryField, context.categoryOrders)
    : undefined;
  
  const valueAxisStartOf = createValueAxisStartLookup(context);

  // Use the coordinator for faceting
  return coordinateFacetedGrid({
    context,
    plan: { rowFacetFields: effectiveRowFacetFields, colFacetFields: effectiveColFacetFields },
    cellGenerator: cartesianCellGenerator,
    categoryField: ganttCategoryField || undefined,
    sharedCategoryDomain: ganttSharedCategoryDomain,
    stacked: drawsBarCells(cellChartTypeInputsOf(context), xCandidates, yCandidates) || undefined,
    fitsData: (field) => valueAxisStartOf(field) === 'fit',
  });
}

/**
 * Shared small-multiples grid builder for grid-level chart types whose layout
 * is "one cell per X field, optionally faceted by discrete dimensions"
 * (currently CDF and density).
 *
 * - When `hasContent` is false, returns an empty single-cell grid.
 * - When discrete facet fields are present, delegates to `coordinateFacetedGrid`.
 * - Otherwise runs the cell generator once on the full dataset and wraps the
 *   resulting per-field columns in a single-row grid.
 */
function createSmallMultiplesGrid(
  context: ChartGenerationContext,
  cellGenerator: CellGenerator,
  hasContent: boolean,
): PlotResult {
  if (!hasContent) {
    return {
      library: 'observable-plot',
      plots: [],
      layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
    };
  }

  const facetPlan = planFacets(context);
  const hasFacets =
    !!facetPlan &&
    ((facetPlan.rowFacetFields?.length || 0) > 0 ||
      (facetPlan.colFacetFields?.length || 0) > 0);

  if (hasFacets && facetPlan) {
    return coordinateFacetedGrid({ context, plan: facetPlan, cellGenerator });
  }

  // No faceting — run the cell generator directly on the full dataset.
  const result = cellGenerator(
    context.queryResult.rows,
    context,
    { measure: {}, numeric: {}, categorical: {} },
    { row: 0, col: 0 },
  );

  return {
    library: 'observable-plot',
    plots: result.plots,
    layout: {
      type: 'grid',
      columns: result.columns,
      rows: 1,
      columnSizes: Array(result.columns).fill('fr' as const),
      rowSizes: ['fr' as const],
    },
  };
}

/**
 * Create a CellGenerator that produces CDF charts for each continuous measure
 * on the X-axis.  Each measure becomes a column in a single-row grid.
 */
function createCdfCellGenerator(
  context: ChartGenerationContext,
): CellGenerator {
  const cdfMeasures = context.xFields.filter(
    f => f.type === 'measure' && f.flavour === 'continuous',
  );

  return (
    cellData: any[],
    _cellContext: ChartGenerationContext,
    _sharedDomains: SharedDomains,
    _facetPosition: { row: number; col: number },
    facetCellContext?: FacetCellContext,
  ): CellResult => {
    const facetFields = facetCellContext
      ? [...facetCellContext.rowFacetFields, ...facetCellContext.colFacetFields]
      : [];

    const plots = cdfMeasures.map((measure, idx) => ({
      id: `cdf-${measure.columnName}`,
      title: getFieldDisplayName(measure, context.fieldAliasLookup),
      options: buildCdfOptions({
        data: cellData,
        valueColumn: measure.columnName,
        valueLabel: getFieldDisplayName(measure, context.fieldAliasLookup),
        color: resolveContextColorChannel(context),
        manualSize: context.manualSize,
        tooltipFields: context.tooltipFields,
        facetFields,
        colorScaleInfo: _sharedDomains.colorScale,
      }),
      position: { row: 0, col: idx },
    }));

    return {
      plots,
      columns: cdfMeasures.length,
      rows: 1,
    };
  };
}

/**
 * Generate CDF chart(s), optionally faceted by discrete dimensions.
 * Integrates into the standard faceting pipeline via a CDF CellGenerator.
 */
export function generateCdfGrid(context: ChartGenerationContext): PlotResult {
  const cdfMeasures = context.xFields.filter(
    f => f.type === 'measure' && f.flavour === 'continuous',
  );

  return createSmallMultiplesGrid(
    context,
    createCdfCellGenerator(context),
    cdfMeasures.length > 0,
  );
}

/**
 * Create a CellGenerator that produces density (KDE) charts for each continuous
 * field on the X-axis. Each field becomes a column in a single-row grid.
 */
function createDensityCellGenerator(
  context: ChartGenerationContext,
): CellGenerator {
  const densityFields = getDensityFieldsOnX(context.xFields);

  return (
    cellData: any[],
    _cellContext: ChartGenerationContext,
    _sharedDomains: SharedDomains,
    _facetPosition: { row: number; col: number },
    facetCellContext?: FacetCellContext,
  ): CellResult => {
    const plots = densityFields.map((field, idx) => {
      const valueColumn = getResultColumnName(field);
      const xDomain = _sharedDomains.numeric[valueColumn];
      return {
        id: `density-${field.columnName}`,
        title: getFieldDisplayName(field, context.fieldAliasLookup),
        options: buildDensityOptions({
          data: cellData,
          valueColumn,
          valueLabel: getFieldDisplayName(field, context.fieldAliasLookup),
          color: resolveContextColorChannel(context),
          densityParams: context.densityParams,
          colorScaleInfo: _sharedDomains.colorScale,
          xDomain: xDomain && [Number(xDomain[0]), Number(xDomain[1])],
        }),
        position: { row: 0, col: idx },
      };
    });

    return {
      plots,
      columns: densityFields.length,
      rows: 1,
    };
  };
}

/**
 * Generate density chart(s), optionally faceted by discrete dimensions.
 */
export function generateDensityGrid(context: ChartGenerationContext): PlotResult {
  const densityFields = getDensityFieldsOnX(context.xFields);

  return createSmallMultiplesGrid(
    context,
    createDensityCellGenerator(context),
    densityFields.length > 0,
  );
}

