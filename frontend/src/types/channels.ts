// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Visual encoding channels
 *
 * Groups the per-channel state fields that flow from VisualizationState through
 * the propagation pipeline (ChartArea → useChartGeneration / useQueryExecution).
 *
 * The flat VisualizationState and its reducer are intentionally unchanged.
 * Use useChannels() to assemble this object from state in one place.
 */

import { Field } from './field';
import type { EventLayerParams } from '../observable-plot-generator/layers/types';

export interface ColorChannel {
  field: Field | null;
  scheme: string;
  bias: number;
  reversed: boolean;
  manual: string;
  /** Per-value colors of a discrete color field; see categoryColors.ts. */
  categories?: CategoryColors;
}

/**
 * How the values of a discrete color field get their automatic colors.
 * `palette`: in the order of the palette, by position among the values shown.
 * `stable`: by position among all values of the field, so filtering does not change them.
 */
export type CategoryColorOrder = 'palette' | 'stable';

/** Colors for the values of one discrete color field. */
export interface CategoryColors {
  /** Result column of the field these apply to; any other field ignores them. */
  fieldKey: string;
  /** Manual colors by value key (`categoryValueKey`). */
  manual: Record<string, string>;
  /**
   * All values of the field, sorted; a value's position is its palette slot.
   * 'too-many': the field has too many values to list; a hash of each value is its slot.
   * Null in palette order and while unknown: the slots are the positions among the visible values.
   */
  allValues: any[] | 'too-many' | null;
}

export interface SizeChannel {
  field: Field | null;
  range: [number, number];
  manual: number;
  bandThicknessScale: number;
}

export interface ShapeChannel {
  field: Field | null;
  manual: string;
}

export interface LineStyleChannel {
  field: Field | null;
  manual: string;
}

/** Map only: the field whose values name the regions a choropleth fills. */
export interface RegionChannel {
  field: Field | null;
}

/** Line and scatter charts: the field whose values are drawn as events on the continuous axis. */
export interface EventChannel {
  field: Field | null;
  params: EventLayerParams;
}

export interface LabelChannel {
  fields: Field[];
  enabled: boolean;
  samplingStrategy: 'auto' | 'all' | 'sample';
  samplingThreshold: number;
  sampleEvery: number;
  fontSize: number;
}

export interface TooltipChannel {
  fields: Field[];
}

export interface FacetBackgroundChannel {
  field: Field | null;
  scheme: string;
  opacity: number;
}

export interface Channels {
  color: ColorChannel;
  size: SizeChannel;
  shape: ShapeChannel;
  lineStyle: LineStyleChannel;
  region: RegionChannel;
  /** Map only, points on regions: colours the regions under the points (Color colours the points). */
  regionFill: ColorChannel;
  event: EventChannel;
  label: LabelChannel;
  tooltip: TooltipChannel;
  facetBackground: FacetBackgroundChannel;
}
