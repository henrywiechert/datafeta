// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { generatePairChartOptions } from '../chartTypes/cellCharts';
import { Field } from '../../types';
import { lineColorSplitsSeries, stacksLineSeries } from '../../utils/lineColorEncoding';
import { createCellChartTypeResolver } from './cellChartType';
import { getFieldColumnName } from '../helpers/fields';
import { CartesianPlotsConfig } from '../types';
import { deriveColorScaleInfo, applyMeasureNameColorOverrides, resolveContextColorChannel } from '../utils/colorSchemeUtils';
import { generateMeasureValuesMultiMarkPlot } from '../chartTypes/measureValuesMultiMark';
import { applyOverlays } from '../overlays';
import { STACK_OUTER_COLUMN } from '../chartTypes/lineChart/stackedArea';
import { cellChartTypeToUserType } from '../overlays/types';
import { rebaseLineCell } from '../chartTypes/lineChart/seriesRebase';
import { applyEventLayer } from '../layers/eventLayerMarks';
import { createValueAxisStartLookup } from '../utils/fieldOverrides';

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
    bandThicknessScale,
    chartViewport,
    rebaseSeries = false,
    valueAxisStart,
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
    distributionVariant,
    measureValuesSourceFields,
  });

  const valueAxisStartOf = createValueAxisStartLookup({ valueAxisStart, fieldOverrides, fieldOverrideTargets });

  for (let r = 0; r < yCandidates.length; r++) {
    for (let c = 0; c < xCandidates.length; c++) {
      const xField = xCandidates[c];
      const yField = yCandidates[r];

      const {
        cellOverride,
        chartTypeOverrides: cellChartTypeOverrides,
        cellChartType: resolvedCellType,
        multiMark: needsMultiMark,
      } = resolveCell(xField, yField);

      // Start from global encodings
      let cellColorField: Field | undefined | null = colorField;
      let cellColorScheme: string | undefined = colorScheme;
      let cellColorBias: number | undefined = colorBias;
      let cellColorReversed: boolean | undefined = colorReversed;
      let cellManualColor: string | undefined = manualColor;
      let cellSizeField: Field | undefined | null = sizeField;
      let cellSizeRange: [number, number] | undefined = sizeRange;
      let cellManualSize: number | undefined = manualSize;
      // A fill is styling, so it also applies to lines that were picked automatically.
      const variantApplies = globalChartType === 'line' || (!globalChartType && lineVariant === 'filled');
      let cellLineVariant = cellOverride?.lineVariant ?? (variantApplies ? lineVariant : 'line');
      let cellAreaFillOpacity = cellOverride?.areaFillOpacity ?? areaFillOpacity;
      const cellLineColorMode = lineColorMode;


      if (cellOverride) {
        // Color field: prefer stored field object, fallback to lookup by ID
        if (cellOverride.colorField) {
          cellColorField = cellOverride.colorField;
        } else if (cellOverride.colorFieldId) {
          const cf = fieldById[cellOverride.colorFieldId];
          if (cf) {
            cellColorField = cf;
          }
        }
        if (cellOverride.colorScheme !== undefined) {
          cellColorScheme = cellOverride.colorScheme;
        }
        if (cellOverride.colorBias !== undefined) {
          cellColorBias = cellOverride.colorBias;
        }
        if (cellOverride.colorReversed !== undefined) {
          cellColorReversed = cellOverride.colorReversed;
        }
        if (cellOverride.manualColor) {
          cellManualColor = cellOverride.manualColor;
        }

        // Size field: prefer stored field object, fallback to lookup by ID
        if (cellOverride.sizeField) {
          cellSizeField = cellOverride.sizeField;
        } else if (cellOverride.sizeFieldId) {
          const sf = fieldById[cellOverride.sizeFieldId];
          if (sf) {
            cellSizeField = sf;
          }
        }
        if (cellOverride.sizeRange) {
          cellSizeRange = cellOverride.sizeRange;
        }
        if (cellOverride.manualSize !== undefined) {
          cellManualSize = cellOverride.manualSize;
        }
      }

      const cellStacksSeries = resolvedCellType === 'line' && !needsMultiMark && stacksLineSeries({
        lineVariant: cellLineVariant,
        colorField: cellColorField,
        lineColorMode: cellLineColorMode,
        lineStyleField: lineStyle?.field,
      });

      // Series rebase (index to first visible = 100): swap in rebased rows
      // and an "(index)" measure label for line cells. Mixed-mark Measure
      // Values cells are left alone (bars would be indexed too), and so are
      // stacked series: a sum of indexes says nothing. Nor does an index of
      // percent changes, which can start at zero or below.
      const showsPercent = xField.valueFormat === 'percent' || yField.valueFormat === 'percent';
      const rebased = rebaseSeries && !needsMultiMark && !cellStacksSeries && !showsPercent
        ? rebaseLineCell({
            data,
            xField,
            yField,
            cellChartType: resolvedCellType,
            colorField: cellColorField,
            lineColorMode: cellLineColorMode,
            lineStyleField: lineStyle?.field,
            chartViewport,
          })
        : null;
      const cellData = rebased?.data ?? data;
      const cellXField = rebased?.xField ?? xField;
      const cellYField = rebased?.yField ?? yField;

      let options: Plot.PlotOptions;

      if (needsMultiMark) {
        // Use multi-mark rendering for per-measure chart types
        // Pass the GLOBAL manualSize (not cellManualSize from combined overrides)
        // so each measure falls back to the global default, not to another measure's override
        options = generateMeasureValuesMultiMarkPlot({
          data,
          xField,
          yField,
          measureValuesSourceFields: measureValuesSourceFields!,
          fieldOverrides: fieldOverrides || {},
          colorField: cellColorField || undefined,
          sharedColorScale: sharedColorScale,
          manualSize: manualSize,  // Use global, not cellManualSize
          manualColor: manualColor,  // Pass global manual color as fallback
          lineVariant: cellLineVariant,
          areaFillOpacity: cellAreaFillOpacity,
          seriesLabels: lineSeriesLabels,
          sharedDomains: { ...sharedMeasureDomains, ...sharedNumeric },
          tooltipFields,
        });
      } else {
        const cellColor = {
          field: cellColorField ?? null,
          scheme: cellColorScheme ?? '',
          bias: cellColorBias ?? 0,
          reversed: cellColorReversed ?? false,
          manual: cellManualColor ?? '',
          categories: encoding?.color?.categories,
        };

        // Standard single-mark rendering
        options = generatePairChartOptions({
          data: cellData,
          xField: cellXField,
          yField: cellYField,
          sharedMeasureDomains: { ...sharedMeasureDomains, ...sharedNumeric },
          sharedBarDomains: sharedMeasureDomains,
          overrides: cellChartTypeOverrides,
          color: cellColor,
          sizeField: cellSizeField || undefined,
          sizeRange: cellSizeRange,
          manualSize: cellManualSize,
          sizeScaleData,
          bandThicknessScale: thicknessScale,
          labelCfg: (() => {
            // Per-cell label configuration based on dataLabelMode and labelFields
            if (!labelCfg) return undefined;
            if (cellOverride?.dataLabelMode === 'off') {
              return undefined;
            }
            
            // Build effective labelCfg for this cell
            let effectiveLabelCfg = { ...labelCfg };
            
            // If cell override has labelFields, use those instead of global
            if (cellOverride?.labelFields && cellOverride.labelFields.length > 0) {
              effectiveLabelCfg = {
                ...effectiveLabelCfg,
                labelFields: cellOverride.labelFields,
              };
            }

            if (typeof cellOverride?.dataLabelFontSize === 'number') {
              effectiveLabelCfg = {
                ...effectiveLabelCfg,
                fontSize: cellOverride.dataLabelFontSize,
              };
            }
            
            // If dataLabelMode is 'on', force enable labels
            if (cellOverride?.dataLabelMode === 'on') {
              effectiveLabelCfg.labelsEnabled = true;
            }
            
            return effectiveLabelCfg;
          })(),
          tooltipFields,
          facetFields,
          sharedCategoricalDomains: sharedDomains.categorical,
          chartViewport,
          shapeField,
          manualShape,
          lineStyle,
          distributionVariant,
          lineVariant: cellLineVariant,
          stackPercent,
          areaFillOpacity: cellAreaFillOpacity,
          lineColorMode: cellLineColorMode,
          lineSeriesLabels,
          valueAxisStartOf,
          colorScaleInfo: sharedColorScale,
          xTickFormat: config.xTickFormat,
          yTickFormat: config.yTickFormat,
        });
      }

      // Apply statistical overlays (regression, moving average, Bollinger bands)
      if (overlayConfigs?.length) {
        const userChartType = cellChartTypeToUserType(resolvedCellType);
        // Determine orientation: dependent (value) axis — Y for most charts, X for barX/tickX/ganttX
        const depAxis: 'x' | 'y' = (resolvedCellType === 'barX' || resolvedCellType === 'tickX' || resolvedCellType === 'boxX' || resolvedCellType === 'ganttX') ? 'x' : 'y';
        const xColumn = getFieldColumnName(xField);
        const yColumn = getFieldColumnName(yField);
        options = applyOverlays(options, overlayConfigs, {
          data: cellData,
          xColumn,
          yColumn,
          stackedColumns: cellStacksSeries
            ? {
                xColumn: xField.type === 'measure' ? STACK_OUTER_COLUMN : xColumn,
                yColumn: xField.type === 'measure' ? yColumn : STACK_OUTER_COLUMN,
              }
            : undefined,
          chartType: userChartType,
          orientation: depAxis,
          colorColumn: cellColorField && lineColorSplitsSeries(cellColorField, cellLineColorMode)
            ? getFieldColumnName(cellColorField)
            : undefined,
        });
      }

      if (eventLayer) {
        options = applyEventLayer(options, eventLayer, { xField, yField, data: cellData });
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

        const customTooltip = (options as any).__customTooltip;
        if (customTooltip?.getPinnedComparison && customTooltip.comparisonColorContext) {
          customTooltip.comparisonColorContext.scale = sharedColorScale;
          customTooltip.comparisonColorContext.field = colorField;
        }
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
