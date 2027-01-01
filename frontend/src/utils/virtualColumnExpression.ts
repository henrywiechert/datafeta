// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { VirtualColumnDefinition } from '../types';
import { mapBackendDataType } from './fieldUtils';

const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

/** Words the backend's expression parser reads as syntax, or rejects, when they are not quoted. */
const RESERVED_WORDS = new Set([
  'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'AND', 'OR', 'NOT', 'IS', 'NULL', 'TRUE', 'FALSE', 'IN', 'BETWEEN', 'LIKE', 'ILIKE',
  'DROP', 'DELETE', 'INSERT', 'UPDATE', 'TRUNCATE', 'CREATE', 'ALTER', 'GRANT', 'REVOKE', 'EXEC', 'EXECUTE', 'DECLARE', 'CURSOR',
]);

/** A column name as it has to stand in an expression: in double quotes, unless it is a plain word. */
export function columnInExpression(columnName: string): string {
  if (PLAIN_NAME.test(columnName) && !RESERVED_WORDS.has(columnName.toUpperCase())) return columnName;
  return `"${columnName.replace(/"/g, '""')}"`;
}

/** The output type of a column whose type is left to Auto, from the type the database reports. */
export function inferredTypeOf(databaseType: string): NonNullable<VirtualColumnDefinition['inferred_type']> {
  // "INTERVAL" would pass for an integer.
  if (/interval/i.test(databaseType)) return 'text';
  const dataType = mapBackendDataType(databaseType);
  if (dataType === 'integer' || dataType === 'float') return 'numeric';
  return dataType === 'datetime' ? 'datetime' : 'text';
}
