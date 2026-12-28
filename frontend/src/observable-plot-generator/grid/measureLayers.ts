// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Layers of a Measure Values cell.
 *
 * Members of the measure group with the same settings are drawn together, as
 * any other chart with several series. Members with settings of their own are
 * drawn as a layer above or below them, in the same pane and on the same value
 * axis. Every layer goes through the normal chart builders; `mergeLayers`
 * combines the results.
 */
import { PREDEFINED_COLORS } from '../../config/colorSchemes';
import { SIZE_DEFAULTS_BY_CHART_TYPE } from '../../config/chartLayoutConfig';
import { Field, FieldOverrideState, LineVariant, UserChartType, ValueAxisStart } from '../../types';
import { fillsToZero } from '../../types/field';
import { getMeasureMemberLabel, isMeasureNamesField, isMeasureValuesField, MEASURE_NAMES_FIELD } from '../../utils/syntheticFields';
import { computeSharedMeasureDomains } from '../domains/measureDomains';
import { BarLayoutMarkStyle, resolveBarLayoutMarkStyle, stacksRows } from '../helpers/chartTypeResolver';

/** Chart types that can share a pane with others. */
export type LayerChartType = 'bar' | 'line' | 'scatter' | 'tick';
const LAYER_CHART_TYPES: ReadonlySet<UserChartType> = new Set<LayerChartType>(['bar', 'line', 'scatter', 'tick']);

export interface MeasureLayerInputs {
  /** Members of the measure group. */
  measureValuesSourceFields?: Field[];
  fieldOverrides?: Record<string, FieldOverrideState>;
  /** The color channel's field. */
  colorField?: Field | null;
  /** Further Measure Values fields on the same axis, drawn in the pane of the first (see joinMeasureValues). */
  repeatedMeasureValues?: Field[];
  /** Other fields that tell rows apart: line style, axes, facets. */
  splitFields?: Array<Field | null | undefined>;
}

export interface MeasureLayer {
  members: Field[];
  /** Settings shared by the members; unset ones follow the sheet. */
  override?: FieldOverrideState;
  /** Draws members again that another layer already shows. */
  repeats?: boolean;
}

/**
 * Measure Values placed several times on an axis show the same values, so they
 * share one pane: `fields` keeps the first, `repeated` are the others. Each
 * has its own group settings, e.g. one as lines and one as points.
 */
export function joinMeasureValues(fields: Field[]): { fields: Field[]; repeated: Field[] } {
  const repeated = fields.filter(isMeasureValuesField).slice(1);
  return repeated.length === 0 ? { fields, repeated } : { fields: fields.filter((field) => !repeated.includes(field)), repeated };
}

/**
 * The settings that affect the marks of Measure Values, without the unset ones.
 * Color, size and label fields are not among them: all members come from one
 * query, so a field for one of them would split the rows of the others too.
 */
function markOverrideOf(override: FieldOverrideState | undefined, namesOnColor: boolean): FieldOverrideState {
  const { chartType, lineVariant, areaFillOpacity, manualLineStyle, manualColor, manualSize, sizeRange, dataLabelMode, dataLabelFontSize } = override ?? {};
  const settings: FieldOverrideState = {
    chartType: chartType && LAYER_CHART_TYPES.has(chartType) ? chartType : undefined,
    lineVariant,
    areaFillOpacity,
    manualLineStyle,
    // With the measures on Color it is already in the color scale (applyMeasureNameColorOverrides).
    manualColor: namesOnColor ? undefined : manualColor,
    manualSize,
    sizeRange,
    dataLabelMode: dataLabelMode === 'inherit' ? undefined : dataLabelMode,
    dataLabelFontSize,
  };
  return Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined && value !== null));
}

/** Members with the same settings together: their own ones, then those of the group. */
function groupBySettings(
  members: Field[],
  groupSettings: FieldOverrideState,
  settingsOf: (member: Field) => FieldOverrideState,
): MeasureLayer[] {
  const layers = new Map<string, MeasureLayer>();
  for (const member of members) {
    const own = settingsOf(member);
    const settings = { ...groupSettings, ...own };
    // A size belongs to a chart type: the group's line width is no bar width.
    if (own.chartType && own.chartType !== groupSettings.chartType && own.manualSize === undefined) delete settings.manualSize;
    const key = JSON.stringify(Object.entries(settings).sort(([a], [b]) => (a < b ? -1 : 1)));
    const layer = layers.get(key);
    if (layer) layer.members.push(member);
    else layers.set(key, { members: [member], override: Object.keys(settings).length > 0 ? settings : undefined });
  }
  return Array.from(layers.values());
}

/**
 * The layers of a Measure Values cell. A single one means the cell is an
 * ordinary chart. If nothing in the chart tells the measures apart, several
 * layers hold one member each, in a color of its own.
 *
 * The settings of the members belong to the first Measure Values field on the
 * axis; only their colors also apply to the repeated ones.
 */
