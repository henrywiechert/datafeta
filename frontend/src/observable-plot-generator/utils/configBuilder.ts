// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Utility functions for building configuration objects from ChartGenerationContext.
 * Centralizes the extraction of context properties into structured configs.
 */

import { Field } from '../../types';
import { ChartGenerationContext, CartesianPlotsConfig, LabelConfig, SharedDomains } from '../types';
import { getResultColumnName } from '../../utils/fieldUtils';
import { listMarkEncodingFields } from '../../utils/encodingFields';
import { computeSharedDomainsForFaceting } from '../faceting/facetDomains';
import { buildCategoryTickFormatter } from './categoryTickFormatter';
import { resolveContextColorChannel } from './colorSchemeUtils';
import { buildLineStyleEncoding } from './lineStyleUtils';
import { createValueAxisStartLookup } from './fieldOverrides';
import { cellChartTypeInputsOf, drawsBarCells, withMeasureLayersDomain } from '../grid/cellChartType';
import type { ChartTypeOverrides } from '../helpers/chartTypeResolver';
import type { EventLayerContext } from '../layers/types';

/**
 * Compute SharedDomains from ChartGenerationContext.
 * This is the single source of truth for domain computation, used by both
 * faceted and non-faceted chart generation paths.
 * 
 * If context already has sharedDomains set, returns those (respecting precomputed domains).
 * Otherwise, computes domains from the context's data and fields.
 * 
 * @param context - The chart generation context
 * @param options - Optional overrides for specific domain computation needs
 * @returns SharedDomains object with measure, numeric, categorical, and color domains
 */
export function computeSharedDomainsFromContext(
  context: ChartGenerationContext,
  options?: {
    /** Override xFields for domain computation (e.g., filtered candidates) */
    xFields?: Field[];
    /** Override yFields for domain computation */
    yFields?: Field[];
    /** Category field for bar charts */
    categoryField?: Field;
    /** Additional facet fields to exclude from domain computation */
    facetFields?: Field[];
    /** Chart type overrides the cells are drawn with */
    overrides?: ChartTypeOverrides;
  }
): SharedDomains {
  // If context already has fully computed sharedDomains, use them
  if (context.sharedDomains) {
    return context.sharedDomains;
  }

  // If context has partial domain overrides, use them as base
  const hasOverrides = context.sharedDomainsOverride?.measure || context.sharedDomainsOverride?.numeric;
  
  const xFields = options?.xFields ?? context.xFields;
  const yFields = options?.yFields ?? context.yFields;
  const categoryField = options?.categoryField;
  const facetFields = options?.facetFields ?? [];
  const color = resolveContextColorChannel(context);

  const valueAxisStartOf = createValueAxisStartLookup(context);

  // Use the comprehensive domain computation function
  const computed = withMeasureLayersDomain(computeSharedDomainsForFaceting(
    context.queryResult.rows,
    xFields,
    yFields,
    color.field ?? undefined,
    categoryField,
    facetFields,
    color.scheme || undefined,
    color.bias,
    color.reversed,
    context.measureValuesSourceFields,
    context.fieldOverrides,
    drawsBarCells(cellChartTypeInputsOf(context, options?.overrides), xFields, yFields) || undefined,
    color.categories,
    (field) => valueAxisStartOf(field) === 'fit',
    context.categoryOrders
  ), context.queryResult.rows, context, { categoryField, facetFields, overrides: options?.overrides });

  // Merge with any overrides from context
  if (hasOverrides) {
    return {
      measure: context.sharedDomainsOverride?.measure ?? computed.measure,
      numeric: context.sharedDomainsOverride?.numeric ?? computed.numeric,
      categorical: computed.categorical,
      colorScale: computed.colorScale,
    };
  }

  return computed;
}

/**
 * Build LabelConfig from ChartGenerationContext.
 * Consolidates label configuration extraction that was duplicated across multiple files.
 */
