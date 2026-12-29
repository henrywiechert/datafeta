// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Binning utilities for creating histogram-style binned fields.
 * 
 * Binned fields are virtual columns that group continuous values into discrete bins,
 * enabling histogram visualizations when combined with COUNT aggregation.
 */

import { BinnedFieldDefinition, Field, VirtualColumnDefinition } from '../types';

/**
 * Generate a SQL expression for binning a numeric field.
 * Uses FLOOR(value / binWidth) * binWidth to create bin boundaries.
 * 
 * @param sourceField - The column name to bin
 * @param binWidth - The width of each bin
 * @returns SQL expression string
 * 
 * @example
 * generateBinExpression("Revenue", 100)
 * // Returns: 'FLOOR(Revenue / 100) * 100'
 */
export function generateBinExpression(sourceField: string, binWidth: number): string {
  // Quote field names so columns with spaces/special chars are always valid.
  // Use SQL-style double quotes and escape embedded double quotes by doubling them.
  const escapedField = sourceField.replace(/"/g, '""');
  return `FLOOR("${escapedField}" / ${binWidth}) * ${binWidth}`;
}

/**
 * Generate a default name for a binned field.
 * The name must be a valid SQL identifier (letters, numbers, underscores only).
 * 
 * @param sourceField - The original field name being binned
 * @returns Default name like "Revenue_bin"
 */
export function generateBinFieldName(sourceField: string): string {
  // Replace dots, spaces, and other invalid characters with underscores
  const sanitized = sourceField.replace(/[^a-zA-Z0-9_]/g, '_');
  return `${sanitized}_bin`;
}

/** mantissa * 10^exponent as the closest number: 2 * 10 ** -5 would be 0.000020000000000000002. */
const scaled = (mantissa: number, exponent: number) => Number(`${mantissa}e${exponent}`);

/** Decimals needed to write a number: 0.25 → 2, 1e-7 → 7. */
function decimalsOf(value: number): number {
  const [mantissa, exponent = '0'] = String(value).split('e');
  return Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent));
}

/**
 * SQL for the number of the bin a value is in (0 for [0, width), 1 for the next one).
 *
 * A fractional width is not exact in binary, so 0.3 / 0.1 is 2.9999999999999996
 * and 0.3 would be counted in the bin of 0.2. Rounding the quotient repairs that.
 */
export function binIndexExpression(sourceField: string, binWidth: number): string {
  const quotient = `"${sourceField.replace(/"/g, '""')}" / ${binWidth}`;
  return Number.isInteger(binWidth) ? `FLOOR(${quotient})` : `FLOOR(ROUND(${quotient}, 9))`;
}

/** The number of the bin a value is in, as `binIndexExpression` computes it. */
export function binIndexOf(value: number, binWidth: number): number {
  const quotient = value / binWidth;
  return Math.floor(Number.isInteger(binWidth) ? quotient : Number(quotient.toFixed(9)));
}

/** Lower edge of a bin, without float noise (0.3, not 0.30000000000000004). */
export function binStart(index: number, binWidth: number): number {
  return Number((index * binWidth).toFixed(decimalsOf(binWidth)));
}

/** The number of a bin given its start, as a query returns it, or null if no bin starts there. */
export function binIndexOfStart(start: unknown, binWidth: number): number | null {
  const isNumber = typeof start === 'number' || (typeof start === 'string' && start.trim() !== '');
  const value = isNumber ? Number(start) : NaN;
  if (!Number.isFinite(value)) return null;
  const index = Math.round(value / binWidth);
  // Older bins have fractional starts with float noise.
  return Math.abs(value - index * binWidth) <= binWidth * 1e-6 ? index : null;
}

/** A bin as its range, e.g. "20–30", given its start. Null for anything else, such as an empty value. */
export function formatBin(start: unknown, binWidth: number): string | null {
  const index = binIndexOfStart(start, binWidth);
  if (index === null) return null;
  const [from, to] = [binStart(index, binWidth), binStart(index + 1, binWidth)];
  // Next to a minus sign the dash needs space: "-20 – -10".
  return from < 0 ? `${from} – ${to}` : `${from}–${to}`;
}

/**
 * Round a number to a "nice" value for human-readable bin widths.
 * Nice values follow the pattern: 1, 2, 5, 10, 20, 50, 100, 200, 500, etc.
 * 
 * @param value - The raw value to round
 * @returns A nice rounded value
 */
export function roundToNiceNumber(value: number): number {
  if (value <= 0) return 1;
  
  const exponent = Math.floor(Math.log10(value));
  const fraction = value / Math.pow(10, exponent);
  
  let niceFraction: number;
  if (fraction <= 1) {
    niceFraction = 1;
  } else if (fraction <= 2) {
    niceFraction = 2;
  } else if (fraction <= 5) {
    niceFraction = 5;
  } else {
    niceFraction = 10;
  }
  
  return scaled(niceFraction, exponent);
}

/** Rows per bin, by the number of the bin. Bins without rows are not in it. */
export type BinCounts = ReadonlyMap<number, number>;

/** Most bins a suggested width leads to. */
const MAX_SUGGESTED_BINS = 100;

/**
 * Suggest a round bin width.
 *
 * The Freedman-Diaconis rule follows the spread of the middle half of the rows,
 * so it shows detail in large tables, where Sturges' rule is far too coarse. For
 * few rows it is the coarser one, so the rule with more bins wins. With an
 * `iqr` of 0 (most rows are equal) it asks for infinitely many; the limits
 * depend on the row count, as few rows cannot fill many bins.
 */
