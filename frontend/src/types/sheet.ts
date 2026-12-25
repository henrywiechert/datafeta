// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Sheet Types
 * Multi-sheet workspace and visualization state
 */

import { Field, FieldOverrideState, MeasureGroup, UserChartType, QueryOptimizationSettings, DistributionVariant, LineVariant } from './field';
import { FilterConfig } from './filter';
import { VirtualColumnDefinition } from './virtualColumn';
import { Dashboard, DashboardLayoutOp } from './dashboard';

// --- Axis/Facet Label Styling Types --- //

export interface XAxisLabelStyle {
  fontSize: number;
  orientation: 'horizontal' | 'vertical' | 'angled';  // axis (field-name) label
  categoryOrientation: 'horizontal' | 'vertical' | 'angled';  // category tick labels
  heightPx: number | null;
  /** Font size of the category tick labels; missing: DEFAULT_CATEGORY_FONT_PX. */
  categoryFontSize?: number;
}

export interface YAxisLabelStyle {
  fontSize: number;
  orientation: 'horizontal' | 'vertical';
  widthPx: number | null;
  /** Font size of the category tick labels; missing: DEFAULT_CATEGORY_FONT_PX. */
  categoryFontSize?: number;
}

export interface AxisLabelStyles {
  xAxis: XAxisLabelStyle;
  yAxis: YAxisLabelStyle;
}

export interface FacetHeaderLabelStyle {
  fontSize: number;
  fontSizeByDepth?: number[];
  orientation: 'horizontal' | 'vertical';
  orientationByDepth?: Array<'horizontal' | 'vertical'>;
  horizontalAlign?: 'start' | 'center' | 'end';
  verticalAlign?: 'start' | 'center' | 'end';
  horizontalAlignByDepth?: Array<'start' | 'center' | 'end'>;
  verticalAlignByDepth?: Array<'start' | 'center' | 'end'>;
}

export interface FacetTopValuesLabelStyle {
  fontSize: number;
  orientation: 'horizontal' | 'vertical' | 'angled';
  orientationByDepth?: Array<'horizontal' | 'vertical' | 'angled'>;
  heightPx: number | null;
  heightPxByDepth?: Array<number | null>;
  horizontalAlign?: 'start' | 'center' | 'end';
  verticalAlign?: 'start' | 'center' | 'end';
  horizontalAlignByDepth?: Array<'start' | 'center' | 'end'>;
  verticalAlignByDepth?: Array<'start' | 'center' | 'end'>;
  wrapMode?: 'wrap' | 'nowrap';
  wrapModeByDepth?: Array<'wrap' | 'nowrap'>;
}

export interface FacetLeftValuesLabelStyle {
  fontSize: number;
  orientation: 'horizontal' | 'vertical';
  orientationByDepth?: Array<'horizontal' | 'vertical'>;
  widthPx: number | null;
  widthPxByDepth?: Array<number | null>;
  horizontalAlign?: 'start' | 'center' | 'end';
  verticalAlign?: 'start' | 'center' | 'end';
  horizontalAlignByDepth?: Array<'start' | 'center' | 'end'>;
  verticalAlignByDepth?: Array<'start' | 'center' | 'end'>;
  wrapMode?: 'wrap' | 'nowrap';
  wrapModeByDepth?: Array<'wrap' | 'nowrap'>;
}

export interface FacetLabelStyles {
  topHeader: FacetHeaderLabelStyle & { heightPx?: number | null };
  topValues: FacetTopValuesLabelStyle;
  leftHeader: FacetHeaderLabelStyle & { widthPx: number | null };
  leftValues: FacetLeftValuesLabelStyle;
}

// --- Visualization State Snapshot --- //

