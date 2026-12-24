// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import type { ColorChannel, Field, LineColorMode, LineSeriesLabelMode, LineVariant } from '../../../types';
import { getFieldDisplayName, getResultColumnName } from '../../../utils/fieldUtils';
import { lineColorSplitsSeries } from '../../../utils/lineColorEncoding';
import {
  deriveColorScaleInfo,
  deriveSplitSeriesGradientColorScale,
  type ColorScaleInfo,
} from '../../utils/colorSchemeUtils';
import type { LineStyleEncoding } from '../../utils/lineStyleUtils';
import { seriesKeyOf } from './dataPrep';
import { applyLineColorEncoding, applyLineSizeEncoding, attachLineColorScale, buildStyledLineMarks } from './encodings';
import { buildAreaMarks, buildSeriesEndLabelMarks, createBaseMarkConfigs, createHoverDotConfig } from './marks';
import { STACK_LINE_COLUMN, STACK_MIDDLE_COLUMN, STACK_OUTER_COLUMN } from './stackedArea';
import { attachLineTooltipMetadata } from './tooltips';
import type { LineOrientation, SeriesPart } from './types';

/** The columns that split the data into lines: one line per combination of their values. */
export function lineSeriesParts(
  colorField: Field | undefined,
  lineColorMode: LineColorMode,
  lineStyleField: Field | undefined,
): SeriesPart[] {
  const parts = [
    ...(colorField && lineColorSplitsSeries(colorField, lineColorMode)
      ? [{ column: getResultColumnName(colorField), field: colorField }]
      : []),
    ...(lineStyleField ? [{ column: getResultColumnName(lineStyleField), field: lineStyleField }] : []),
  ];
  // One field on both channels splits and names the lines once.
  return parts.filter((part, i) => parts.findIndex(({ column }) => column === part.column) === i);
}

export interface LineLayerParams {
  /**
   * Rows of the lines, in the order in which they are connected. Stacked areas
   * need the rows of `stackedArea.ts`, here and in `dotRows`.
   */
  rows: any[];
  /** Rows of the dots, which also carry the tooltips. */
  dotRows: any[];
  /** `rows` grouped by `seriesParts`. Undefined when nothing splits series. */
  seriesGroups?: Map<string, any[]>;
  seriesParts: readonly SeriesPart[];
  xColumn: string;
  yColumn: string;
  /** Axis titles, also the names of the two columns in the tooltip. */
  xLabel: string;
  yLabel: string;
  orientation: LineOrientation;
  color: ColorChannel;
  /** Color scale shared by all cells; derived from `rows` when omitted. */
  colorScaleInfo?: ColorScaleInfo | null;
  lineColorMode: LineColorMode;
  lineStyle?: LineStyleEncoding;
  sizeField?: Field;
  sizeRange?: [number, number];
  manualSize?: number;
  sizeScaleData?: any[];
  variant: LineVariant;
  areaFillOpacity: number;
  /** 'end' needs room past the last point, which the caller has to reserve on the axis. */
  seriesLabels: LineSeriesLabelMode;
  seriesLabelFontSize?: number;
  tooltipFields?: Field[];
  /** Columns left out of the tooltip. Without the independent column there is no comparison either. */
  tooltipExcludeColumns?: string[];
  facetFields?: Field[];
  xField?: Field;
  yField?: Field;
}

/**
 * Everything about a line chart that concerns its series: areas, lines, dots
 * and end labels with their color, line style and size, plus the tooltip, the
 * comparison of all series and the rows for series highlighting.
 *
 * The axes are the caller's job: it orders (and thins out) the rows and adds
 * scales and domains to the returned options.
 */
