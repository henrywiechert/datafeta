// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, FieldOverrideState, MeasureGroup, UserChartType, QueryOptimizationSettings, DistributionVariant, LineVariant, LineColorMode, LineSeriesLabelMode, ValueAxisStart, DensityParams, MapChartParams } from '../../types/field';
import { QueryResult } from '../../types/query';
import { FilterConfig, FilterMetadata } from '../../types/filter';
import { OverlayConfig, OverlayType, OverlayParams } from '../../observable-plot-generator/overlays/types';
import type { EventLayerParams } from '../../observable-plot-generator/layers/types';
import type { UndoableSnapshot } from './persistedKeys';

// Define loading operation types
export type LoadingOperationType = 'query' | 'rendering' | 'metadata';

// Axis label styling types
export interface XAxisLabelStyle {
  fontSize: number;  // 8-16, default 10
  orientation: 'horizontal' | 'vertical' | 'angled';  // axis (field-name) label, default 'horizontal'
  categoryOrientation: 'horizontal' | 'vertical' | 'angled';  // category tick labels, default 'vertical'
  heightPx: number | null;  // null = auto-calculate, or manual override
  /** Font size of the category tick labels; missing: DEFAULT_CATEGORY_FONT_PX. */
  categoryFontSize?: number;
}

export interface YAxisLabelStyle {
  fontSize: number;  // 8-16, default 10
  orientation: 'horizontal' | 'vertical';  // default 'vertical'
  widthPx: number | null;  // null = auto-calculate, or manual override
  /** Font size of the category tick labels; missing: DEFAULT_CATEGORY_FONT_PX. */
  categoryFontSize?: number;
}

export interface CategoryTickStyles {
  xHeightPx: number | null; // null = auto-calculate, or manual override
  yWidthPx: number | null;
}

export interface AxisLabelStyles {
  xAxis: XAxisLabelStyle;
  yAxis: YAxisLabelStyle;
}

export type FacetLabelAlign = 'start' | 'center' | 'end';
export type FacetWrapMode = 'wrap' | 'nowrap';

// Facet label styling types
export interface FacetHeaderLabelStyle {
  fontSize: number;  // 8-26, default 12
  fontSizeByDepth?: number[];
  orientation: 'horizontal' | 'vertical';
  orientationByDepth?: Array<'horizontal' | 'vertical'>;
  horizontalAlign?: FacetLabelAlign;
  verticalAlign?: FacetLabelAlign;
  horizontalAlignByDepth?: FacetLabelAlign[];
  verticalAlignByDepth?: FacetLabelAlign[];
}

export interface FacetTopValuesLabelStyle {
  fontSize: number;  // 8-26, default 10
  orientation: 'horizontal' | 'vertical' | 'angled';
  orientationByDepth?: Array<'horizontal' | 'vertical' | 'angled'>;
  heightPx: number | null;  // null = auto (VALUES_BAND_TOP_PX), or manual override
  heightPxByDepth?: Array<number | null>;
  horizontalAlign?: FacetLabelAlign;
  verticalAlign?: FacetLabelAlign;
  horizontalAlignByDepth?: FacetLabelAlign[];
  verticalAlignByDepth?: FacetLabelAlign[];
  wrapMode?: FacetWrapMode;
  wrapModeByDepth?: FacetWrapMode[];
  /** Width (px) of the vertical lines between the facets of each level; missing = 1, 0 = no line. */
  borderWidthByDepth?: number[];
}

export interface FacetLeftValuesLabelStyle {
  fontSize: number;  // 8-26, default 10
  orientation: 'horizontal' | 'vertical';  // default 'horizontal'
  orientationByDepth?: Array<'horizontal' | 'vertical'>;
  widthPx: number | null;  // null = auto (VALUES_BAND_LEFT_PX), or manual override
  widthPxByDepth?: Array<number | null>;
  horizontalAlign?: FacetLabelAlign;
  verticalAlign?: FacetLabelAlign;
  horizontalAlignByDepth?: FacetLabelAlign[];
  verticalAlignByDepth?: FacetLabelAlign[];
  wrapMode?: FacetWrapMode;
  wrapModeByDepth?: FacetWrapMode[];
  /** Width (px) of the horizontal lines between the facets of each level; missing = 1, 0 = no line. */
  borderWidthByDepth?: number[];
}