export function suggestBinWidth(min: number, max: number, rowCount: number, iqr?: number): number {
  if (rowCount <= 0 || max <= min) return 1;
  const range = max - min;
  const sturges = Math.ceil(Math.log2(rowCount) + 1);
  const freedmanDiaconis = iqr === undefined ? 0 : (range * Math.cbrt(rowCount)) / (2 * iqr);
  const limit = Math.min(MAX_SUGGESTED_BINS, Math.max(sturges, Math.sqrt(rowCount)));
  return roundToNiceNumber(range / Math.min(limit, Math.max(sturges, freedmanDiaconis)));
}

/**
 * The width the rows are counted with once, for all coarser widths: a power of
 * ten with 100 to 1,000 bins. The round widths above it are multiples of it, so
 * their counts are sums (`mergeBins`). Integers are never split below 1.
 */
export function finestBinWidth(min: number, max: number, isInteger: boolean): number {
  if (max <= min) return 1;
  const width = scaled(1, Math.floor(Math.log10((max - min) / 100)));
  return isInteger ? Math.max(1, width) : width;
}

/** The round widths (1, 2, 5, 10, ...) from `finest` up to the range of the data. */
export function binWidthSteps(finest: number, range: number): number[] {
  const steps: number[] = [];
  for (let exponent = Math.round(Math.log10(finest)); ; exponent++) {
    for (const mantissa of [1, 2, 5]) {
      const width = scaled(mantissa, exponent);
      if (!(width <= range)) return steps;
      steps.push(width);
    }
  }
}

/** The counts for a wider bin width, or null if it is not a multiple of the finer one. */
export function mergeBins(counts: BinCounts, finest: number, binWidth: number): BinCounts | null {
  const factor = Math.round(binWidth / finest);
  if (factor < 1 || Math.abs(binWidth / finest - factor) > 1e-9 * factor) return null;
  const merged = new Map<number, number>();
  counts.forEach((count, index) => {
    const target = Math.floor(index / factor);
    merged.set(target, (merged.get(target) ?? 0) + count);
  });
  return merged;
}

/** Width of the middle half of the rows, to the precision of the bins. */
export function interquartileRange(counts: BinCounts, binWidth: number): number {
  const bins = Array.from(counts).sort(([a], [b]) => a - b);
  const total = bins.reduce((sum, [, count]) => sum + count, 0);
  const indexAt = (share: number) => {
    let rows = 0;
    return bins.find(([, count]) => (rows += count) >= total * share)?.[0] ?? 0;
  };
  return (indexAt(0.75) - indexAt(0.25)) * binWidth;
}

/**
 * Create a VirtualColumnDefinition for a binned field.
 * 
 * @param sourceField - The column name to bin
 * @param binWidth - The width of each bin
 * @param customName - Optional custom name (defaults to "sourceField_bin")
 * @returns VirtualColumnDefinition ready to be added to virtualColumns array
 */
export function createBinnedFieldDefinition(
  sourceField: string,
  binWidth: number,
  customName?: string
): VirtualColumnDefinition {
  const name = customName || generateBinFieldName(sourceField);
  
  const binConfig: BinnedFieldDefinition = {
    name,
    sourceField,
    binWidth,
  };
  
  return {
    name,
    expression: Number.isInteger(binWidth)
      ? generateBinExpression(sourceField, binWidth)
      : `ROUND(${binIndexExpression(sourceField, binWidth)} * ${binWidth}, ${decimalsOf(binWidth)})`,
    // Don't set output_type - FLOOR() result is naturally numeric and avoids
    // ClickHouse CAST issues (NUMERIC requires precision/scale)
    description: `Bins of ${sourceField} with width ${binWidth}`,
    binConfig,
  };
}

/**
 * Check if a VirtualColumnDefinition is a binned field.
 * 
 * @param vc - VirtualColumnDefinition to check
 * @returns true if this is a binned field
 */
export function isBinnedField(vc: VirtualColumnDefinition): boolean {
  return vc.binConfig !== undefined;
}

/** Bin width of a binned virtual column (its values are bin lower edges), or null. */
export function binWidthOf(field: Field, virtualColumns?: VirtualColumnDefinition[]): number | null {
  const column = virtualColumns?.find(
    (vc) => vc.name === field.columnName || vc.binConfig?.name === field.columnName,
  );
  const width = column?.binConfig?.binWidth;
  return width !== undefined && Number.isFinite(width) && width > 0 ? width : null;
}

/** Marks the fields that are bins with their width. A function that returns the same field when there is nothing to mark. */
export function createBinWidthMarker(
  virtualColumns?: VirtualColumnDefinition[],
): <T extends Field | null | undefined>(field: T) => T {
  return (field) => {
    if (!field) return field;
    const binWidth = field.type === 'dimension' ? binWidthOf(field, virtualColumns) ?? undefined : undefined;
    return field.binWidth === binWidth ? field : { ...field, binWidth };
  };
}

/**
 * If `field` references a binned virtual column, return a Field pointing at
 * the underlying raw source column (so callers can query unbinned values).
 * Otherwise returns the field unchanged.
 *
 * Used by chart types that need raw row values for fields the user has placed
 * on a binned virtual column (e.g. density / KDE, future violin / ridgeline).
 */
export function resolveBinnedFieldToSource(
  field: Field,
  virtualColumns?: VirtualColumnDefinition[],
): Field {
  if (!virtualColumns?.length) return field;

  const vc = virtualColumns.find(
    (column) => column.name === field.columnName || column.binConfig?.name === field.columnName,
  );
  if (vc && isBinnedField(vc) && vc.binConfig) {
    return {
      ...field,
      columnName: vc.binConfig.sourceField,
      is_virtual: false,
    };
  }
  return field;
}
