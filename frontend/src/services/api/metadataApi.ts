// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Metadata API Service
 * 
 * Handles database metadata operations:
 * - List databases and tables
 * - List columns and their types
 * - Get field statistics (min/max/count)
 * - Get distinct values and ranges for filters
 * - Multi-table support (JOINs, UNIONs, relationships)
 */

import { 
  DatabaseListResponse,
  TableListResponse,
  ColumnListResponse,
  ClickHousePatternPreviewRequest,
  ClickHousePatternPreviewResponse,
  TableRelationshipsResponse,
  SuggestedJoinsResponse,
  SuggestedUnionsResponse,
  MergedColumnsResponse,
  VirtualColumnDefinition,
  VirtualTableDefinition,
  QueryResult,
  ForeignKeyRelationship,
  Filter
} from '../../types';
import { fetchWithErrorHandling, API_BASE_URL, buildUrl } from './apiClient';
import { deduplicateFilterValues } from '../../utils/filterValueKey';
import { binIndexExpression } from '../../utils/binningUtils';
import { dateTimeOutputName, resolveDateTime, toWireDateTime } from '../../datetime/datetimeSemantics';

export const metadataApi = {
  /**
   * List all databases
   */
  async listDatabases(signal?: AbortSignal): Promise<DatabaseListResponse> {
    const response = await fetchWithErrorHandling(`${API_BASE_URL}/databases`, {}, signal);
    return response.json();
  },

  /**
   * List tables in a database
   */
  async listTables(database?: string, signal?: AbortSignal): Promise<TableListResponse> {
    const url = buildUrl('/tables', database ? { database } : undefined);

    const response = await fetchWithErrorHandling(url, {}, signal);
    return response.json();
  },

  /**
   * List columns in a table
   */
  async listColumns(
    table: string, 
    database?: string, 
    signal?: AbortSignal
  ): Promise<ColumnListResponse> {
    const url = buildUrl('/columns', { table, database });
    const response = await fetchWithErrorHandling(url, {}, signal);
    return response.json();
  },

  /**
   * Get table relationships (foreign keys)
   */
  async getTableRelationships(
    database: string, 
    signal?: AbortSignal
  ): Promise<TableRelationshipsResponse> {
    const url = buildUrl('/table-relationships', { database });
    const response = await fetchWithErrorHandling(url, {}, signal);
    return response.json();
  },

  /**
   * Get suggested joinable tables for a primary table
   */
  async getSuggestedJoins(
    database: string, 
    primaryTable: string, 
    joinedTables?: string[],
    customRelationships?: ForeignKeyRelationship[] | null,
    signal?: AbortSignal
  ): Promise<SuggestedJoinsResponse> {
    // Use POST when custom relationships are provided (non-null)
    if (customRelationships !== undefined && customRelationships !== null) {
      const url = buildUrl('/suggested-joins', { database });
      const response = await fetchWithErrorHandling(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          primary_table: primaryTable,
          joined_tables: joinedTables && joinedTables.length > 0 ? joinedTables : null,
          custom_relationships: customRelationships,
        }),
      }, signal);
      return response.json();
    }

    // Fallback to GET for auto-detect
    const base = API_BASE_URL.startsWith('http') ? API_BASE_URL : `${window.location.origin}${API_BASE_URL}`;
    const url = new URL(`${base}/suggested-joins`);
    url.searchParams.append('database', database);
    url.searchParams.append('primary_table', primaryTable);
    
    // Add joined_tables parameter if provided (for transitive relationships)
    if (joinedTables && joinedTables.length > 0) {
      url.searchParams.append('joined_tables', joinedTables.join(','));
    }
    
    const response = await fetchWithErrorHandling(url.toString(), {}, signal);
    return response.json();
  },

  /**
   * Get suggested union-compatible tables for a primary table
   */
  async getSuggestedUnions(
    database: string, 
    primaryTable: string, 
    signal?: AbortSignal
  ): Promise<SuggestedUnionsResponse> {
    const url = buildUrl('/suggested-unions', { database, primary_table: primaryTable });
    const response = await fetchWithErrorHandling(url, {}, signal);
    return response.json();
  },

  /**
   * Preview ClickHouse database/table matches for bulk union selection.
   */
  async previewClickHousePatternTables(
    request: ClickHousePatternPreviewRequest,
    signal?: AbortSignal
  ): Promise<ClickHousePatternPreviewResponse> {
    const response = await fetchWithErrorHandling(
      `${API_BASE_URL}/clickhouse-pattern-preview`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
      },
      signal
    );

    return response.json();
  },

  /**
   * Get merged columns from joined or unioned tables
   */
  async getMergedColumns(
    database: string,
    primaryTable: string,
    joinedTables?: string[],
    unionTables?: Array<{database: string, table_name: string}> | string[],
    autoDetect: boolean = true,
    customRelationships?: ForeignKeyRelationship[] | null,
    signal?: AbortSignal
  ): Promise<MergedColumnsResponse> {
    const body: Record<string, any> = {
      joined_tables: joinedTables || null,
      union_tables: unionTables || null,
      auto_detect: autoDetect,
    };
    if (customRelationships !== undefined && customRelationships !== null) {
      body.custom_relationships = customRelationships;
    }
    const response = await fetchWithErrorHandling(
      `${API_BASE_URL}/merged-columns?database=${database}&primary_table=${primaryTable}`, 
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      }, 
      signal
    );

    return response.json();
  },

  /**
   * Get distinct values for a field (for discrete filters)
   */
  async getDistinctValues(
    field: string, 
    table: string, 
    database?: string,
    dateTimePart?: string,
    dateTimeMode?: string,
    regexPattern?: string,
    limit?: number,
    useRandomSample?: boolean,
    unionTables?: string[],
    virtualColumns?: VirtualColumnDefinition[],
    virtualTable?: VirtualTableDefinition,
    signal?: AbortSignal,
    /** Sibling filters constraining the value list (Relevant mode) */
    filters?: Filter[],
  ): Promise<any[]> {
    // Build a query to get distinct values
    const dimension: any = { 
      field, 
      flavour: 'discrete' as const 
    };
    
    // Mode-only: a "Full DateTime" column carries a mode but no part, and still
    // needs it so the backend parses a text-stored column into a timestamp.
    if (dateTimeMode) {
      dimension.date_part = dateTimePart;
      dimension.date_mode = dateTimeMode;
    }
    
    const queryDesc: any = {
      target_table: table,
      target_database: database,
      dimensions: [dimension],
      measures: [],
      fetch_filter_values: true,  // Explicit flag for filter value queries
    };
    
    // Add virtual columns if provided
    if (virtualColumns && virtualColumns.length > 0) {
      queryDesc.virtual_columns = virtualColumns;
    }
    
    // Add virtual table definition (for both UNION and JOIN queries)
    if (virtualTable) {
      queryDesc.virtual_table = virtualTable;
    } else if (unionTables && unionTables.length > 0) {
      // Legacy: build union virtual table if not provided
      queryDesc.virtual_table = {
        primary_table: table,
        mode: 'union',
        joined_tables: [],
        union_tables: unionTables.map((t: string) => ({ table_name: t })),
        name: `${table}_union`
      };
    }
    
    // Add regex filter if provided
    if (regexPattern) {
      queryDesc.distinct_value_regex = regexPattern;
    }
    
    // Add limit if provided
    if (limit !== undefined) {
      queryDesc.limit = limit;
    }
    
    // Add random sampling flag if needed
    if (useRandomSample) {
      queryDesc.use_random_sample = true;
    }

    if (filters && filters.length > 0) {
      queryDesc.filters = filters;
    }

    const response = await fetchWithErrorHandling(`${API_BASE_URL}/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(queryDesc),
    }, signal);

    const result: QueryResult = await response.json();
    
    if (result.error) {
      throw new Error(result.error);
    }

    // Extract the values from the result
    // For DateTime parts, use the aliased column name
    // Part-only: "Full DateTime" comes back under the plain field name.
    const columnName = dateTimeOutputName(
      field,
      resolveDateTime({ dateTimePart: dateTimePart as any, dateTimeMode: dateTimeMode as any }),
    );

    const resolveRowValue = (row: Record<string, unknown>): unknown => {
      if (columnName in row) {
        return row[columnName];
      }
      // JOIN filter-value queries may return an unqualified source column name
      if (field.includes('.')) {
        const unqualified = field.split('.').slice(1).join('.');
        if (unqualified in row) {
          return row[unqualified];
        }
      }
      const keys = Object.keys(row);
      if (keys.length === 1) {
        return row[keys[0]];
      }
      return row[columnName];
    };
    
    const values = result.rows.map(row => resolveRowValue(row as Record<string, unknown>));
    return deduplicateFilterValues(values);
  },

  /**
   * Get count of distinct values for a field
   */
  async getDistinctValuesCount(
    field: string,
    table: string,
    database?: string,
    regexPattern?: string,
    dateTimePart?: string,
    dateTimeMode?: string,
    unionTables?: string[],
    virtualColumns?: VirtualColumnDefinition[],
    virtualTable?: VirtualTableDefinition,
    signal?: AbortSignal,
    sourceTable?: string,
    /** Sibling filters constraining the count (Relevant mode). Same list as getDistinctValues. */
    filters?: Filter[],
  ): Promise<number> {
    // Build request body
    const requestBody: any = {
      field,
      table,
    };
    
    if (database) {
      requestBody.database = database;
    }
    if (regexPattern) {
      requestBody.regexPattern = regexPattern;
    }
    if (dateTimePart) {
      requestBody.dateTimePart = dateTimePart;
    }
    if (dateTimeMode) {
      requestBody.dateTimeMode = dateTimeMode;
    }
    if (unionTables && unionTables.length > 0) {
      requestBody.unionTables = unionTables.join(',');
    }
    if (virtualColumns && virtualColumns.length > 0) {
      requestBody.virtualColumns = virtualColumns;
    }
    if (virtualTable) {
      requestBody.virtualTable = virtualTable;
    }
    if (sourceTable) {
      requestBody.sourceTable = sourceTable;
    }
    if (filters && filters.length > 0) {
      requestBody.filters = filters;
    }
    
    const response = await fetchWithErrorHandling(
      `${API_BASE_URL}/distinct-count`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
      },
      signal
    );
    
    const result = await response.json();
    return result.count || 0;
  },

  /**
   * Get min/max range for a continuous field
   */
  async getFieldRange(
    field: string, 
    table: string, 
    database?: string,
    virtualColumns?: VirtualColumnDefinition[],
    unionTables?: string[],
    signal?: AbortSignal,
    virtualTable?: VirtualTableDefinition
  ): Promise<{ min: number | null; max: number | null }> {
    // Build a query to get min and max values
    const queryDesc: any = {
      target_table: table,
      target_database: database,
      dimensions: [],
      measures: [
        { field, aggregation: 'min' as const, alias: 'min_value' },
        { field, aggregation: 'max' as const, alias: 'max_value' },
      ],
    };

    // Add virtual columns if provided
    if (virtualColumns && virtualColumns.length > 0) {
      queryDesc.virtual_columns = virtualColumns;
    }

    // Add virtual table definition (for both UNION and JOIN queries)
    if (virtualTable) {
      queryDesc.virtual_table = virtualTable;
    } else if (unionTables && unionTables.length > 0) {
      queryDesc.virtual_table = {
        primary_table: table,
        mode: 'union',
        joined_tables: [],
        union_tables: unionTables.map((t: string) => ({ table_name: t })),
        name: `${table}_union`
      };
    }

    const response = await fetchWithErrorHandling(`${API_BASE_URL}/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(queryDesc),
    }, signal);

    const result: QueryResult = await response.json();
    
    if (result.error) {
      throw new Error(result.error);
    }

    // Extract min and max from the result
    if (result.rows.length > 0) {
      return {
        min: result.rows[0].min_value,
        max: result.rows[0].max_value,
      };
    }

    throw new Error('No data available for range calculation');
  },

  /**
   * Get min/max date range for a datetime field
   */
  async getDateTimeRange(
    field: string,
    table: string,
    database?: string,
    virtualColumns?: VirtualColumnDefinition[],
    unionTables?: string[],
    signal?: AbortSignal,
    dateTimePart?: string,
    dateTimeMode?: string,
    virtualTable?: VirtualTableDefinition
  ): Promise<{ min: string; max: string }> {
    // The caller only asks for a range on a datetime column, so the measures carry
    // a date_mode. Without it MIN/MAX on a text-stored datetime column compare
    // lexicographically and the filter opens on the wrong bounds.
    const { date_part, date_mode } = toWireDateTime({
      dataType: 'datetime',
      dateTimePart: dateTimePart as any,
      dateTimeMode: dateTimeMode as any,
    });

    // Build a query to get min and max datetime values
    const queryDesc: any = {
      target_table: table,
      target_database: database,
      dimensions: [],
      measures: [
        { field, aggregation: 'min' as const, alias: 'min_date', date_part, date_mode },
        { field, aggregation: 'max' as const, alias: 'max_date', date_part, date_mode },
      ],
    };

    // Add virtual columns if provided
    if (virtualColumns && virtualColumns.length > 0) {
      queryDesc.virtual_columns = virtualColumns;
    }

    // Add virtual table definition (for both UNION and JOIN queries)
    if (virtualTable) {
      queryDesc.virtual_table = virtualTable;
    } else if (unionTables && unionTables.length > 0) {
      queryDesc.virtual_table = {
        primary_table: table,
        mode: 'union',
        joined_tables: [],
        union_tables: unionTables.map((t: string) => ({ table_name: t })),
        name: `${table}_union`
      };
    }

    const response = await fetchWithErrorHandling(`${API_BASE_URL}/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(queryDesc),
    }, signal);

    const result: QueryResult = await response.json();
    
    if (result.error) {
      throw new Error(result.error);
    }

    // Extract min and max from the result
    if (result.rows.length > 0) {
      return {
        min: result.rows[0].min_date,
        max: result.rows[0].max_date,
      };
    }

    throw new Error('No data available for date range calculation');
  },

  /**
   * Get row count for a table with optional filters
   */
  async getRowCount(
    table: string,
    database?: string,
    filters?: Record<string, any>,
    virtualColumns?: VirtualColumnDefinition[],
    virtualTable?: VirtualTableDefinition,
    signal?: AbortSignal
  ): Promise<number> {
    const requestBody: any = {
      table,
    };

    if (database) {
      requestBody.database = database;
    }
    if (filters && Object.keys(filters).length > 0) {
      requestBody.filters = filters;
    }
    if (virtualColumns && virtualColumns.length > 0) {
      requestBody.virtualColumns = virtualColumns;
    }
    if (virtualTable) {
      requestBody.virtualTable = virtualTable;
    }

    const response = await fetchWithErrorHandling(
      `${API_BASE_URL}/row-count`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
      },
      signal
    );

    const result = await response.json();
    return result.count || 0;
  },

  /**
   * Get field statistics (min, max, row count) for binning.
   * With a JOIN or UNION they cover its rows, which are the ones a chart bins.
   */
  async getFieldStats(
    table: string,
    field: string,
    database?: string,
    virtualTable?: VirtualTableDefinition,
    signal?: AbortSignal
  ): Promise<{ min: number; max: number; rowCount: number }> {
    // Build a query to get min, max, and count values
    const queryDesc: any = {
      target_table: table,
      target_database: database,
      dimensions: [],
      measures: [
        { field, aggregation: 'min' as const, alias: 'min_value' },
        { field, aggregation: 'max' as const, alias: 'max_value' },
        { field, aggregation: 'count' as const, alias: 'row_count' },
      ],
    };

    if (virtualTable) {
      queryDesc.virtual_table = virtualTable;
    }

    const response = await fetchWithErrorHandling(`${API_BASE_URL}/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(queryDesc),
    }, signal);

    const result: QueryResult = await response.json();
    
    if (result.error) {
      throw new Error(result.error);
    }

    // MIN and MAX are null if the field has no values, e.g. in a JOIN without matches
    if (result.rows.length > 0 && result.rows[0].min_value != null) {
      if (result.rows[0].max_value == null) {
        throw new Error('The field contains NaN, so its range is unknown');
      }
      return {
        min: result.rows[0].min_value,
        max: result.rows[0].max_value,
        rowCount: result.rows[0].row_count,
      };
    }

    throw new Error(virtualTable?.mode === 'join'
      ? 'The joined rows have no values in this field. Check whether the join keys match'
      : 'The field has no values');
  },

  /**
   * Count the rows of each bin, by the number of the bin (see binIndexExpression).
   * With a JOIN or UNION these are its rows. Rows without a value are left out.
   */
  async getBinCounts(
    table: string,
    field: string,
    binWidth: number,
    database?: string,
    virtualTable?: VirtualTableDefinition,
    signal?: AbortSignal
  ): Promise<Map<number, number>> {
    const queryDesc = {
      target_table: table,
      target_database: database,
      dimensions: [{ field: '__bin_index', flavour: 'discrete' }],
      measures: [{ field, aggregation: 'count', alias: 'row_count' }],
      virtual_columns: [{ name: '__bin_index', expression: binIndexExpression(field, binWidth) }],
      ...(virtualTable && { virtual_table: virtualTable }),
    };

    const response = await fetchWithErrorHandling(`${API_BASE_URL}/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(queryDesc),
    }, signal);

    const result: QueryResult = await response.json();

    if (result.error) {
      throw new Error(result.error);
    }

    return new Map(
      result.rows
        .filter((row) => row.__bin_index != null && Number.isFinite(Number(row.__bin_index)))
        .map((row) => [Number(row.__bin_index), Number(row.row_count)])
    );
  },

  /**
   * Ask the database whether a virtual column can be used and which type it has.
   * Reads no rows. An `error` is meant for the author of the expression.
   */
  async checkVirtualColumn(
    virtualColumn: VirtualColumnDefinition,
    table: string,
    database?: string,
    virtualTable?: VirtualTableDefinition,
  ): Promise<{ type: string | null; error: string | null }> {
    const response = await fetchWithErrorHandling(`${API_BASE_URL}/virtual-column-check`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ virtualColumn, table, database, virtualTable }),
    });
    return response.json();
  },

  /**
   * Check whether a set of columns forms a unique key in a table
   */
  async checkKeyUniqueness(
    database: string,
    table: string,
    columns: string[],
    signal?: AbortSignal
  ): Promise<{ total_rows: number; unique_keys: number; is_unique: boolean; duplicate_rows: number }> {
    const url = buildUrl('/check-key-uniqueness', { database });
    const response = await fetchWithErrorHandling(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table, columns }),
    }, signal);
    return response.json();
  },
};

/**
 * Standalone export for fetching field statistics (used by binning dialog).
 * Convenience function that wraps metadataApi.getFieldStats.
 */
export async function fetchFieldStats(
  table: string,
  field: string,
  database?: string,
  virtualTable?: VirtualTableDefinition,
  signal?: AbortSignal
): Promise<{ min: number; max: number; rowCount: number }> {
  return metadataApi.getFieldStats(table, field, database, virtualTable, signal);
}

/** Rows per bin (used by the binning dialog); wraps metadataApi.getBinCounts. */
export async function fetchBinCounts(
  ...args: Parameters<typeof metadataApi.getBinCounts>
): Promise<Map<number, number>> {
  return metadataApi.getBinCounts(...args);
}
