// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Per-cell chart type resolution for the cartesian grid.
 *
 * Shared by `generateCartesianPlots` (to render each X×Y cell) and overlay
 * availability (to predict the cells overlays are drawn on), so the Overlays
 * panel offers exactly the overlays the renderer applies.
 */
import { DistributionVariant, Field, FieldOverrideState, LineVariant, UserChartType } from '../../types';
import {
  CellChartType,
  ChartTypeOverrides,
  mapUserChartTypeToCellChartType,
  resolveChartTypeForPair,
} from '../helpers/chartTypeResolver';
import { createValueAxisStartLookup, FieldOverrideTarget } from '../utils/fieldOverrides';
import { isMeasureValuesField } from '../../utils/syntheticFields';
import { getResultColumnName } from '../../utils/fieldUtils';
import type { ChartGenerationContext, SharedDomains } from '../types';
import { resolveContextColorChannel } from '../utils/colorSchemeUtils';
import { cellChartTypeToUserType } from '../overlays/types';
import {
  LayerChartType,
  measureLayersDomain,
  MeasureLayerInputs,
  needsBandAxis,
  planMeasureLayers,
  StyledMeasureLayer,
  styleMeasureLayers,
} from './measureLayers';

export interface CellChartTypeInputs extends MeasureLayerInputs {
  overrides?: ChartTypeOverrides;
  fieldOverrideTargets?: FieldOverrideTarget[];
  globalChartType?: UserChartType | null;
  lineVariant?: LineVariant;
  distributionVariant?: DistributionVariant;
}

export interface ResolvedCell {
  /** Per-field override that applies to this cell (X-axis override wins) */
  cellOverride?: FieldOverrideState;
  /** Chart type overrides handed to the pair chart builder */
  chartTypeOverrides?: ChartTypeOverrides;
  cellChartType: CellChartType;
  /**
   * Measure Values cell whose members are not all drawn the same way: one
   * chart per layer in a single pane (see measureLayers). `cellChartType` is
   * then what members without settings of their own use.
   */
  layers?: StyledMeasureLayer[];
}

/** The resolver's inputs for a chart. */
export function cellChartTypeInputsOf(context: ChartGenerationContext, overrides?: ChartTypeOverrides): CellChartTypeInputs {
  return {
    overrides,
    fieldOverrides: context.fieldOverrides,
    fieldOverrideTargets: context.fieldOverrideTargets,
    globalChartType: context.globalChartType,
    lineVariant: context.lineVariant,
    distributionVariant: context.distributionVariant,
    measureValuesSourceFields: context.measureValuesSourceFields,
    repeatedMeasureValues: context.repeatedMeasureValues,
    colorField: resolveContextColorChannel(context).field,
    splitFields: [context.lineStyleField, ...context.xFields, ...context.yFields],
  };
}

/** The line variant a cell uses unless a field sets its own. */
export function sheetLineVariant(globalChartType: UserChartType | null | undefined, lineVariant: LineVariant = 'line'): LineVariant {
  // A fill is styling, so it also applies to lines that were picked automatically.
  return globalChartType === 'line' || (!globalChartType && lineVariant === 'filled') ? lineVariant : 'line';
}

/**
 * Build a resolver for the chart type of each X×Y cell: per-field override
 * first, then the global chart type, then per-pair auto-detection.
 */
export function createCellChartTypeResolver(
  inputs: CellChartTypeInputs,
): (xField: Field, yField: Field) => ResolvedCell {
  const {
    overrides,
    fieldOverrides,
    fieldOverrideTargets,
    globalChartType,
    lineVariant,
    distributionVariant = 'tick-strip',
  } = inputs;

  const overrideMap: Record<string, FieldOverrideState> = fieldOverrides || {};
  const targetAxisByFieldId: Record<string, 'x' | 'y'> = {};
  (fieldOverrideTargets || []).forEach((t) => {
    targetAxisByFieldId[t.fieldId] = t.axis;
  });

  const resolveWithOverrides = (
    xField: Field,
    yField: Field,
    xOverride: FieldOverrideState | undefined,
    yOverride: FieldOverrideState | undefined,
  ): ResolvedCell => {
    // Prefer X-axis override when both are present (defensive; rules should prevent this)
    const cellOverride: FieldOverrideState | undefined = xOverride || yOverride;

    // Build per-cell chart type override from fieldOverrides or global chart type
    let chartTypeOverrides: ChartTypeOverrides | undefined = overrides;
    if (cellOverride?.chartType) {
      // Per-field chart type override takes precedence
      // Determine which axis has the override (prefer X if both have it)
      const overrideAxis = xOverride?.chartType ? 'x' : 'y';
      const cellChartType = mapUserChartTypeToCellChartType(
        cellOverride.chartType,
        overrideAxis,
        xField,
        yField,
        distributionVariant
      );
      chartTypeOverrides = {
        ...overrides,
        byFieldId: {
          ...(overrides?.byFieldId || {}),
          [overrideAxis === 'x' ? xField.id : yField.id]: cellChartType,
        },
      };
    } else if (globalChartType) {
      // Fall back to global chart type when no per-field override is set
      // Use x-axis field as the primary for mapping (arbitrary choice, works for most cases)
      const globalCellChartType = mapUserChartTypeToCellChartType(
        globalChartType,
        xField.type === 'measure' ? 'x' : 'y',
        xField,
        yField,
        distributionVariant
      );
      chartTypeOverrides = {
        ...overrides,
        global: globalCellChartType,
      };
    }

    return {
      cellOverride,
      chartTypeOverrides,
      cellChartType: resolveChartTypeForPair(xField, yField, chartTypeOverrides),
    };
  };

  return (xField, yField) => {
    // Resolve effective overrides for this cell based on which axis is configured.
    // Those of Measure Values are part of the layers below.
    const overrideOf = (field: Field, axis: 'x' | 'y') =>
      targetAxisByFieldId[field.id] === axis && !isMeasureValuesField(field) ? overrideMap[field.id] : undefined;
    const cell = resolveWithOverrides(xField, yField, overrideOf(xField, 'x'), overrideOf(yField, 'y'));
    const valueAxis = isMeasureValuesField(xField) ? 'x' : isMeasureValuesField(yField) ? 'y' : null;
    if (!valueAxis) return cell;

    const layers = styleMeasureLayers(planMeasureLayers(inputs, valueAxis === 'x' ? xField : yField), {
      chartType: layerChartTypeOf(cell.cellChartType),
      lineVariant: sheetLineVariant(globalChartType, lineVariant),
    });
    if (layers.length > 1) return { ...cell, layers };
    const { override } = layers[0];
    if (!override) return cell;
    return valueAxis === 'x'
      ? resolveWithOverrides(xField, yField, override, undefined)
      : resolveWithOverrides(xField, yField, undefined, override);
  };
}

