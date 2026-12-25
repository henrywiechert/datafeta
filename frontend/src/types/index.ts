// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Types Index
 * 
 * Centralized exports for all type definitions.
 * Import from here for convenience: import { Field, QueryResult } from '../types';
 */

// Database and metadata types
export type { Database, Table, Column } from './database';

// Virtual column types
export type { BinnedFieldDefinition, VirtualColumnDefinition } from './virtualColumn';

// Field profile ("Quick View") types
export type {
  ProfileKind,
  FieldProfileRequest,
  TopValue,
  HistogramBin,
  NumericProfile,
  StringProfile,
  DatetimeBucket,
  DatetimeGap,
  DatetimeProfile,
  FieldProfile,
} from './fieldProfile';

// Multi-table support types
export type {
  ForeignKeyRelationship,
  TableJoinDefinition,
  UnionTableDefinition,
  VirtualTableDefinition,
  TableRelationshipsResponse,
  SuggestedJoinsResponse,
  SuggestedUnionsResponse,
  MergedColumnsResponse,
} from './multiTable';

// Kaggle types
export type {
  KaggleDataset,
  KaggleFile,
  KaggleSearchResponse,
  KaggleFilesResponse,
} from './kaggle';

// HuggingFace types
export type {
  HuggingFaceDataset,
  HuggingFaceSplit,
  HuggingFaceSearchResponse,
  HuggingFaceSplitsResponse,
} from './huggingface';

// InfluxDB types
export type {
  InfluxAuthMode,
  InfluxTimeMode,
  InfluxServerRequest,
  InfluxMeasurement,
  InfluxDatabasesResponse,
  InfluxMeasurementsResponse,
} from './influxdb';

// Connection types
export { CONNECTION_TYPES } from './connection';
export type {
  ConnectionType,
  ConnectionDetails,
  DatabaseListResponse,
  TableListResponse,
  ColumnListResponse,
  PatternMode,
  TableReference,
  PatternMatchedDatabaseTables,
  ClickHousePatternPreviewRequest,
  ClickHousePatternPreviewResponse,
  StagedPart,
  StagedUpload,
  StagedSelection,
} from './connection';

// Field types
export type {
  FieldType,
  Aggregation,
  WindowCalcType,
  Flavour,
  DataType,
  DateTimePart,
  DateTimeMode,
  LineVariant,
  LineColorMode,
  LineSeriesLabelMode,
  ValueAxisStart,
  CategoryOrder,
  CategoryOrders,
  AxisRange,
  DistributionVariant,
  PieVariant,
  DragSource,
  RemovableDragSource,
  Field,
  MeasureGroup,
  DataLabelMode,
  UserChartType,
  DensityParams,
  MapChartParams,
  MapRegionLevelSetting,
  MapViewBounds,
  FieldOverrideState,
  QueryOptimizationSettings,
} from './field';

export { DEFAULT_DENSITY_PARAMS, DEFAULT_MAP_PARAMS } from './field';

// Visual encoding channel types
export type {
  ColorChannel,
  CategoryColors,
  SizeChannel,
  ShapeChannel,
  LineStyleChannel,
  RegionChannel,
  LabelChannel,
  TooltipChannel,
  FacetBackgroundChannel,
  Channels,
} from './channels';

// Query types
export type {
  ColumnCastConfig,
  ColumnCasts,
  Measure,
  WindowCalc,
  Filter,
  OrderBy,
  Dimension,
  ResultBudget,
  CdfField,
  BoxPlotField,
  QueryDescription,
  QueryResultColumn,
  QueryResult,
  FieldOptimizationHint,
  OptimizationHints,
  OptimizationOverride,
  ResultDimensions,
  OptimizationMetadata,
  TableRowsSortModel,
} from './query';

// Filter types
export type {
  FilterType,
  FilterScope,
  DiscreteFilterMatchMode,
  DiscretePatternOperator,
  DiscreteValueListMode,
  DiscreteSelectionMode,
  DiscreteFilterConfig,
  ContinuousFilterConfig,
  DateTimeFilterConfig,
  MeasureFilterConfig,
  FilterConfig,
  DiscreteFilterMetadata,
  ContinuousFilterMetadata,
  DateTimeFilterMetadata,
  MeasureFilterMetadata,
  FilterMetadata,
} from './filter';

// Sheet types
export type {
  XAxisLabelStyle,
  YAxisLabelStyle,
  AxisLabelStyles,
  FacetHeaderLabelStyle,
  FacetTopValuesLabelStyle,
  FacetLeftValuesLabelStyle,
  FacetLabelStyles,
  VisualizationStateSnapshot,
  Sheet,
  SheetPanelLayout,
  SheetManagerState,
  SheetAction,
} from './sheet';

// Dashboard types
export type {
  Dashboard,
  DashboardDropSide,
  DashboardLayoutOp,
  DashboardNode,
  DashboardSplitNode,
  DashboardTileNode,
} from './dashboard';

// Tooltip types
export type {
  TooltipField,
  TooltipFilterAction,
  TooltipRangeAction,
  CustomTooltipConfig,
  PinnedTooltipComparison,
  PinnedTooltipComparisonItem,
} from './tooltip';

// Saved configuration types
export type {
  SavedConnectionMetadata,
  SavedDataSourceSelection,
  SavedSessionFilters,
  SavedShapeSet,
  SavedConfiguration,
  SnapshotMetadata,
} from './savedConfig';
