// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Field Types
 * Draggable field definitions and related types
 */

import type { Aggregation } from '../aggregations';
import type { WindowCalcType } from '../utils/windowCalcUtils';
import type { ColumnCastConfig } from './query';
import type { SingleFieldZone } from './shelves';

// Single source of truth: the aggregation registry derives this from its keys.
export type { Aggregation } from '../aggregations';
// Likewise derived from the table-calculation registry.
export type { WindowCalcType } from '../utils/windowCalcUtils';

export type FieldType = 'dimension' | 'measure';
export type Flavour = 'discrete' | 'continuous';
export type DataType = 'string' | 'integer' | 'float' | 'datetime';
export type DateTimePart = 'year' | 'month' | 'week' | 'day' | 'weekday' | 'hour' | 'minute' | 'second' | 'millisecond' | 'microsecond' | 'nanosecond';
export type DateTimeMode = 'distinct' | 'timeline';
export type DistributionVariant = 'tick-strip' | 'box-plot' | 'beeswarm';
export type PieVariant = 'pie';

export type DragSource =
  | 'X_AXIS'
  | 'Y_AXIS'
  | 'AVAILABLE_FIELDS'
  | 'FILTER_ZONE'
  | SingleFieldZone
  | 'LABEL_ZONE'
  | 'TOOLTIP_ZONE'
  | 'TABLE_ZONE'
  | 'MEASURE_GROUP';

/** Zones a field can be dragged out of (everything but the field list itself). */
export type RemovableDragSource = Exclude<DragSource, 'AVAILABLE_FIELDS'>;

export interface Field {
  id: string; // A unique ID for each chip instance
  columnName: string;
  type: FieldType;
  aggregation?: Aggregation; // Optional, as dimensions don't have it
  aggregationArg?: string; // Ordering column for arg_max/arg_min ("latest/earliest value by <col>")
  windowCalc?: WindowCalcType; // Optional table calculation (measures only), computed post-aggregation
  valueFormat?: 'percent'; // How to show the values; derived for drawing (see utils/valueFormat.ts), never stored
  binWidth?: number; // Set for bins, whose values are the starts of ranges; derived for drawing (see utils/binningUtils.ts), never stored
  flavour: Flavour;
  dataType: DataType;
  axis?: 'x' | 'y';  // Optional: which axis the field is on (for query optimization)
  dateTimePart?: DateTimePart; // Optional: which datetime part to extract
  dateTimeMode?: DateTimeMode; // Optional: distinct (e.g., 12 months) or timeline (e.g., Mar 2023, Mar 2024)
  castType?: ColumnCastConfig['cast_type']; // Optional: type to cast this column to
  castReplacement?: string; // Optional: pattern to replace before casting (e.g., ',' for thousands separator)
  barSortOrder?: 'none' | 'asc' | 'desc'; // Optional: sort order for bar charts
  // Synthetic field properties (MeasureNames/MeasureValues)
  isSynthetic?: boolean; // Flag for synthetic fields
  syntheticType?: 'MeasureNames' | 'MeasureValues'; // Type of synthetic field
  syntheticGroupId?: string; // Measure group ID for synthetic fields
  isTypeChangeable?: boolean; // Whether type can be changed (false for synthetic fields)
  isFlavourChangeable?: boolean; // Whether flavour can be changed (false for synthetic fields)
  // Virtual column flag (copied from Column when creating Field)
  is_virtual?: boolean; // True if this field comes from a virtual/calculated column
  // Validation flag (set upstream when field no longer exists in schema)
  isInvalid?: boolean; // True if field is invalid (e.g., column removed from table)

  /**
   * When true on an axis shelf pill, the field is grayed out and excluded from
   * query/render (view planner filters it out). Omitted/false = enabled.
   * Only meaningful on X/Y axis instances; cleared when dropped onto other zones.
   */
  disabled?: boolean;
  
  // Source table name (which physical table this column comes from)
  // Set from Column.table_name in multi-table (JOIN) mode
  sourceTable?: string;
  
  // Display alias (user-defined friendly name for UI display only - does not affect SQL queries)
  displayAlias?: string; // Optional custom display name

  /**
   * Text style of the field's values on the Label shelf. Read by the table
   * only, whose cells show each Label field on a line of its own.
   */
  labelBold?: boolean;
  labelItalic?: boolean;
}

/**
 * Per-sheet measure group (Tableau's Measure Values card).
 * Each member is a Field instance; the member's `id` is the stable key used
 * for per-member Field Overrides. The same column may appear multiple times
 * with different aggregations.
 */
export interface MeasureGroup {
  id: string;
  name: string;
  members: Field[];
}

// Per-field chart override configuration
export type DataLabelMode = 'inherit' | 'on' | 'off';
export type UserChartType = 'line' | 'scatter' | 'tick' | 'bar' | 'gantt' | 'cdf' | 'density' | 'pie' | 'table-refactor' | 'heatmap' | 'map';

/** KDE parameters for the density chart type (mirrors overlay density params). */
export interface DensityParams {
  bandwidth?: number;
  thresholds?: number;
  filled?: boolean;
  opacity?: number;
  strokeWidth?: number;
}