/** What a layer without a chart type of its own is drawn as. */
function layerChartTypeOf(cellChartType: CellChartType): LayerChartType {
  const type = cellChartTypeToUserType(cellChartType);
  return type === 'bar' || type === 'line' || type === 'tick' ? type : 'scatter';
}

/**
 * Whether some X×Y cell draws bars. Their value axis fits stacks, not single
 * rows, so the shared measure domains must be computed as stacked.
 */
export function drawsBarCells(inputs: CellChartTypeInputs, xCandidates: Field[], yCandidates: Field[]): boolean {
  const resolveCell = createCellChartTypeResolver(inputs);
  return xCandidates.some((xField) => yCandidates.some((yField) => {
    const { cellChartType, layers } = resolveCell(xField, yField);
    // Layers have a domain of their own (measureLayersDomain).
    return !layers && (cellChartType === 'barX' || cellChartType === 'barY');
  }));
}

/**
 * Layers of Measure Values on the bar layout (a discrete field, or none, on the
 * other axis). Without settings of the group or members it is a single layer.
 */
export function barLayoutLayers(context: ChartGenerationContext, valueField: Field): StyledMeasureLayer[] {
  const { globalChartType } = context;
  return styleMeasureLayers(planMeasureLayers(cellChartTypeInputsOf(context), valueField), {
    chartType: globalChartType === 'line' || globalChartType === 'scatter' ? globalChartType : 'bar',
    lineVariant: context.lineVariant,
  });
}

/** Whether Measure Values stand on the bar layout and the group or its members have settings of their own. */
export function hasBarLayoutLayers(context: ChartGenerationContext): boolean {
  const onX = context.xFields.find(isMeasureValuesField);
  const valueField = onX ?? context.yFields.find(isMeasureValuesField);
  if (!valueField) return false;
  if ((onX ? context.yFields : context.xFields).some((field) => field.flavour === 'continuous')) return false;
  const layers = barLayoutLayers(context, valueField);
  return layers.length > 1 || !!layers[0].override;
}

/**
 * The domains with the Measure Values axis fitted to the layers drawn on it.
 * Unchanged when neither the group nor its members have settings of their own.
 */
export function withMeasureLayersDomain(
  domains: SharedDomains,
  rows: any[],
  context: ChartGenerationContext,
  options: { categoryField?: Field; facetFields?: Field[]; overrides?: ChartTypeOverrides } = {},
): SharedDomains {
  const { xFields, yFields, measureValuesSourceFields: members = [] } = context;
  const onX = xFields.find(isMeasureValuesField);
  const valueField = onX ?? yFields.find(isMeasureValuesField);
  if (!valueField) return domains;

  const continuous = (onX ? yFields : xFields).filter((field) => field.flavour === 'continuous');
  let layers: StyledMeasureLayer[] | undefined;
  if (continuous.length > 0) {
    const resolveCell = createCellChartTypeResolver(cellChartTypeInputsOf(context, options.overrides));
    layers = (onX ? resolveCell(valueField, continuous[0]) : resolveCell(continuous[0], valueField)).layers;
  } else {
    layers = barLayoutLayers(context, valueField);
    if (layers.length === 1 && !layers[0].override) return domains;
  }
  if (!layers) return domains;

  const domain = measureLayersDomain({
    rows,
    layers,
    members,
    valueField,
    categoryFields: options.categoryField ? [options.categoryField] : continuous,
    facetFields: options.facetFields,
    bandAxis: continuous.length === 0 || needsBandAxis(layers),
    valueAxisStart: createValueAxisStartLookup(context)(valueField),
  });
  return domain
    ? { ...domains, measure: { ...domains.measure, [getResultColumnName(valueField)]: domain } }
    : domains;
}
