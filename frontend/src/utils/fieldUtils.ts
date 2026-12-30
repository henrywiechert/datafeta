// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, Aggregation, DataType, Column } from '../types';
import { menuAggregations } from '../aggregations';
import {
  getResultColumnNameForDateTime,
  getFieldDisplayNameWithDateTime,
  getDateTimePartTooltip as getDateTimeTooltip
} from '../datetime';
import { dateTimeOutputName, resolveDateTime } from '../datetime/datetimeSemantics';
import { epochToPreciseDate, parseDateTimeText } from '../datetime/datetimeDisplayFormat';
import { generateSyntheticFields } from './syntheticFields';


/**
 * Convert an epoch-like value to a JS Date.
 *
 * Delegates the magnitude heuristic (s/ms/µs/ns) to the shared display formatter
 * so the sub-millisecond fraction is carried onto the Date. Keeping a private
 * copy here is what used to drop µs precision before any formatter could see it.
 */
function epochToDate(value: any): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;

  let num: number;
  if (typeof value === 'bigint') {
    // Convert BigInt to number; may lose precision for huge values but ms epoch fits fine.
    num = Number(value);
  } else if (typeof value === 'number') {
    num = value;
  } else if (typeof value === 'string') {
    // If it parses as ISO date string, use that
    const parsed = parseDateTimeText(value);
    if (parsed) return parsed;
    // Otherwise try as numeric
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    num = n;
  } else {
    return null;
  }

  return epochToPreciseDate(num);
}

/**
 * Check if a field's values are real timestamps rather than distinct-part integers.
 *
 * Mode-only by rule, via resolveDateTime: a datetime column with no explicit mode
 * is "Full DateTime" and its values come back as timestamps, exactly as if the
 * mode had been set. Reading the raw `dateTimeMode` here is what used to make an
 * unconfigured datetime field render on a linear scale with epoch integers, while
 * the same field with "Full DateTime" ticked rendered as a time scale.
 * Handles both camelCase (Field) and snake_case (wire Dimension/Measure) shapes.
 */
function isTimelineField(f: Field): boolean {
  return resolveDateTime(f).isTemporalValue;
}

/**
 * Build the column name for a field, handling both property naming conventions.
 * Part-only by rule: "Full DateTime" falls through to the plain result name.
 */
function getFieldColumnName(f: Field): string {
  const r = resolveDateTime(f);
  if (r.hasDerivedAlias) return dateTimeOutputName(f.columnName, r);
  return getResultColumnName(f);
}

/**
 * Identify timeline fields and convert their epoch values to Date objects.
 * This ensures Observable Plot uses time scales and displays readable dates.
 *
 * Only affects fields with dateTimeMode/date_mode === 'timeline' (not 'distinct').
 * Distinct mode fields (hour 0-23, month 1-12, etc.) are left as integers.
 *
 * @param rows - Data rows from query result
 * @param fields - All fields (dimensions, measures, color, size, etc.)
 * @returns New rows array with timeline columns converted to Date
 */
export function normalizeTimelineData(rows: any[], fields: Field[]): any[] {
  if (!rows || rows.length === 0 || !fields || fields.length === 0) {
    return rows;
  }

  // Find all timeline columns (both continuous and discrete)
  const timelineColumns: string[] = [];
  for (const f of fields) {
    if (isTimelineField(f)) {
      const colName = getFieldColumnName(f);
      if (!timelineColumns.includes(colName)) {
        timelineColumns.push(colName);
      }
    }
  }

  if (timelineColumns.length === 0) {
    return rows; // No transformation needed
  }

  // Transform rows: convert epoch → Date for timeline columns
  return rows.map((row) => {
    const newRow = { ...row };
    for (const col of timelineColumns) {
      const val = newRow[col];
      if (val !== null && val !== undefined && !(val instanceof Date)) {
        const d = epochToDate(val);
        if (d !== null) {
          newRow[col] = d;
        }
      }
    }
    return newRow;
  });
}

/**
 * Gets the list of valid aggregations for a given field based on its rules.
 *
 * Which aggregations exist, their order, and which of them need a numeric
 * column all come from the aggregation registry; this decides only whether the
 * field counts as numeric.
 *
 * @param field The field to check.
 * @returns An array of valid aggregation types.
 */
export function getAvailableAggregations(field: Field): Aggregation[] {
  if (field.type === 'dimension') {
    return []; // Dimensions have no aggregations
  }

  // Continuous measures are numeric by construction; a discrete measure only
  // qualifies when its column actually holds numbers.
  const isNumeric =
    field.flavour !== 'discrete' ||
    field.dataType === 'integer' ||
    field.dataType === 'float';

  return menuAggregations(isNumeric);
}

export function isDimension(field: Field): boolean {
  return field.type === 'dimension';
}

export function isMeasure(field: Field): boolean {
  return field.type === 'measure';
}

/**
 * Gets the column name for a field as it would appear in a query result.
 * Dimensions use their column name directly, while measures use an alias.
 * DateTime parts get a special alias: fieldname_part_mode
 * @param field The field.
 * @returns The name to look for in the query result columns.
 */
export function getResultColumnName(field: Field): string {
  return getResultColumnNameForDateTime(field);
}

/**
 * Gets the display name for a field, including datetime part information if present.
 * @param field The field.
 * @param aliasLookup Optional map from columnName to display alias.
 * @returns A formatted display name.
 */
export function getFieldDisplayName(field: Field, aliasLookup?: Record<string, string>): string {
  return getFieldDisplayNameWithDateTime(field, aliasLookup);
}

/**
 * Gets a tooltip description for a field's datetime part configuration.
 * @param field The field.
 * @returns A description string, or undefined if no datetime part.
 */