export interface VisualizationStateSnapshot {
  xAxisFields: Field[];
  yAxisFields: Field[];
  filterFields: Field[];
  filterConfigurations: Record<string, FilterConfig>;
  appliedFilterConfigurations: Record<string, FilterConfig>;
  colorField: Field | null;
  colorScheme: string;
  colorBias: number;
  colorReversed?: boolean;
  manualColor?: string;
  categoryColors?: Record<string, Record<string, string>>;
  /** Missing in sheets saved before the setting existed: 'stable' */
  categoryColorOrder?: import('./channels').CategoryColorOrder;
  /** Orders of discrete fields on axes and facets. */
  categoryOrders?: import('./field').CategoryOrders;
  sizeField: Field | null;
  sizeRange: [number, number];
  manualSize: number;
  labelFields?: Field[];
  labelsEnabled?: boolean;
  labelSamplingStrategy?: 'auto' | 'all' | 'sample';
  labelSamplingThreshold?: number;
  labelSampleEvery?: number;
  bandThicknessScale?: number;
  independentDomains?: { x: boolean; y: boolean };
  fieldOverrides?: Record<string, FieldOverrideState>;
  globalChartType?: UserChartType | null;
  /** @deprecated Persisted in older sheets; now stored under `chartTypeParams.line.variant`. Kept for backward-compatible load/migration. */
  lineVariant?: LineVariant;
  /** @deprecated Persisted in older sheets; now stored under `chartTypeParams.line.areaFillOpacity`. */
  areaFillOpacity?: number;
  /** @deprecated Persisted in older sheets; now stored under `chartTypeParams.distribution.variant`. */
  distributionVariant?: DistributionVariant;
  /** @deprecated Persisted in older sheets; now stored under `chartTypeParams.table.page`. */
  tablePage?: number;
  showTableRows?: boolean;
  // Columns shown in the first-class table view (raw rows)
  tableColumnFields?: Field[];
  selectedChartType?: UserChartType | 'auto';
  virtualColumns?: VirtualColumnDefinition[];
  virtualColumnFieldPreferences?: Record<string, { type?: 'dimension' | 'measure'; flavour?: 'discrete' | 'continuous'; aggregation?: string }>;
  tooltipFields?: Field[];
  optimizationSettings?: QueryOptimizationSettings;
  /** @deprecated Persisted in older sheets; now stored as `measureGroup`. Kept for backward-compatible load/migration. */
  measureGroupFields?: Field[];
  measureGroup?: MeasureGroup;
  axisLabelStyles?: AxisLabelStyles;
  categoryTickStyles?: import('../contexts/VisualizationContext/types').CategoryTickStyles;
  facetLabelStyles?: FacetLabelStyles;
  // Facet background encoding
  facetBackgroundField?: Field | null;
  facetBackgroundScheme?: string;
  facetBackgroundOpacity?: number;
  // Chart area caption (markdown)
  chartCaption?: string;
  /** When false, the chart title/caption is hidden. Defaults to false for new sheets. */
  showChartCaption?: boolean;
  // Shape encoding (scatter only, discrete only)
  shapeField?: Field | null;
  manualShape?: string;
  // Line style encoding (line charts only, discrete only)
  lineStyleField?: Field | null;
  manualLineStyle?: string;
  // Map region field (map only, discrete only)
  regionField?: Field | null;
  // Map region fill (map with points and a Regions field)
  regionFillField?: Field | null;
  regionFillScheme?: string;
  regionFillBias?: number;
  regionFillReversed?: boolean;
  manualRegionFill?: string;
  // Event layer (line and scatter charts, discrete only)
  eventField?: Field | null;
  eventLayerParams?: import('../observable-plot-generator/layers/types').EventLayerParams;
  // Data label styling
  labelFontSize?: number;
  // Statistical overlays
  overlays?: import('../observable-plot-generator/overlays/types').OverlayConfig[];
  // Per-chart-type parameter container (density KDE settings, etc.)
  chartTypeParams?: import('../contexts/VisualizationContext/types').ChartTypeParams;
  // Where value axes start (bars from zero or fitted, lines from zero)
  valueAxisStart?: import('./field').ValueAxisStart;
  // Filter IDs that are temporarily disabled on this sheet (config preserved)
  disabledFilterIds?: string[];
  // Filter IDs shown as a control next to the chart on this sheet
  shownFilterIds?: string[];
}

