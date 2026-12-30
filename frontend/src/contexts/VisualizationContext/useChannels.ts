// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useMemo } from 'react';
import { useVisualizationContext } from './useVisualizationContext';
import { Channels } from '../../types/channels';
import {
  isEffectiveEventLayerChart, isEffectiveLineChart, isEffectiveMapChart, isEffectiveTableChart,
} from '../../utils/effectiveChartType';
import { getResultColumnName } from '../../utils/fieldUtils';
import { listEncodingFields } from '../../utils/encodingFields';
import { createValueFormatMarker } from '../../utils/valueFormat';

const NO_CATEGORY_COLORS: Record<string, string> = {};

/**
 * Selector hook that assembles the grouped Channels object from the flat
 * VisualizationState. The returned reference is stable (via useMemo) as long
 * as no channel value changes, so consumers can list `channels` as a single
 * dependency instead of ~16 individual state fields.
 *
 * The flat VisualizationState and its reducer remain unchanged.
 *
 * The line-style field only reaches the channels while the sheet renders as a
 * line chart. It stays in state (so switching back restores it) but is not
 * queried, drawn or shown in a legend for other chart types. The map's region
 * field likewise only reaches them while the sheet renders as a map, and its
 * fill field only with a region field; the event field only while it renders
 * as a line or scatter chart; a measure on Background only while it renders as
 * a table, whose cells it fills (a facet pane has no single value of it).
 */
export function useChannels(): Channels {
  const { state } = useVisualizationContext();
  const lineChart = isEffectiveLineChart(state);
  const mapChart = isEffectiveMapChart(state);
  const eventLayerChart = isEffectiveEventLayerChart(state);
  const backgroundField = state.facetBackgroundField?.flavour === 'continuous' && !isEffectiveTableChart(state)
    ? null
    : state.facetBackgroundField;
  // Per-value colors only exist for a discrete color field.
  const colorFieldKey = state.colorField && state.colorField.flavour !== 'continuous'
    ? getResultColumnName(state.colorField)
    : null;

  const { colorField, sizeField } = useMemo(() => {
    const mark = createValueFormatMarker([
      ...state.xAxisFields, ...state.yAxisFields, ...state.tooltipFields, ...state.labelFields, ...listEncodingFields(state),
    ]);
    return { colorField: mark(state.colorField), sizeField: mark(state.sizeField) };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- every field listEncodingFields reads that can order a calculation
  }, [
    state.xAxisFields, state.yAxisFields, state.tooltipFields, state.labelFields,
    state.colorField, state.sizeField, state.shapeField, state.lineStyleField, state.facetBackgroundField,
  ]);

  return useMemo<Channels>(() => ({
    color: {
      field: colorField,
      scheme: state.colorScheme,
      bias: state.colorBias,
      reversed: state.colorReversed ?? false,
      manual: state.manualColor,
      categories: colorFieldKey
        ? { fieldKey: colorFieldKey, manual: state.categoryColors?.[colorFieldKey] ?? NO_CATEGORY_COLORS, allValues: null }
        : undefined,
    },
    size: {
      field: sizeField,
      range: state.sizeRange,
      manual: state.manualSize,
      bandThicknessScale: state.bandThicknessScale,
    },
    shape: {
      field: state.shapeField,
      manual: state.manualShape,
    },
    lineStyle: {
      field: lineChart ? state.lineStyleField : null,
      manual: state.manualLineStyle,
    },
    region: {
      field: mapChart ? state.regionField : null,
    },
    regionFill: {
      field: mapChart && state.regionField ? state.regionFillField : null,
      scheme: state.regionFillScheme,
      bias: state.regionFillBias,
      reversed: state.regionFillReversed,
      manual: state.manualRegionFill,
    },
    event: {
      field: eventLayerChart ? state.eventField : null,
      params: state.eventLayerParams,
    },
    label: {
      fields: state.labelFields,
      enabled: state.labelsEnabled,
      samplingStrategy: state.labelSamplingStrategy,
      samplingThreshold: state.labelSamplingThreshold,
      sampleEvery: state.labelSampleEvery,
      fontSize: state.labelFontSize,
    },
    tooltip: {
      fields: state.tooltipFields,
    },
    facetBackground: {
      field: backgroundField,
      scheme: state.facetBackgroundScheme,
      opacity: state.facetBackgroundOpacity,
    },
  }), [
    colorField, state.colorScheme, state.colorBias, state.colorReversed, state.manualColor,
    colorFieldKey, state.categoryColors,
    sizeField, state.sizeRange, state.manualSize, state.bandThicknessScale,
    state.shapeField, state.manualShape,
    lineChart, state.lineStyleField, state.manualLineStyle,
    mapChart, state.regionField,
    state.regionFillField, state.regionFillScheme, state.regionFillBias, state.regionFillReversed, state.manualRegionFill,
    eventLayerChart, state.eventField, state.eventLayerParams,
    state.labelFields, state.labelsEnabled, state.labelSamplingStrategy,
    state.labelSamplingThreshold, state.labelSampleEvery, state.labelFontSize,
    state.tooltipFields,
    backgroundField, state.facetBackgroundScheme, state.facetBackgroundOpacity,
  ]);
}