export function buildLabelConfig(context: ChartGenerationContext): LabelConfig | undefined {
  const {
    labelFields = [],
    labelsEnabled = false,
    labelSamplingStrategy = 'auto',
    labelSamplingThreshold = 300,
    labelSampleEvery = 1,
    labelFontSize = 10,
    queryResult,
  } = context as any;

  // A field can show labels while they are off for the sheet.
  const shownForField = Object.values(context.fieldOverrides ?? {}).some((override) => override.dataLabelMode === 'on');
  if (!labelsEnabled && !shownForField && (labelFields?.length || 0) === 0) {
    return undefined;
  }

  // Adapt measure label field columnNames to aggregated aliases present in result rows.
  const adaptedLabelFields = labelFields.map((f: Field) => {
    if (f.type === 'measure') {
      // If explicit aggregation present, use its result alias.
      if (f.aggregation) {
        return { ...f, columnName: getResultColumnName(f), originalColumnName: f.columnName } as any;
      }
      // If no aggregation, check if result rows carry a SUM alias for this column.
      const implicitAlias = `SUM(${f.columnName})`;
      if (queryResult?.rows?.length && Object.prototype.hasOwnProperty.call(queryResult.rows[0], implicitAlias)) {
        return { ...f, columnName: implicitAlias, originalColumnName: f.columnName } as any;
      }
      return { ...f };
    }
    return f;
  });

  return {
    labelFields: adaptedLabelFields,
    labelsEnabled,
    samplingStrategy: labelSamplingStrategy,
    samplingThreshold: labelSamplingThreshold,
    sampleEvery: labelSampleEvery,
    fontSize: labelFontSize,
    percentColumns: [...context.xFields, ...context.yFields]
      .filter((f) => f.valueFormat === 'percent')
      .map(getResultColumnName),
  };
}

/**
 * Options for building CartesianPlotsConfig from context.
 * Allows cell-specific overrides for faceted charts.
 */
export interface CartesianConfigOptions {
  /** Data for this specific cell (may be filtered for faceting) */
  data: any[];
  /** Shared domains computed at the coordinator level */
  sharedDomains: SharedDomains;
  /** X-axis field candidates (may be filtered from context.xFields) */
  xCandidates?: Field[];
  /** Y-axis field candidates (may be filtered from context.yFields) */
  yCandidates?: Field[];
  /** Facet fields for this cell (for tooltip display) */
  facetFields?: Field[];
  /** Optional dataset used to compute size scale domains (defaults to full query result rows) */
  sizeScaleDataOverride?: any[];
  /** This cell's events (see layers/eventLayerMarks) */
  eventLayer?: EventLayerContext | null;
}

/**
 * Build CartesianPlotsConfig from ChartGenerationContext with cell-specific overrides.
 * This factory function centralizes config building, reducing duplication in cell generators.
 */
export function buildCartesianPlotsConfig(
  context: ChartGenerationContext,
  options: CartesianConfigOptions
): CartesianPlotsConfig {
  const {
    data,
    sharedDomains,
    xCandidates = context.xFields,
    yCandidates = context.yFields,
    facetFields = [],
    sizeScaleDataOverride,
    eventLayer = null,
  } = options;

  const labelCfg = buildLabelConfig(context);
  const color = resolveContextColorChannel(context);

  // Collect all fields for field lookup maps
  const allFields = [
    ...xCandidates,
    ...yCandidates,
    ...listMarkEncodingFields(context, { colorField: color.field }),
  ];

  return {
    data,
    xCandidates,
    yCandidates,
    sharedDomains,
    encoding: {
      color: {
        field: color.field,
        scheme: color.scheme,
        bias: color.bias,
        reversed: color.reversed,
        manual: color.manual,
        categories: color.categories,
      },
      size: {
        field: context.sizeField,
        range: context.sizeRange,
        manual: context.manualSize,
        scaleData: sizeScaleDataOverride ?? context.queryResult.rows,
      },
      shape: {
        field: context.shapeField,
        manual: context.manualShape,
      },
      lineStyle: buildLineStyleEncoding(context.lineStyleField, context.manualLineStyle, context.queryResult.rows),
    },
    labels: labelCfg,
    tooltipFields: context.tooltipFields,
    facetFields,
    fieldOverrides: context.fieldOverrides,
    fieldOverrideTargets: context.fieldOverrideTargets,
    allFields,
    globalChartType: context.globalChartType,
    lineVariant: context.lineVariant,
    stackPercent: context.stackPercent,
    areaFillOpacity: context.areaFillOpacity,
    lineColorMode: context.lineColorMode,
    lineSeriesLabels: context.lineSeriesLabels,
    distributionVariant: context.distributionVariant,
    measureValuesSourceFields: context.measureValuesSourceFields,
    repeatedMeasureValues: context.repeatedMeasureValues,
    bandThicknessScale: context.bandThicknessScale,
    chartViewport: context.chartViewport,
    rebaseSeries: context.rebaseSeries,
    valueAxisStart: context.valueAxisStart,
    categoryOrders: context.categoryOrders,
    overlays: context.overlays,
    eventLayer,
    xTickFormat: buildCategoryTickFormatter('x', undefined, context.xAxisTickHeightPx),
    yTickFormat: buildCategoryTickFormatter('y', undefined, context.yAxisTickWidthPx),
  };
}
