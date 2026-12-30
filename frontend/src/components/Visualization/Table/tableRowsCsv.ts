// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { QueryResultColumn } from '../../../types';
import { csvValueText, rowsToCsv } from '../../../utils/csvExport';
import { formatDatetimeValue, isDatetimeType, isHighPrecisionDatetime } from './dateTimeFormatting';

/** The most rows one export loads. They are held in the browser while the file is written. */
export const TABLE_ROWS_EXPORT_LIMIT = 100_000;

/**
 * The rows of the data table as CSV. Datetimes are written as the table shows
 * them (UTC, "YYYY-MM-DD HH:mm:ss"), everything else unformatted.
 */
export function tableRowsToCsv(columns: QueryResultColumn[], rows: Record<string, unknown>[]): string {
  const highPrecisionOf = new Map<string, boolean>();
  for (const column of columns) {
    if (isDatetimeType(column.type)) highPrecisionOf.set(column.name, isHighPrecisionDatetime(column.type));
  }
  return rowsToCsv(
    columns.map((column) => column.name),
    rows,
    (value, column) => {
      const highPrecision = highPrecisionOf.get(column);
      if (highPrecision !== undefined && value !== null && value !== undefined) {
        const formatted = formatDatetimeValue(value, highPrecision);
        if (formatted !== null) return formatted;
      }
      return csvValueText(value);
    },
  );
}
