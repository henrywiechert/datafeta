// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Save/Load Configuration Types
 * Types for persisting and restoring configurations
 */

import { ColumnCasts } from './query';
import { ConnectionType } from './connection';
import { InfluxAuthMode, InfluxTimeMode } from './influxdb';
import { TableJoinDefinition, ForeignKeyRelationship } from './multiTable';
import { VirtualColumnDefinition } from './virtualColumn';
import { Field } from './field';
import { FilterConfig } from './filter';
import { Sheet } from './sheet';
import { Dashboard } from './dashboard';

/**
 * Connection metadata for saved configurations.
 * Excludes sensitive information like passwords.
 */
export interface SavedConnectionMetadata {
  type: ConnectionType;
  // Sample dataset: reopening reconnects to it by this id, without asking for a file or password
  demo_dataset?: string;
  // CSV-specific fields
  file_path?: string;
  csv_delimiter?: string;
  csv_has_header?: boolean;
  csv_decimal_separator?: string;
  csv_thousands_separator?: string;
  csv_date_format?: string;
  csv_timestamp_format?: string;
  csv_sample_size?: number;
  csv_sample_full_dataset?: boolean;
  csv_trim_numeric_whitespace?: boolean;
  // Parts (e.g. workbook sheets) loaded per original filename
  file_parts?: Record<string, string[]>;
  // ClickHouse-specific fields (NO password)
  host?: string;
  port?: number;
  user?: string;
  database?: string;
  // Kaggle-specific fields (NO API key)
  kaggle_dataset?: string;
  kaggle_csv_files?: string[];
  // HuggingFace-specific fields (NO token)
  hf_dataset?: string;
  hf_splits?: string[];
  // InfluxDB-specific fields (NO password or token)
  influx_url?: string;
  influx_auth?: InfluxAuthMode;
  influx_username?: string;
  influx_verify_ssl?: boolean;
  influx_database?: string;
  influx_measurements?: string[];
  influx_time_mode?: InfluxTimeMode;
  influx_last?: string;
  influx_start?: string;
  influx_end?: string;
  // Hive Parquet-specific fields
  hive_file_structure?: string[];
  hive_loaded_partitions?: string[];
  hive_primary_partition?: string;
  hive_union_partitions?: string[];
  // Column casting configuration
  column_casts?: ColumnCasts;
}

/**
 * Data source selection state
 */
export interface SavedDataSourceSelection {
  selectedDatabase: string;
  selectedTable: string;
  fullTableName: string;
  unionTables?: Array<{database: string, table_name: string}>;
  joinedTables?: TableJoinDefinition[];
  virtualColumns?: VirtualColumnDefinition[];
  virtualColumnFieldPreferences?: Record<string, { type?: 'dimension' | 'measure'; flavour?: 'discrete' | 'continuous'; aggregation?: string }>;
  /** @deprecated The measure group is per-sheet (stored in each sheet's visualizationState). */
  measureGroupFields?: Field[];
  fieldDisplayAliases?: Record<string, string>;
  customRelationships?: ForeignKeyRelationship[];
}

/**
 * Session (global) filters that apply across all sheets.
 */
export interface SavedSessionFilters {
  fields: Field[];
  configurations: Record<string, FilterConfig>;
}

/**
 * A user's shape set (utils/mapShapeSets) as saved: the topology as a JSON
 * string, so the indented writers do not put every coordinate on a line.
 */
export interface SavedShapeSet {
  id: string;
  name: string;
  source: string;
  codeProperty: string;
  nameProperty: string | null;
  topology: string;
}

/**
 * Complete saved configuration
 */
export interface SavedConfiguration {
  version: string;
  exportedAt: string;
  appName: string;
  connection?: SavedConnectionMetadata;
  dataSource?: SavedDataSourceSelection;
  sheets: Sheet[];
  activeSheetId?: string;
  nextSheetNumber: number;
  sessionFilters?: SavedSessionFilters;
  /** Added in 1.1.0; older files have none. Filter panel tiles since 1.2.0. */
  dashboards?: Dashboard[];
  /** Dashboard that was open when the configuration was saved. */
  activeDashboardId?: string;
  /** Added in 1.3.0: the own map shapes the sheets use, so links and files open on their own. */
  shapeSets?: SavedShapeSet[];
}

/**
 * Metadata for a server-stored snapshot
 */
export interface SnapshotMetadata {
  id: string;
  name: string;
  folder: string;
  createdAt: string;
  updatedAt: string;
}