// Per-band size overrides for table axis-measure value bands (table-refactor).
// `colWidthsPx` sizes Y-measure value columns; `rowHeightsPx` sizes X-measure
// value rows. Each entry is indexed by band order; null/missing = auto default.
export interface MeasureBandSizeStyle {
  colWidthsPx?: Array<number | null>;
  rowHeightsPx?: Array<number | null>;
}

export interface FacetLabelStyles {
  topHeader: FacetHeaderLabelStyle & { heightPx?: number | null };
  topValues: FacetTopValuesLabelStyle;
  leftHeader: FacetHeaderLabelStyle & { widthPx: number | null };
  leftValues: FacetLeftValuesLabelStyle;
  measureBands?: MeasureBandSizeStyle;
}

// Define the state interface
// Note: Metadata (databases, tables, selectedDatabase, selectedTable, availableFields,
// isLoadingMetadata, metadataError) is stored in DataSourceContext, not here.
export interface VisualizationState {
  xAxisFields: Field[];
  yAxisFields: Field[];
  queryResult: QueryResult | null;
  queryError: string | null;
  // Filter states
  filterFields: Field[];
  filterConfigurations: Record<string, FilterConfig>;
  filterMetadata: Record<string, FilterMetadata>;
  appliedFilterConfigurations: Record<string, FilterConfig>;
  // Filter IDs that are temporarily disabled on this sheet (config preserved)
  disabledFilterIds: string[];
  // Filter IDs shown as a control next to the chart on this sheet
  shownFilterIds: string[];
  // Color encoding state
  colorField: Field | null;
  colorScheme: string;
  colorBias: number;
  colorReversed: boolean;
  manualColor: string;
  /** Manual colors of discrete color values: result column -> value key -> color. */
  categoryColors: Record<string, Record<string, string>>;
  /** Which automatic colors discrete values get. */
  categoryColorOrder: import('../../types/channels').CategoryColorOrder;
  /** Orders of discrete fields on axes and facets. */
  categoryOrders: import('../../types').CategoryOrders;
  // Facet background encoding state
  facetBackgroundField: Field | null;
  facetBackgroundScheme: string;
  facetBackgroundOpacity: number;
  // Size encoding state
  sizeField: Field | null;
  sizeRange: [number, number];
  manualSize: number;
  bandThicknessScale: number;
  // Shape encoding state (scatter only, discrete only)
  shapeField: Field | null;
  manualShape: string;
  // Line style encoding (line charts only, discrete only)
  lineStyleField: Field | null;
  manualLineStyle: string;
  // Map region field (map only, discrete only): its values name the regions a choropleth fills
  regionField: Field | null;
  // Map region fill (map with points and a Regions field): colours the regions, Color the points
  regionFillField: Field | null;
  regionFillScheme: string;
  regionFillBias: number;
  regionFillReversed: boolean;
  manualRegionFill: string;
  // Event layer (line and scatter charts, discrete only): the field's values drawn at their position, from their own query
  eventField: Field | null;
  eventLayerParams: EventLayerParams;
  // Label configuration state
  labelFields: Field[];
  labelsEnabled: boolean;
  labelSamplingStrategy: 'auto' | 'all' | 'sample';
  labelSamplingThreshold: number;
  labelSampleEvery: number;
  labelFontSize: number;
  // Tooltip configuration state
  tooltipFields: Field[];
  // Query optimization settings
  optimizationSettings: QueryOptimizationSettings;
  // Axis domain sharing controls
  independentDomains: { x: boolean; y: boolean };
  // Per-field chart overrides
  fieldOverrides: Record<string, FieldOverrideState>;
  // Global chart type override
  globalChartType: UserChartType | null;
  // Table rows view mode (raw data table)
  showTableRows: boolean;
  // Columns shown in the first-class table view (raw rows). Independent of the
  // X/Y/Color/Size chart encodings; sourced from a dedicated "Columns" drop zone.
  tableColumnFields: Field[];
  queryVersion: number;
  /** queryVersion of the last undo/redo restore: fields it put back were not dropped by the user. */
  restoredQueryVersion: number | null;
  // MeasureNames/MeasureValues source tracking
  measureValuesSourceFields: Field[];
  // Measure group (per-sheet, Tableau-like single group); member Field.id is the
  // stable key for per-member Field Overrides.
  measureGroup: MeasureGroup;
  // Axis label styling
  axisLabelStyles: AxisLabelStyles;
  // Category tick label styling
  categoryTickStyles: CategoryTickStyles;
  // Facet label styling
  facetLabelStyles: FacetLabelStyles;
  // Chart area caption (markdown)
  chartCaption: string;
  /** When false, the chart title/caption is hidden to free vertical space. */
  showChartCaption: boolean;
  // Statistical overlays (regression, moving average, Bollinger bands)
  overlays: OverlayConfig[];
  // Chart-type-specific parameters, keyed by chart-type id. New per-chart-type
  // settings should be added to this container rather than as flat fields.
  chartTypeParams: ChartTypeParams;
  /** Where value axes start: per chart type (auto), at zero, or fitted to the data. */
  valueAxisStart: ValueAxisStart;
}

