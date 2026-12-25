// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { CategoryColors, CategoryOrders, Field, FilterConfig, FieldOverrideState, MeasureGroup, UserChartType, DistributionVariant, LineVariant, LineColorMode, LineSeriesLabelMode, ValueAxisStart } from '../types';
import { EncodingFieldKey, EncodingFields, listEncodingFieldEntries, pickEncodingFields } from './encodingFields';
import type { EventLayerParams } from '../observable-plot-generator/layers/types';

export interface QueryAffectingConfig extends EncodingFields {
  xAxisFields: Field[];
  yAxisFields: Field[];
  appliedFilterConfigurations: Record<string, FilterConfig>;
  labelFields?: Field[];
  tooltipFields?: Field[];
  measureGroup?: MeasureGroup | null;
}

export interface ChartAffectingConfig extends QueryAffectingConfig {
  colorScheme?: string;
  colorBias?: number;
  colorReversed?: boolean;
  manualColor?: string;
  /** Per-value colors of the color field (manual colors and the full value list). */
  colorCategories?: CategoryColors;
  manualShape?: string;
  sizeRange?: [number, number];
  manualSize?: number;
  bandThicknessScale?: number;
  fieldOverrides?: Record<string, FieldOverrideState>;
  globalChartType?: UserChartType | null;
  lineVariant?: LineVariant;
  stackPercent?: boolean;
  areaFillOpacity?: number;
  lineColorMode?: LineColorMode;
  /** Render-only: not part of the query-affecting subset. */
  lineSeriesLabels?: LineSeriesLabelMode;
  distributionVariant?: DistributionVariant;
  /** Per-sheet pager state for the 'table-refactor' chart type (0-based index). */
  tablePage?: number;
  /** Global user setting controlling rows per page for 'table-refactor'. */
  tablePageSize?: number;
  independentDomains?: { x?: boolean; y?: boolean };
  labelsEnabled?: boolean;
  labelSamplingStrategy?: string;
  labelSamplingThreshold?: number;
  labelSampleEvery?: number;
  /** Drawn from their own query: not part of the query-affecting subset. */
  eventField?: Field | null;
  eventLayerParams?: EventLayerParams;
  valueAxisStart?: ValueAxisStart;
  categoryOrders?: CategoryOrders;
}

export type QueryAffectingSingleFieldKey = EncodingFieldKey;

export function createQueryAffectingConfig(config: QueryAffectingConfig): QueryAffectingConfig {
  return {
    xAxisFields: config.xAxisFields,
    yAxisFields: config.yAxisFields,
    appliedFilterConfigurations: config.appliedFilterConfigurations,
    ...pickEncodingFields(config),
    labelFields: config.labelFields ?? [],
    tooltipFields: config.tooltipFields ?? [],
    measureGroup: config.measureGroup ?? null,
  };
}

export function createChartAffectingConfig(config: ChartAffectingConfig): ChartAffectingConfig {
  return {
    ...createQueryAffectingConfig(config),
    colorScheme: config.colorScheme,
    colorBias: config.colorBias,
    colorReversed: config.colorReversed,
    manualColor: config.manualColor,
    colorCategories: config.colorCategories,
    manualShape: config.manualShape,
    sizeRange: config.sizeRange,
    manualSize: config.manualSize,
    bandThicknessScale: config.bandThicknessScale,
    fieldOverrides: config.fieldOverrides,
    globalChartType: config.globalChartType,
    lineVariant: config.lineVariant,
    stackPercent: config.stackPercent,
    areaFillOpacity: config.areaFillOpacity,
    lineColorMode: config.lineColorMode,
    distributionVariant: config.distributionVariant,
    tablePage: config.tablePage,
    tablePageSize: config.tablePageSize,
    independentDomains: config.independentDomains,
    labelsEnabled: config.labelsEnabled,
    labelSamplingStrategy: config.labelSamplingStrategy,
    labelSamplingThreshold: config.labelSamplingThreshold,
    labelSampleEvery: config.labelSampleEvery,
    eventField: config.eventField ?? null,
    eventLayerParams: config.eventLayerParams,
    valueAxisStart: config.valueAxisStart,
    categoryOrders: config.categoryOrders,
  };
}

export function getQueryAffectingSingleFields(
  config: QueryAffectingConfig,
): Array<{ key: QueryAffectingSingleFieldKey; field: Field }> {
  return listEncodingFieldEntries(config);
}

function rawFieldCacheKey(field: Field): string {
  return JSON.stringify({
    columnName: field.columnName,
    type: field.type,
    sourceTable: field.sourceTable,
    castType: field.castType,
    castReplacement: field.castReplacement,
    is_virtual: field.is_virtual,
  });
}

export function createRawQueryFieldsForCache(config: QueryAffectingConfig): Field[] {
  const fields = [
    ...config.xAxisFields,
    ...config.yAxisFields,
    ...getQueryAffectingSingleFields(config).map(entry => entry.field),
    ...(config.labelFields ?? []),
    ...(config.tooltipFields ?? []),
  ];

  const seen = new Set<string>();
  const rawFields: Field[] = [];

  for (const field of fields) {
    const rawField: Field = {
      ...field,
      aggregation: undefined,
      dateTimePart: undefined,
      dateTimeMode: undefined,
    };

    const key = rawFieldCacheKey(rawField);
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    rawFields.push(rawField);
  }

  return rawFields;
}