export function planMeasureLayers(inputs: MeasureLayerInputs, valueField: Field): MeasureLayer[] {
  const { measureValuesSourceFields: members = [], fieldOverrides = {}, repeatedMeasureValues = [], colorField, splitFields = [] } = inputs;
  if (members.length === 0) return [{ members }];
  const namesOnColor = !!colorField && isMeasureNamesField(colorField);
  const settingsOf = ({ id }: Field) => markOverrideOf(fieldOverrides[id], namesOnColor);

  const planned = [
    ...groupBySettings(members, settingsOf(valueField), settingsOf),
    ...repeatedMeasureValues.flatMap((repeated) =>
      groupBySettings(members, settingsOf(repeated), (member) => {
        const { manualColor } = settingsOf(member);
        return manualColor ? { manualColor } : {};
      }).map((layer) => ({ ...layer, repeats: true }))),
  ];
  if (planned.length === 1) return planned;
  if (namesOnColor || splitFields.some((field) => field && isMeasureNamesField(field))) return planned;

  return planned.flatMap((layer) => layer.members.map((member) => ({
    ...layer,
    members: [member],
    override: colorField
      ? layer.override
      : { manualColor: PREDEFINED_COLORS[members.indexOf(member) % PREDEFINED_COLORS.length], ...layer.override },
  })));
}

export interface StyledMeasureLayer extends MeasureLayer {
  chartType: LayerChartType;
  /** The mark on a band axis, where bars (and with them all layers) are drawn. */
  markStyle: BarLayoutMarkStyle;
  lineVariant: LineVariant;
}

/** The layers with the mark each is drawn with. `sheet` is what members without settings use. */
export function styleMeasureLayers(
  layers: MeasureLayer[],
  sheet: { chartType: LayerChartType; lineVariant?: LineVariant },
): StyledMeasureLayer[] {
  return layers.map((layer) => {
    const { override } = layer;
    const chartType = (override?.chartType as LayerChartType | undefined) ?? sheet.chartType;
    const lineVariant = override?.lineVariant ?? sheet.lineVariant ?? 'line';
    return {
      ...layer,
      // The sheet's size is made for the sheet's chart type: 40 is a wide bar, but not a line width.
      override: chartType === sheet.chartType
        ? override
        : { ...override, manualSize: override?.manualSize ?? SIZE_DEFAULTS_BY_CHART_TYPE[chartType] },
      chartType,
      markStyle: chartType === 'tick' ? 'tick' : resolveBarLayoutMarkStyle(chartType, lineVariant),
      lineVariant,
    };
  });
}

/** From back to front: wide marks would cover the others. */
const DRAW_ORDER: readonly BarLayoutMarkStyle[] = ['bar', 'area', 'line', 'tick', 'dot'];

/** Whether some layer needs a band axis; all layers of the pane are then drawn on it. */
export function needsBandAxis(layers: StyledMeasureLayer[]): boolean {
  return layers.some(({ chartType }) => chartType === 'bar' || chartType === 'tick');
}

function rowsOfLayer(rows: any[], layer: MeasureLayer, members: Field[]): any[] {
  const labels = new Set(layer.members.map((member) => getMeasureMemberLabel(member, members)));
  return rows.filter((row) => labels.has(row[MEASURE_NAMES_FIELD]));
}

/** The layers of one cell with their rows, back to front. A cell without any rows keeps one, for its axes. */
export function layersToDraw(
  layers: StyledMeasureLayer[],
  rows: any[],
  members: Field[],
): Array<{ layer: StyledMeasureLayer; rows: any[] }> {
  const ordered = [...layers]
    .sort((a, b) => DRAW_ORDER.indexOf(a.markStyle) - DRAW_ORDER.indexOf(b.markStyle))
    .map((layer) => {
      const layerRows = rowsOfLayer(rows, layer, members);
      // Tooltips find the layer of a mark by its row (mergeLayers), so layers never share row objects.
      return { layer, rows: layer.repeats ? layerRows.map((row) => ({ ...row })) : layerRows };
    });
  const drawn = ordered.filter((entry) => entry.rows.length > 0);
  return drawn.length > 0 ? drawn : ordered.slice(0, 1);
}

/**
 * Domain of the value axis shared by the layers: covers each layer the way it
 * is drawn, so lines above stacked bars do not count into the stacks.
 * Undefined without rows.
 */
export function measureLayersDomain(params: {
  rows: any[];
  layers: StyledMeasureLayer[];
  members: Field[];
  valueField: Field;
  /** Fields on the other axis; bars stack per value of them. */
  categoryFields: Field[];
  facetFields?: Field[];
  bandAxis: boolean;
  valueAxisStart: ValueAxisStart;
}): [number, number] | undefined {
  const { rows, layers, members, valueField, categoryFields, facetFields, bandAxis, valueAxisStart } = params;
  const reachesZero = (layer: StyledMeasureLayer) =>
    layer.chartType === 'line' && fillsToZero(layer.lineVariant);
  // As in the charts of one type: bands start the axis at zero, a continuous axis fits it to the data.
  const fits = bandAxis ? valueAxisStart === 'fit' : valueAxisStart !== 'zero';

  let domain: [number, number] | undefined;
  for (const layer of layers) {
    const layerRows = rowsOfLayer(rows, layer, members);
    if (layerRows.length === 0) continue;
    const [[min, max]] = Object.values(computeSharedMeasureDomains(
      layerRows, [valueField], [], undefined, categoryFields, facetFields,
      stacksRows(layer.markStyle),
      () => fits && !reachesZero(layer),
    )) as Array<[number, number]>;
    domain = domain ? [Math.min(domain[0], min), Math.max(domain[1], max)] : [min, max];
  }
  return domain;
}