// --- Sheet Types --- //

/**
 * Per-sheet panel layout (resize handle positions).
 *
 * Stored on the Sheet directly rather than inside `visualizationState` so it is
 * restored when switching sheets but intentionally kept OUT of visualization
 * snapshots (it's cosmetic UI chrome, not part of the chart definition).
 * All fields are optional; missing values fall back to component defaults.
 */
export interface SheetPanelLayout {
  /**
   * Left (Fields) panel size as a percentage of the horizontal panel group.
   * Holds the last *expanded* size, so collapsing and expanding round-trips.
   */
  leftPanelSize?: number;
  /** Middle (Properties) panel size as a percentage of the horizontal panel group. */
  middlePanelSize?: number;
  /** Left (Fields) panel collapsed to its rail. */
  leftPanelCollapsed?: boolean;
  /** Middle (Properties) panel collapsed to its rail. */
  middlePanelCollapsed?: boolean;
  /**
   * Legend stack width in pixels. Holds the last *expanded* width, so
   * collapsing and expanding round-trips.
   */
  legendWidth?: number;
  /** Legend column collapsed to its rail. Shared by the editor and dashboard tiles. */
  legendCollapsed?: boolean;
  /** Debug view height in pixels. */
  debugHeight?: number;
  /** User-dragged uniform facet cell size; only applies while the grid layout signature matches. */
  cellSizes?: SheetCellSizes;
}

export interface SheetCellSizes {
  width: number | null;
  height: number | null;
  layoutSignature: string;
}

export interface Sheet {
  id: string;
  name: string;
  visualizationState: VisualizationStateSnapshot;
  /** Per-sheet resize handle positions. Not part of the visualization snapshot. */
  panelLayout?: SheetPanelLayout;
  createdAt: number;
  lastModified: number;
}

export interface SheetManagerState {
  sheets: Sheet[];
  activeSheetId: string;
  nextSheetNumber: number;
  dashboards: Dashboard[];
  /** Dashboard shown instead of the active sheet's editor; null while a sheet is shown. */
  activeDashboardId: string | null;
  nextDashboardNumber: number;
}

export type SheetAction =
  | { type: 'ADD_SHEET'; payload?: Partial<Sheet> }
  | { type: 'REMOVE_SHEET'; payload: string }
  | { type: 'RENAME_SHEET'; payload: { id: string; name: string } }
  | { type: 'SET_ACTIVE_SHEET'; payload: string }
  | { type: 'UPDATE_SHEET_STATE'; payload: { id: string; state: Partial<VisualizationStateSnapshot> } }
  | { type: 'UPDATE_SHEET_PANEL_LAYOUT'; payload: { id: string; layout: Partial<SheetPanelLayout> } }
  | { type: 'DUPLICATE_SHEET'; payload: string }
  | { type: 'REORDER_TAB'; payload: { kind: 'sheet' | 'dashboard'; id: string; targetId: string } }
  | { type: 'LOAD_SHEETS'; payload: Sheet[] }
  | { type: 'RESET_WORKSPACE' }
  | { type: 'ADD_FILTER_TO_ALL_SHEETS'; payload: { field: Field; config: FilterConfig } }
  | { type: 'REMOVE_FILTER_FROM_ALL_SHEETS'; payload: { fieldId: string } }
  | { type: 'ADD_DASHBOARD' }
  | { type: 'REMOVE_DASHBOARD'; payload: string }
  | { type: 'RENAME_DASHBOARD'; payload: { id: string; name: string } }
  | { type: 'SET_ACTIVE_DASHBOARD'; payload: string }
  | { type: 'UPDATE_DASHBOARD_LAYOUT'; payload: { id: string; op: DashboardLayoutOp } }
  | { type: 'LOAD_DASHBOARDS'; payload: { dashboards: Dashboard[]; activeDashboardId?: string | null } };