export function getDateTimePartTooltip(field: Field): string | undefined {
  return getDateTimeTooltip(field);
}

// =============================================================================
// Column-to-Field Conversion Utilities
// =============================================================================

/**
 * Map backend data type strings to our DataType enum.
 * Handles various database-specific type names (ClickHouse, DuckDB, etc.)
 */
export function mapBackendDataType(backendType: string): DataType {
    const lowerType = backendType.toLowerCase();
    
    if (lowerType.includes('string') || lowerType.includes('varchar') || lowerType.includes('text') || lowerType.includes('char')) {
        return 'string';
    } else if (lowerType.includes('int') || lowerType.includes('bigint') || lowerType.includes('smallint')) {
        return 'integer';
    } else if (lowerType.includes('float') || lowerType.includes('double') || lowerType.includes('decimal') || lowerType.includes('numeric')) {
        return 'float';
    } else if (lowerType.includes('date') || lowerType.includes('time') || lowerType.includes('timestamp')) {
        return 'datetime';
    } else {
        // Default fallback
        return 'string';
    }
}

/**
 * Numeric columns that are categories rather than quantities. A number is a
 * measure by default; these start as discrete dimensions instead. The user can
 * still turn such a field into a measure.
 *
 * Add further exceptions here.
 */
const CATEGORY_EXCEPTIONS: Array<(dataType: DataType, column: Pick<Column, 'few_distinct_values'>) => boolean> = [
    // An integer with few distinct values, each many times: a year, a rating, a status code.
    // The backend checks this on a sample of the rows (column_hint_service.py).
    (dataType, column) => dataType === 'integer' && column.few_distinct_values === true,
];

export function startsAsCategory(dataType: DataType, column: Pick<Column, 'few_distinct_values'>): boolean {
    return CATEGORY_EXCEPTIONS.some((applies) => applies(dataType, column));
}

/**
 * Determine default field properties based on the column's data type and what
 * is known about its values.
 */
function getDefaultFieldProperties(dataType: DataType, column: Column): {
    type: 'dimension' | 'measure';
    flavour: 'discrete' | 'continuous';
    aggregation: Aggregation | undefined;
} {
    if (dataType === 'string' || dataType === 'datetime' || startsAsCategory(dataType, column)) {
        return {
            type: 'dimension',
            flavour: 'discrete',
            aggregation: undefined, // Dimensions don't have aggregation
        };
    } else if (dataType === 'integer' || dataType === 'float') {
        return {
            type: 'measure',
            flavour: 'continuous',
            aggregation: 'sum', // Default aggregation for measures
        };
    } else {
        // Fallback
        return {
            type: 'dimension',
            flavour: 'discrete',
            aggregation: undefined,
        };
    }
}

/**
 * Options for creating a Field from a Column.
 */
export interface CreateFieldOptions {
    /** Include tableName in the field (for multi-table support) */
    includeTableName?: boolean;
    /** Map of column names to display aliases */
    fieldDisplayAliases?: Record<string, string>;
}

/**
 * Create a Field object from a backend Column.
 * Centralizes the column-to-field conversion logic.
 */
export function createFieldFromColumn(col: Column, options: CreateFieldOptions = {}): Field {
    const dataType = mapBackendDataType(col.data_type);
    const { type, flavour, aggregation } = getDefaultFieldProperties(dataType, col);
    
    const field: Field = {
        id: `field-${col.name}`,
        columnName: col.name,
        type,
        flavour,
        dataType,
        aggregation,
    };
    
    // Apply display alias if provided
    if (options.fieldDisplayAliases && options.fieldDisplayAliases[col.name]) {
        field.displayAlias = options.fieldDisplayAliases[col.name];
    }
    
    // Always set source table when available (for multi-table JOIN/UNION support)
    // This tells the backend which physical table this column belongs to,
    // which is essential when column names contain dots (e.g., 'tableName.colName')
    if (col.table_name) {
        field.sourceTable = col.table_name;
    }
    
    // Optionally include table name (legacy UNION mode support)
    if (options.includeTableName && col.table_name) {
        (field as any).tableName = col.table_name;
    }
    
    return field;
}

/**
 * Convert an array of backend columns to Field objects.
 */
export function columnsToFields(columns: Column[], options: CreateFieldOptions = {}): Field[] {
    return columns.map(col => createFieldFromColumn(col, options));
}

/**
 * Result of processing columns into a complete field set.
 */
export interface ProcessedFieldsResult {
    /** All fields (real + synthetic) */
    allFields: Field[];
    /** Column names of measures present in the new schema (for measure group pruning) */
    validMeasureNames: string[];
}

/**
 * Process columns into a complete field set with synthetic fields.
 * The MeasureNames/MeasureValues pair exists whenever the schema has any measure;
 * the per-sheet measure group does not affect generation.
 * 
 * @param columns - Raw columns from backend
 * @param options - Field creation options
 */
export function processColumnsResponse(
    columns: Column[],
    options: CreateFieldOptions = {}
): ProcessedFieldsResult {
    // Convert columns to fields
    const fields = columnsToFields(columns, options);

    // Every numeric column can be a measure, also one that starts as a
    // dimension (see `startsAsCategory`): a saved sheet may average a rating.
    const validMeasureNames = fields
        .filter(field => field.type === 'measure' || field.dataType === 'integer' || field.dataType === 'float')
        .map(field => field.columnName);

    // Generate synthetic fields for measure values/names
    const syntheticFields = generateSyntheticFields(fields);

    return {
        allFields: [...fields, ...syntheticFields],
        validMeasureNames,
    };
}
