// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * CSV text from rows (RFC 4180: comma-separated, fields with a comma, a quote
 * or a line break are quoted, quotes inside are doubled) and its download.
 */

function csvField(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Text of a value in a CSV file. Numbers keep their plain form (no thousands
 * separators), so the file reads back as numbers. NULL is an empty field.
 */
export function csvValueText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  try {
    // Lists and structs. BigInt members have no JSON form of their own.
    return JSON.stringify(value, (_key, member) => (typeof member === 'bigint' ? member.toString() : member)) ?? '';
  } catch {
    return String(value);
  }
}

/**
 * @param columns Column names, in file order; also the header line.
 * @param rows Row objects keyed by column name.
 * @param textOf Text of one value; defaults to `csvValueText`.
 */
export function rowsToCsv(
  columns: string[],
  rows: Record<string, unknown>[],
  textOf: (value: unknown, column: string) => string = csvValueText,
): string {
  const lines = [columns.map(csvField).join(',')];
  for (const row of rows) {
    lines.push(columns.map((column) => csvField(textOf(row[column], column))).join(','));
  }
  // Every record ends with a line break, the last one too.
  return `${lines.join('\r\n')}\r\n`;
}

/** File name for the export of a table: its name without path characters, ending in ".csv". */
export function csvFileName(tableName: string | null | undefined): string {
  const base = (tableName ?? '').trim().replace(/[\\/:*?"<>|\s]+/g, '_').replace(/\.csv$/i, '');
  return `${base || 'export'}.csv`;
}

export function downloadCsv(csv: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 100);
}