export const DEFAULT_DENSITY_PARAMS: DensityParams = {
  bandwidth: 20,
  thresholds: 20,
  filled: true,
  opacity: 0.3,
  strokeWidth: 1.5,
};

/**
 * Map chart settings. `auto` bins lon/lat in the query whenever the map's query
 * aggregates (a measure on color/size/...); `points` never bins. A null width
 * is chosen from the data's extent.
 */
export interface MapChartParams {
  binning: 'auto' | 'points';
  binWidth: number | null;
  /**
   * What the map draws under the data: raster tiles when the server offers
   * them (`appConfig.mapTiles`), else always the bundled country outlines.
   */
  basemap: 'tiles' | 'outlines';
  /**
   * Choropleth (a field on the map's Regions shelf): whether its values name
   * countries or admin-1 regions (states, provinces); `auto` tries countries
   * first. Sheets saved before this existed lack it.
   */
  regionLevel?: MapRegionLevelSetting;
  /** With `regionLevel` 'custom': the user's shape set (utils/mapShapeSets) the values name. */
  shapeSetId?: string | null;
}

/** Region level of a choropleth: fixed, or `auto` (countries, else admin-1 when it matches more values). */
export type MapRegionLevelSetting = 'auto' | 'countries' | 'admin1' | 'custom';

export const DEFAULT_MAP_PARAMS: MapChartParams = {
  binning: 'auto',
  binWidth: null,
  basemap: 'tiles',
  regionLevel: 'auto',
};
/**
 * How a line chart is drawn. `filled` is a line with a fill down to zero: the
 * series are compared, so they overlap. A `stackedArea` shows how the series
 * add up to a total.
 */
export type LineVariant = 'line' | 'filled' | 'stackedArea';

/**
 * Saved by older versions: stacked over a discrete axis, overlapping over a
 * continuous one. Converted on load, see `migrateLineVariant`.
 */
export type LegacyLineVariant = 'area';

/** Filled down to zero, so the value axis has to include it. */
export const fillsToZero = (variant: LineVariant | undefined): boolean => variant === 'filled' || variant === 'stackedArea';

/** How a continuous color field is encoded on line charts. */
export type LineColorMode = 'alongPath' | 'bySeries';

/** Direct labelling of line ends with the color category value. */
export type LineSeriesLabelMode = 'off' | 'end' | 'endInside';
/**
 * Where a chart's value axis starts. `auto`: as the chart type does by itself
 * (bars, areas and marks over a discrete field at zero, other lines and scatter fitted to the data); `zero`:
 * lines and scatter include zero too; `fit`: bars are fitted to the data too
 * (stacked bars and areas keep zero).
 */
export type ValueAxisStart = 'auto' | 'zero' | 'fit';

/** Fixed ends of a value axis, in the measure's own values. An end that is not set stays automatic. */
export interface AxisRange {
  min?: number;
  max?: number;
}

/** Geographic lon/lat bbox (WGS84) for map home or pan/zoom view overrides. */
export type MapViewBounds = [lonMin: number, latMin: number, lonMax: number, latMax: number];

/** Order of the categories of a discrete field, on axes and facets of a sheet. */
export interface CategoryOrder {
  mode: 'asc' | 'desc' | 'manual';
  /**
   * The manual order as value keys (`categoryValueKey`), kept while another mode
   * is active. Values that are not listed follow in ascending order.
   */
  values?: string[];
}

/** Result column of the field -> its order; missing: ascending. */
export type CategoryOrders = Record<string, CategoryOrder>;

export interface FieldOverrideState {
  // Color overrides
  colorFieldId?: string | null;
  colorField?: Field | null;
  colorScheme?: string;
  colorBias?: number;
  colorReversed?: boolean;
  manualColor?: string;

  // Size overrides
  sizeFieldId?: string | null;
  sizeField?: Field | null;
  sizeRange?: [number, number];
  manualSize?: number;

  // Label overrides
  displayLabel?: string;
  dataLabelMode?: DataLabelMode;
  dataLabelFontSize?: number;
  labelFields?: Field[];

  // Chart type override
  chartType?: UserChartType;
  lineVariant?: LineVariant;
  areaFillOpacity?: number;
  /** Fixed line style; read for Measure Values and its members only */
  manualLineStyle?: string;

  /** Where this measure's value axis starts; the sheet setting when unset */
  valueAxisStart?: ValueAxisStart;

  /** Fixed range of this measure's value axis; for Measure Values, of the axis its members share */
  axisRange?: AxisRange;
}

// Query optimization settings
export interface QueryOptimizationSettings {
  maxPointsSingle: number;
  maxPointsFaceted: number;
  maxPointsWithDiscreteColor: number;
  maxPointsBeeswarm: number;
  minPerStratumWithDiscreteColor: number;
  lineBudgetMaxRows: number;
  enableRounding: boolean;
  roundingThresholdLight: number;
  roundingThresholdBalanced: number;
  roundingThresholdAggressive: number;
}