export function buildLineLayer(params: LineLayerParams): Plot.PlotOptions {
  const {
    rows,
    dotRows,
    seriesGroups,
    seriesParts,
    xColumn,
    yColumn,
    xLabel,
    yLabel,
    orientation,
    color,
    colorScaleInfo,
    lineColorMode,
    lineStyle,
    sizeField,
    sizeRange,
    manualSize,
    sizeScaleData,
    variant,
    areaFillOpacity,
    seriesLabels,
    seriesLabelFontSize,
    tooltipFields,
    tooltipExcludeColumns,
    facetFields,
    xField,
    yField,
  } = params;
  const colorField = color.field ?? undefined;
  const manualColor = color.manual || undefined;
  const colorColumnName = colorField ? getResultColumnName(colorField) : undefined;
  const lineStyleField = lineStyle?.field;
  const lineStyleColumn = lineStyleField ? getResultColumnName(lineStyleField) : undefined;
  const seriesColumns = seriesParts.map((part) => part.column);

  // Stacked series sit at their segment; the tooltip still reads their own value.
  const stacked = variant === 'stackedArea';
  const alongX = orientation === 'horizontal';
  const markColumns = (stackColumn: string) => ({
    xColumn: stacked && !alongX ? stackColumn : xColumn,
    yColumn: stacked && alongX ? stackColumn : yColumn,
  });

  const { lineConfig, areaConfig, dotConfig } = createBaseMarkConfigs({
    ...markColumns(STACK_OUTER_COLUMN),
    xLabel,
    yLabel,
    areaFillOpacity,
  });
  if (stacked) lineConfig[alongX ? 'y' : 'x'] = STACK_LINE_COLUMN;

  const useSeriesGradient = colorField?.flavour === 'continuous' && lineColorMode === 'bySeries';
  const colorInfo = colorField
    ? useSeriesGradient
      ? deriveSplitSeriesGradientColorScale(rows, color, colorScaleInfo)
      : (colorScaleInfo ?? deriveColorScaleInfo(rows, color))
    : null;
  const comparisonColorContext = applyLineColorEncoding({
    lineConfig,
    areaConfig,
    dotConfig,
    colorField,
    colorInfo,
    colorColumnName,
    colorBias: color.bias,
    manualColor,
  });

  // A line-style field splits lines further than color does, so group every
  // series-aware mark by the full series key.
  const seriesZ = lineStyleColumn ? (d: any) => seriesKeyOf(d, seriesColumns) : undefined;
  if (seriesZ && lineStyleField) {
    lineConfig.z = seriesZ;
    areaConfig.z = seriesZ;
    dotConfig.channels[lineStyleField.columnName] = { value: lineStyleColumn, label: getFieldDisplayName(lineStyleField) };
  }

  applyLineSizeEncoding({
    lineConfig,
    dotConfig,
    budgetedSorted: rows,
    sizeField,
    sizeRange,
    manualSize,
    sizeScaleData,
  });

  // Add invisible larger dots for better hover detection.
  // Include the same z/stroke grouping as the visible dots so that Observable
  // Plot's pointer selection stays within the correct series when multiple
  // series overlap at the same x position.
  const hoverDotConfig = createHoverDotConfig({
    ...markColumns(STACK_OUTER_COLUMN),
    z: seriesZ ?? colorColumnName,
  });

  const layer: Plot.PlotOptions = {
    marks: [
      ...buildAreaMarks({
        variant,
        orientation,
        budgetedSorted: rows,
        areaConfig,
      }),
      ...buildStyledLineMarks({ data: rows, lineConfig, lineStyle, lineStyleColumn }),
      Plot.dot(dotRows, dotConfig),
      Plot.dot(dotRows, hoverDotConfig),
      ...buildSeriesEndLabelMarks({
        mode: seriesLabels,
        orientation,
        seriesGroups,
        sourceRows: rows,
        ...markColumns(STACK_MIDDLE_COLUMN),
        colorColumnName,
        seriesColumns,
        colorField,
        colorInfo,
        fallbackColor: comparisonColorContext.fallbackColor,
        fontSize: seriesLabelFontSize,
      }),
    ],
  };

  attachLineColorScale({ plotOptions: layer, colorField, colorInfo });

  attachLineTooltipMetadata({
    plotOptions: layer,
    dotData: dotRows,
    xColumn,
    yColumn,
    xLabel,
    yLabel,
    colorField,
    seriesParts,
    lineStyleField,
    colorContext: comparisonColorContext,
    sizeField,
    tooltipFields,
    tooltipExcludeColumns,
    facetFields,
    xField,
    yField,
    orientation,
  });

  // Series highlighting resolves the color category of line paths too. They
  // bind to `rows`, while the tooltip looks its rows up in `dotRows`.
  (layer as any).__seriesHighlightData = rows;

  return layer;
}
