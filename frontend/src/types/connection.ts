// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Connection Types
 * Data source connection configuration
 */

import { Database, Table, Column } from './database';
import { ColumnCasts } from './query';

import { InfluxAuthMode, InfluxTimeMode } from './influxdb';

// Every connector id the backend registry knows (the single source for type unions).
export const CONNECTION_TYPES = [
  'csv',
  'sqlite',
  'clickhouse',
  'kaggle',
  'huggingface',
  'hive_parquet',
  'influxdb',
] as const;

export type ConnectionType = typeof CONNECTION_TYPES[number];

// Request body for /connect endpoint
export interface ConnectionDetails {
  type: ConnectionType;
  file_path?: string;
  connection_string?: string;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  database?: string;
  // CSV configuration options
  csv_delimiter?: string;
  csv_has_header?: boolean;
  csv_decimal_separator?: string;
  csv_thousands_separator?: string;
  csv_date_format?: string;
  csv_timestamp_format?: string;
  csv_sample_size?: number;
  csv_sample_full_dataset?: boolean;
  csv_trim_numeric_whitespace?: boolean;
  // Column casting configuration
  column_casts?: ColumnCasts;
  // Kaggle configuration options
  kaggle_username?: string;
  kaggle_api_key?: string;
  kaggle_dataset?: string;
  kaggle_csv_files?: string[];
  // HuggingFace configuration options
  hf_token?: string;
  hf_dataset?: string;
  hf_splits?: string[];
  // Hive Parquet configuration options
  hive_file_structure?: string[];
  // InfluxDB configuration options
  influx_url?: string;
  influx_auth?: InfluxAuthMode;
  influx_username?: string;
  influx_password?: string;
  influx_token?: string;
  influx_verify_ssl?: boolean;
  influx_database?: string;
  influx_measurements?: string[];
  influx_time_mode?: InfluxTimeMode;
  influx_last?: string;
  influx_start?: string;
  influx_end?: string;
  // Multi-part files (e.g. workbook sheets): parts loaded per original filename
  // (no entry = every selectable part). Saved so a restore loads the same parts.
  file_parts?: Record<string, string[]>;
  // Id of the sample dataset this connection opened, instead of the user's own data.
  demo_dataset?: string;
}

// A selectable part of a multi-part file (e.g. a workbook sheet), as listed by /stage-files
export interface StagedPart {
  name: string;
  selectable: boolean;
  reason: string | null; // why it cannot be loaded (hidden, chart sheet, ...)
}

// A file saved on the server by /stage-files, awaiting connect/add-files
export interface StagedUpload {
  upload_id: string;
  filename: string;
  format: string;             // FileFormatInfo.key
  part_label: string | null;  // e.g. "sheet"; null for single-table formats
  parts: StagedPart[] | null;
}

// Reference to a staged upload sent with connect/add-files
export interface StagedSelection {
  upload_id: string;
  parts?: string[]; // multi-part files only; omitted = every selectable part
}

// Response types for list endpoints
export interface DatabaseListResponse {
  databases: Database[];
}

export interface TableListResponse {
  tables: Table[];
}

export interface ColumnListResponse {
  columns: Column[];
}

export type PatternMode = 'regex' | 'wildcard';

export interface TableReference {
  database: string;
  table_name: string;
}

export interface PatternMatchedDatabaseTables {
  database: string;
  tables: string[];
}

export interface ClickHousePatternPreviewRequest {
  database_pattern: string;
  table_pattern: string;
  pattern_mode: PatternMode;
  max_databases?: number;
  max_total_matches?: number;
  max_tables_per_database?: number;
  current_primary?: TableReference;
  existing_union_tables?: TableReference[];
}

export interface ClickHousePatternPreviewResponse {
  matched_databases: string[];
  matches: PatternMatchedDatabaseTables[];
  resolved_tables: TableReference[];
  excluded_existing: TableReference[];
  truncated: boolean;
  warnings: string[];
}