/** Parameters for the line-family chart type (top-level chart type remains 'line'). */
export interface LineChartParams {
  variant: LineVariant;
  areaFillOpacity: number;
  /** Continuous color on line charts: gradient along one path vs one line per value. */
  colorMode: LineColorMode;
  /** Per-series labels drawn at the end of each line. */
  seriesLabels: LineSeriesLabelMode;
}

/** Stacked bars and areas; one setting, so it stays when switching between them. */
export interface StackParams {
  /** Show each part's share of the total (100%) instead of its value. */
  percent: boolean;
}

/** Parameters for the distribution chart type (top-level chart type remains 'tick'). */
export interface DistributionChartParams {
  variant: DistributionVariant;
}

/** Parameters for the 'table-refactor' chart type. */
export interface TableChartParams {
  // Current page index for the pager (0-based). Page size is a global user
  // setting (see useTablePageSize), not per-sheet.
  page: number;
}

/**
 * Per-chart-type parameter container, keyed by chart-type id.
 *
 * Holds settings that only apply to a specific chart type, so that adding a new
 * chart type's parameters does not require a new flat field on
 * VisualizationState.
 *
 * Note: the pan/zoom viewport is intentionally NOT here (nor anywhere in this
 * state) — it is transient view state owned by the chart area's
 * ViewportController, unlike these persisted style params.
 */
export interface ChartTypeParams {
  density: DensityParams;
  line: LineChartParams;
  stack: StackParams;
  distribution: DistributionChartParams;
  table: TableChartParams;
  map: MapChartParams;
}

/** The map region fill's palette settings (its field has its own actions). */
export type RegionFillStyle = Partial<Pick<VisualizationState, 'regionFillScheme' | 'regionFillBias' | 'regionFillReversed' | 'manualRegionFill'>>;

