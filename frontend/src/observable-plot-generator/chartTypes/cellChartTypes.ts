// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Cell Chart Types
 * Type definitions for cell chart generation
 */

import * as Plot from '@observablehq/plot';
import { ColorChannel, DensityParams, DistributionVariant, Field, LineColorMode, LineSeriesLabelMode, LineVariant } from '../../types';
import { LabelConfig, ChartViewport } from '../types';
import { BarLayoutMarkStyle, ChartTypeOverrides } from '../helpers/chartTypeResolver';
import type { ColorScaleInfo } from '../utils/colorSchemeUtils';
import type { LineStyleEncoding } from '../utils/lineStyleUtils';
import type { AxisRangeLookup, ValueAxisStartLookup } from '../utils/fieldOverrides';

/**
 * Domain types for shared scales
 */
export type Domains = Record<string, [number, number] | [Date, Date]> | undefined;

/**
 * Context object bundling common chart generation parameters.
 * Reduces parameter passing overhead across handler functions.
 */
export interface ChartContext {
  /** Extent of the single values, for charts that draw each row at its own value. */
  sharedMeasureDomains?: Domains;
  /** Value axes of bars: from zero (unless fitted) to the tallest stack. */
  sharedBarDomains?: Domains;
  sharedCategoricalDomains?: Record<string, any[]>;
  color: ColorChannel;
  /** Shared color scale across the grid so missing-in-cell categories keep their global color. */
  colorScaleInfo?: ColorScaleInfo | null;
  /** The chart is one of several layers in its pane (see grid/measureLayers). */
  sharesPane?: boolean;
  sizeField?: Field;
  sizeRange?: [number, number];
  manualSize?: number;
  /** Dataset used to derive size-scale domain (use full result set for consistent facet sizing) */
  sizeScaleData?: any[];
  bandThicknessScale?: number;
  labelCfg?: LabelConfig;
  tooltipFields?: Field[];
  /** Facet fields to display in tooltips for context (from faceted charts) */
  facetFields?: Field[];
  /** Pan/zoom view window per axis column; charts cull their rows to it */
  chartViewport?: ChartViewport | null;
  /** Shape encoding field (scatter only, discrete only) */
  shapeField?: Field;
  /** Manual single-shape fallback when no shape field is assigned */
  manualShape?: string;
  /** Line style encoding (line charts only) */
  lineStyle?: LineStyleEncoding;
  /** Variant for the distribution chart family when rendering tick charts. */
  distributionVariant?: DistributionVariant;
  /** Variant for the line chart family when rendering line charts. */
  lineVariant?: LineVariant;
  /** Stacked bars and areas show shares of the total (100%). */
  stackPercent?: boolean;
  /** Fill opacity for area chart fills. */
  areaFillOpacity?: number;
  /** Continuous line color: along path vs one line per value. */
  lineColorMode?: LineColorMode;
  /** Direct labelling of each line's end with its color category value. */
  lineSeriesLabels?: LineSeriesLabelMode;
  /** Where each measure's value axis starts; 'auto' when unset. */
  valueAxisStartOf?: ValueAxisStartLookup;
  /** The fixed range of each measure's value axis. Unset when the axis does not show the measure's own values. */
  axisRangeOf?: AxisRangeLookup;
  /** KDE parameters when rendering density charts. */
  densityParams?: DensityParams;
  xTickFormat?: (d: any) => string;
  yTickFormat?: (d: any) => string;
  /**
   * Optional bar-layout mark override. Keeps the bar axes/domains while
   * drawing bar, dot, line, or area marks at each measure value.
   */
  markStyle?: BarLayoutMarkStyle;
}

/**
 * Input for `generatePairChartOptions`. Beyond the data and the two fields,
 * every property is an optional setting forwarded into the `ChartContext`.
 * `markStyle` is excluded because it is derived from `overrides`.
 */
export interface PairChartRequest extends Partial<Omit<ChartContext, 'markStyle'>> {
  data: any[];
  xField: Field | null;
  yField: Field | null;
  overrides?: ChartTypeOverrides;
  /**
   * Draw this mark on the bar layout, with the field opposite the measure as
   * its band axis even when it is continuous. For layers that share a pane with bars.
   */
  bandMark?: BarLayoutMarkStyle;
}

/**
 * Handler function signature for chart type rendering.
 */
export type ChartHandler = (
  data: any[],
  xf: Field,
  yf: Field,
  ctx: ChartContext
) => Plot.PlotOptions;
