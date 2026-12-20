// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  DistributionVariant,
  Field,
  FieldOverrideState,
  FilterConfig,
  MapChartParams,
  UserChartType,
  VirtualColumnDefinition,
} from '../types';
import type { MapBinningSpec, MapViewBinning } from './mapBinning';
import type { MapRegionLayerSpec } from './mapRegionLayer';
import type { EncodingFields } from '../utils/encodingFields';

export type ViewGrain =
  | 'rawRows'
  | 'grouped'
  | 'cdf'
  | 'boxPlotSummary'
  | 'measureGroupLongForm';

export type DomainPolicyMode =
  | 'shared'
  | 'independent'
  | 'perFacet'
  | 'measureGroupShared';

export interface AxisFieldSet {
  x: Field[];
  y: Field[];
}

export interface PanePartitionSpec {
  rows: Field[];
  columns: Field[];
}

export interface InPaneAxesSpec {
  x: Field[];
  y: Field[];
}

export interface EncodingSpec {
  color: Field | null;
  size: Field | null;
  shape: Field | null;
  label: Field[];
  tooltip: Field[];
  facetBackground: Field | null;
}

export interface DomainPolicySpec {
  x: DomainPolicyMode;
  y: DomainPolicyMode;
}

export interface MarkFamilyMemberSpec {
  field: Field;
  valueAxis: 'x' | 'y' | null;
  aggregation?: Field['aggregation'];
  markType?: UserChartType;
  manualColor?: string;
  colorField?: Field | null;
  sizeField?: Field | null;
  labelFields?: Field[];
  domainPolicy?: DomainPolicyMode;
}

export type MarkFamilyCompatibilitySeverity = 'error' | 'warning';

export interface MarkFamilyCompatibilityIssue {
  code:
    | 'measure_values_missing'
    | 'too_few_measures'
    | 'non_measure_member'
    | 'non_continuous_member'
    | 'unsupported_mark_type'
    | 'independent_comparison_domain';
  severity: MarkFamilyCompatibilitySeverity;
  message: string;
}

export interface MeasureGroupSpec {
  kind: 'measureGroup';
  fields: Field[];
  members: MarkFamilyMemberSpec[];
  usesSyntheticMeasureValues: boolean;
  valueAxis: 'x' | 'y' | null;
  comparisonAxis: 'x' | 'y' | null;
  comparisonFields: Field[];
  domainPolicy: {
    comparison: DomainPolicyMode;
    value: DomainPolicyMode;
  };
  compatibility: {
    canSharePane: boolean;
    reasons: string[];
    issues: MarkFamilyCompatibilityIssue[];
  };
}

export type SelectionKind = 'range' | 'category' | 'markSet' | 'rowSet';

export interface SelectionSpec {
  id: string;
  kind: SelectionKind;
  source: 'brush' | 'click' | 'external';
  field?: Field;
  filter?: FilterConfig;
  appliesAsFilter: boolean;
}

export interface ViewSpec {
  axes: AxisFieldSet;
  panePartition: PanePartitionSpec;
  inPaneAxes: InPaneAxesSpec;
  encodings: EncodingSpec;
  grain: ViewGrain;
  domainPolicy: DomainPolicySpec;
  measureGroups: MeasureGroupSpec[];
  selections: SelectionSpec[];
  queryFields: Field[];
  queryMode: 'raw' | 'aggregated' | 'cdf' | 'box_plot';
  /**
   * Map only: lon/lat are binned in the query (see mapBinning.ts). With a
   * width, `queryFields` group by the hidden bin columns instead of lon/lat;
   * a null width is not known yet, and the query waits for it.
   */
  mapBinning?: MapBinningSpec;
  /**
   * Map only, not binned: the lon/lat of its points. A zoomed-in view carries a
   * region (and a width, only for identity) that limits the query to what is
   * visible, so the point budget is spent there instead of on the whole data.
   */
  mapPoints?: MapBinningSpec;
  /**
   * Map only, points and a Regions field: the regions are filled from a side
   * query (see mapRegionLayer.ts), and `queryFields` leave out the Regions and
   * Fill by fields.
   */
  mapRegionLayer?: MapRegionLayerSpec;
  chart: {
    globalChartType?: UserChartType | null;
    distributionVariant?: DistributionVariant;
  };
}

export interface BuildViewSpecInput extends EncodingFields {
  xAxisFields: Field[];
  yAxisFields: Field[];
  filterConfigurations?: Record<string, FilterConfig>;
  appliedFilterConfigurations?: Record<string, FilterConfig>;
  labelFields?: Field[];
  tooltipFields?: Field[];
  /** Members of the sheet's measure group (member Field.id keys per-member overrides). */
  measureGroupMembers?: Field[];
  measureValuesSourceFields?: Field[];
  additionalColorFields?: Field[];
  additionalSizeFields?: Field[];
  additionalLabelFields?: Field[];
  fieldOverrides?: Record<string, FieldOverrideState>;
  globalChartType?: UserChartType | null;
  distributionVariant?: DistributionVariant;
  independentDomains?: { x?: boolean; y?: boolean };
  /** Map chart settings (binning mode and fixed width). */
  mapParams?: MapChartParams;
  /** Automatic map bin width once known (from the data's extent); ignored for a fixed width. */
  mapAutoBinWidth?: number | null;
  /**
   * A zoomed-in map's finer automatic bins (from the view): replaces the
   * automatic width and limits the query to the region. Ignored for a fixed width.
   */
  mapViewBinning?: MapViewBinning | null;
  /** Virtual columns: a map's lon/lat can be the user's binned columns. */
  virtualColumns?: VirtualColumnDefinition[];
}

export interface RenderPlan {
  panePartition: PanePartitionSpec;
  inPaneAxes: InPaneAxesSpec;
  domainPolicy: DomainPolicySpec;
  facetFields: Field[];
}