// Define action types
// Note: Metadata actions (SET_AVAILABLE_FIELDS, SET_DATABASES, SET_TABLES, SET_SELECTED_DATABASE,
// SET_SELECTED_TABLE, SET_LOADING_METADATA, SET_METADATA_ERROR) have been removed.
// Metadata is now managed exclusively by DataSourceContext.
export type VisualizationAction =
  // Axis actions
  | { type: 'SET_X_AXIS_FIELDS'; payload: Field[] }
  | { type: 'SET_Y_AXIS_FIELDS'; payload: Field[] }
  | { type: 'SWAP_AXIS_FIELDS' }
  | { type: 'MOVE_FIELD_BETWEEN_AXES'; payload: { fieldId: string; fromAxis: 'x' | 'y'; toAxis: 'x' | 'y'; insertIndex?: number } }
  | { type: 'UPDATE_FIELD'; payload: Field }
  | { type: 'SET_QUERY_RESULT'; payload: QueryResult | null }
  | { type: 'SET_QUERY_ERROR'; payload: string | null }
  | { type: 'RESET_STATE' }
  // Reset query state only (used on connection change without clearing visualization config)
  | { type: 'RESET_QUERY_STATE' }
  // Loading actions live in loadingStore (see LoadingAction)
  // Filter actions
  | { type: 'SET_FILTER_FIELDS'; payload: Field[] }
  | { type: 'SET_FILTER_CONFIGURATION'; payload: { fieldId: string; config: FilterConfig } }
  | { type: 'SET_AND_APPLY_FILTER_CONFIGURATION_SILENT'; payload: { fieldId: string; config: FilterConfig } }
  | { type: 'SET_FILTER_METADATA'; payload: { fieldId: string; metadata: FilterMetadata } }
  | { type: 'REMOVE_FILTER_CONFIGURATION_SILENT'; payload: string }
  | { type: 'REMOVE_FILTER_CONFIGURATION'; payload: string }
  | { type: 'APPLY_FILTERS' }
  | { type: 'TOGGLE_FILTER_DISABLED'; payload: string }
  | { type: 'TOGGLE_FILTER_SHOWN'; payload: string }
  // Color encoding actions
  | { type: 'SET_COLOR_FIELD'; payload: Field | null }
  | { type: 'SET_COLOR_SCHEME'; payload: string }
  | { type: 'SET_COLOR_BIAS'; payload: number }
  | { type: 'SET_COLOR_REVERSED'; payload: boolean }
  | { type: 'SET_MANUAL_COLOR'; payload: string }
  /** Set (color) or clear (null) the manual colors of values of one color field. */
  | { type: 'SET_CATEGORY_COLORS'; payload: { fieldKey: string; colors: Record<string, string | null> } }
  | { type: 'SET_CATEGORY_COLOR_ORDER'; payload: import('../../types/channels').CategoryColorOrder }
  | { type: 'RESET_CATEGORY_COLORS'; payload: { fieldKey: string } }
  | { type: 'REMOVE_COLOR_FIELD' }
  // Facet background encoding actions
  | { type: 'SET_FACET_BACKGROUND_FIELD'; payload: Field | null }
  | { type: 'SET_FACET_BACKGROUND_SCHEME'; payload: string }
  | { type: 'SET_FACET_BACKGROUND_OPACITY'; payload: number }
  | { type: 'REMOVE_FACET_BACKGROUND_FIELD' }
  // Size encoding actions
  | { type: 'SET_SIZE_FIELD'; payload: Field | null }
  | { type: 'SET_SIZE_RANGE'; payload: [number, number] }
  | { type: 'SET_MANUAL_SIZE'; payload: number }
  | { type: 'SET_BAND_THICKNESS_SCALE'; payload: number }
  | { type: 'REMOVE_SIZE_FIELD' }
  // Shape encoding actions (scatter only, discrete only)
  | { type: 'SET_SHAPE_FIELD'; payload: Field | null }
  | { type: 'SET_MANUAL_SHAPE'; payload: string }
  | { type: 'REMOVE_SHAPE_FIELD' }
  // Line style encoding actions (line charts only, discrete only)
  | { type: 'SET_LINE_STYLE_FIELD'; payload: Field | null }
  | { type: 'SET_MANUAL_LINE_STYLE'; payload: string }
  | { type: 'REMOVE_LINE_STYLE_FIELD' }
  // Map region field (map only, discrete only)
  | { type: 'SET_REGION_FIELD'; payload: Field | null }
  | { type: 'REMOVE_REGION_FIELD' }
  // Map region fill (map with points and a Regions field)
  | { type: 'SET_REGION_FILL_FIELD'; payload: Field | null }
  | { type: 'REMOVE_REGION_FILL_FIELD' }
  | { type: 'UPDATE_REGION_FILL_STYLE'; payload: RegionFillStyle }
  // Event layer (line and scatter charts, discrete only)
  | { type: 'SET_EVENT_FIELD'; payload: Field | null }
  | { type: 'REMOVE_EVENT_FIELD' }
  | { type: 'UPDATE_EVENT_LAYER_PARAMS'; payload: Partial<EventLayerParams> }
  // Label actions
  | { type: 'SET_LABEL_FIELDS'; payload: Field[] }
  | { type: 'ADD_LABEL_FIELD'; payload: Field }
  | { type: 'REMOVE_LABEL_FIELD'; payload: string }
  | { type: 'SET_LABELS_ENABLED'; payload: boolean }
  | { type: 'SET_LABEL_SAMPLING_STRATEGY'; payload: 'auto' | 'all' | 'sample' }
  | { type: 'SET_LABEL_SAMPLING_THRESHOLD'; payload: number }
  | { type: 'SET_LABEL_SAMPLE_EVERY'; payload: number }
  | { type: 'SET_LABEL_FONT_SIZE'; payload: number }
  // Tooltip actions
  | { type: 'SET_TOOLTIP_FIELDS'; payload: Field[] }
  | { type: 'ADD_TOOLTIP_FIELD'; payload: Field }
  | { type: 'REMOVE_TOOLTIP_FIELD'; payload: string }
  // Axis domain sharing actions
  | { type: 'SET_INDEPENDENT_DOMAIN'; payload: { axis: 'x' | 'y'; independent: boolean } }
  // Per-field chart override actions
  | { type: 'SET_FIELD_OVERRIDES'; payload: Record<string, FieldOverrideState> }
  | { type: 'UPDATE_FIELD_OVERRIDE'; payload: { fieldId: string; override: Partial<FieldOverrideState> } }
  | { type: 'CLEAR_FIELD_OVERRIDE'; payload: { fieldId: string } }
  // Global chart type action
  | { type: 'SET_GLOBAL_CHART_TYPE'; payload: UserChartType | null }
  | { type: 'SET_LINE_VARIANT'; payload: LineVariant }
  | { type: 'SET_STACK_PERCENT'; payload: boolean }
  | { type: 'SET_AREA_FILL_OPACITY'; payload: number }
  | { type: 'SET_LINE_COLOR_MODE'; payload: LineColorMode }
  | { type: 'SET_LINE_SERIES_LABELS'; payload: LineSeriesLabelMode }
  | { type: 'SET_VALUE_AXIS_START'; payload: ValueAxisStart }
  | { type: 'SET_DISTRIBUTION_VARIANT'; payload: DistributionVariant }
  // Table-refactor pagination
  | { type: 'SET_TABLE_PAGE'; payload: number }
  // Table rows view mode action
  | { type: 'SET_SHOW_TABLE_ROWS'; payload: boolean }
  // Table view column list action
  | { type: 'SET_TABLE_COLUMN_FIELDS'; payload: Field[] }
  // Query optimization settings
  | { type: 'SET_QUERY_OPTIMIZATION_SETTINGS'; payload: QueryOptimizationSettings }
  | { type: 'UPDATE_QUERY_OPTIMIZATION_SETTINGS'; payload: Partial<QueryOptimizationSettings> }
  // Undo/Redo actions. The payload is derived from PERSISTED_STATE_KEYS so the
  // captured snapshot, this action type, and the restore reducer stay in sync.
  | { type: 'RESTORE_UNDOABLE_STATE'; payload: UndoableSnapshot }
  // Multi-table actions
  | { type: 'TABLE_JOINS_UNIONS_MODIFIED' }
  // Query refresh action (used after metadata loads to trigger query execution)
  | { type: 'FORCE_QUERY_REFRESH' }
  // MeasureNames/MeasureValues source tracking actions
  | { type: 'SET_MEASURE_VALUES_SOURCE_FIELDS'; payload: Field[] }
  // Measure group actions (per-sheet scope)
  | { type: 'SET_MEASURE_GROUP_MEMBERS'; payload: Field[] }
  | { type: 'ADD_MEASURE_GROUP_MEMBER'; payload: Field }
  | { type: 'UPDATE_MEASURE_GROUP_MEMBER'; payload: Field }
  | { type: 'REMOVE_MEASURE_GROUP_MEMBERS'; payload: string[] }
  // Fill an empty group (MeasureValues dropped on an axis with no members yet).
  // Does not bump queryVersion: dispatched from the query-execution effect.
  | { type: 'POPULATE_MEASURE_GROUP'; payload: Field[] }
  // Drop members whose column no longer exists after a schema change.
  | { type: 'PRUNE_MEASURE_GROUP_MEMBERS'; payload: { validMeasureNames: string[] } }
  | {
      type: 'VALIDATE_ALL_FIELDS';
      payload: { validNames: string[]; validMeasureNames: string[] };
    }
  | { type: 'RENAME_MEASURE_GROUP'; payload: string }
  | { type: 'CLEAR_MEASURE_GROUP' }
  // Cache restore action (used when switching sheets with cached data)
  | { type: 'RESTORE_CACHED_QUERY_RESULT'; payload: QueryResult }
  // Order of categories. Does not bump queryVersion: only the drawing changes.
  | {
      type: 'SET_CATEGORY_ORDER';
      payload: {
        /** Result column of the field. */
        fieldKey: string;
        order: import('../../types').CategoryOrder;
        /** Measures the categories were sorted by; that sort is turned off. */
        measureIds?: string[];
      };
    }
  /** Sort the categories by the first of these measures; the others stop sorting. */
  | { type: 'SORT_CATEGORIES_BY_VALUE'; payload: { measureIds: string[]; direction: 'asc' | 'desc' } }
  // Axis label styling actions
  | { type: 'SET_X_AXIS_LABEL_STYLE'; payload: Partial<XAxisLabelStyle> }
  | { type: 'SET_Y_AXIS_LABEL_STYLE'; payload: Partial<YAxisLabelStyle> }
  // Category tick styling actions
  | { type: 'SET_CATEGORY_X_HEIGHT_PX'; payload: number | null }
  | { type: 'SET_CATEGORY_Y_WIDTH_PX'; payload: number | null }
  // Facet label styling actions
  | { type: 'SET_FACET_TOP_HEADER_STYLE'; payload: Partial<FacetHeaderLabelStyle & { heightPx: number | null }> }
  | { type: 'SET_FACET_TOP_VALUES_STYLE'; payload: Partial<FacetTopValuesLabelStyle> }
  | { type: 'SET_FACET_TOP_VALUES_DEPTH_HEIGHT'; payload: { depthIndex: number; heightPx: number | null } }
  | { type: 'SET_FACET_LEFT_HEADER_STYLE'; payload: Partial<FacetHeaderLabelStyle & { widthPx: number | null }> }
  | { type: 'SET_FACET_LEFT_VALUES_STYLE'; payload: Partial<FacetLeftValuesLabelStyle> }
  | { type: 'SET_FACET_LEFT_VALUES_DEPTH_WIDTH'; payload: { depthIndex: number; widthPx: number | null } }
  // Table axis-measure value band sizing
  | { type: 'SET_MEASURE_BAND_COL_WIDTH'; payload: { bandIndex: number; widthPx: number | null } }
  | { type: 'SET_MEASURE_BAND_ROW_HEIGHT'; payload: { bandIndex: number; heightPx: number | null } }
  // Chart caption actions
  | { type: 'SET_CHART_CAPTION'; payload: string }
  | { type: 'SET_SHOW_CHART_CAPTION'; payload: boolean }
  // Overlay actions
  | { type: 'SET_OVERLAYS'; payload: OverlayConfig[] }
  | { type: 'TOGGLE_OVERLAY'; payload: { type: OverlayType; enabled: boolean } }
  | { type: 'UPDATE_OVERLAY_PARAMS'; payload: { type: OverlayType; params: Partial<OverlayParams> } }
  | { type: 'UPDATE_OVERLAY'; payload: { type: OverlayType; config: Partial<Omit<OverlayConfig, 'type'>> } }
  | { type: 'SET_DENSITY_PARAMS'; payload: DensityParams }
  | { type: 'UPDATE_DENSITY_PARAMS'; payload: Partial<DensityParams> }
  | { type: 'UPDATE_MAP_PARAMS'; payload: Partial<MapChartParams> };

// Helper type for reducer functions
export type ReducerFn = (state: VisualizationState, action: VisualizationAction) => VisualizationState;

