// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { CategoryOrders, Field } from '../../types';
import { getFieldColumnName } from '../helpers/fields';
import { categoryIdentity, categoryOrderOf, sortedUniqueValues } from '../utils/categoryOrder';

/**
 * Result of bar/tick strip detection.
 * Used by both facet generation and validation.
 */
export interface BarChartDetectionResult {
  /** Whether this is a bar or tick strip chart */
  isBarOrTickStrip: boolean;
  /** Bar orientation: barX (horizontal) or barY (vertical) */
  barOrientation: 'barX' | 'barY' | null;
  /** Which axis has the categories (opposite to bar direction) */
  categoryAxis: 'x' | 'y' | null;
  /** The field used for categories on the category axis, if any */
  categoryField: Field | null;
}

/**
 * Detect if the field configuration represents a bar chart or tick strip.
 * 
 * Bar/tick strip detection logic:
 * - One axis has measure(s) or continuous dimension(s)
 * - Other axis has discrete dimension(s) for categories
 * 
 * This is shared between facetGenerator and facetValidation to ensure
 * consistent behavior when determining which field is used for categories
 * vs which are used for faceting.
 */
export function detectBarChartConfiguration(
  xFields: Field[],
  yFields: Field[]
): BarChartDetectionResult {
  // Check if this is a bar/tick strip scenario. A discrete measure does not
  // count as a continuous measure here — it facets like a discrete dimension.
  const xMeasure = xFields.find((f) => f.type === 'measure' && f.flavour === 'continuous');
  const yMeasure = yFields.find((f) => f.type === 'measure' && f.flavour === 'continuous');
  const xContinuousDim = xFields.find((f) => f.type === 'dimension' && f.flavour === 'continuous');
  const yContinuousDim = yFields.find((f) => f.type === 'dimension' && f.flavour === 'continuous');

  // Detect bar/tick strip orientation: continuous field on one axis, discrete on other
  let barOrientation: 'barX' | 'barY' | null = null;
  if ((xMeasure || xContinuousDim) && !yMeasure && !yContinuousDim) {
    barOrientation = 'barX';
  } else if ((yMeasure || yContinuousDim) && !xMeasure && !xContinuousDim) {
    barOrientation = 'barY';
  }

  if (!barOrientation) {
    return {
      isBarOrTickStrip: false,
      barOrientation: null,
      categoryAxis: null,
      categoryField: null,
    };
  }

  // Category axis is opposite to bar orientation
  const categoryAxis = barOrientation === 'barX' ? 'y' : 'x';
  const axisFields = categoryAxis === 'x' ? xFields : yFields;
  const discreteFields = axisFields.filter((f) => f.flavour === 'discrete');

  // The last discrete field on the category axis is used for categories
  const categoryField = discreteFields.length > 0
    ? discreteFields[discreteFields.length - 1]
    : null;

  return {
    isBarOrTickStrip: true,
    barOrientation,
    categoryAxis,
    categoryField,
  };
}

/**
 * Compare two values for equality, handling Date objects by timestamp.
 */
function valuesEqual(a: any, b: any): boolean {
  if (a === b) return true;
  // Compare Date objects by timestamp value, not reference
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  return false;
}

/**
 * Filter rows by multiple facet field values (hierarchical faceting).
 * This is the primary filtering function used in faceted grid generation.
 */
export function filterRowsByFacets(
  rows: any[],
  rowFields: Field[],
  rowValues: any[],
  colFields: Field[],
  colValues: any[],
  /** A row without a value (null) for a facet field belongs to every cell of that field. */
  nullMatchesAll = false,
): any[] {
  const matches = (row: any, col: string, v: any) =>
    v === undefined || (nullMatchesAll && row[col] == null) || valuesEqual(row[col], v);
  return rows.filter((row) => {
    for (let i = 0; i < rowFields.length; i++) {
      if (!matches(row, getFieldColumnName(rowFields[i]), rowValues[i])) return false;
    }
    for (let j = 0; j < colFields.length; j++) {
      if (!matches(row, getFieldColumnName(colFields[j]), colValues[j])) return false;
    }
    return true;
  });
}

/**
 * Tells whether a row puts a mark on a value axis: on every axis that has
 * continuous fields (measures, continuous dimensions), one of them has a
 * value. A bar needs its measure, a point both of its coordinates.
 *
 * Facet rows/columns and bar categories are listed from the rows that pass, so
 * a group whose values are all NULL takes no space in the grid. The cells
 * still receive all of their rows; what a NULL inside a series means is the
 * chart type's decision.
 *
 * Every row passes when the view has no continuous axis field in its result
 * (heatmap, box-plot summary) or when no row has a value at all; the grid is
 * then laid out as the data lists it.
 */
export function createValueToDrawTest(rows: any[], xFields: Field[], yFields: Field[]): (row: any) => boolean {
  const everyRow = () => true;
  if (rows.length === 0) return everyRow;
  const valueColumns = (fields: Field[]) => fields
    .filter((f) => f.flavour === 'continuous')
    .map((f) => getFieldColumnName(f))
    .filter((column) => column in rows[0]);
  const xColumns = valueColumns(xFields);
  const yColumns = valueColumns(yFields);
  if (xColumns.length === 0 && yColumns.length === 0) return everyRow;

  const hasValue = (row: any, columns: string[]) =>
    columns.length === 0 || columns.some((column) => row[column] != null);
  const test = (row: any) => hasValue(row, xColumns) && hasValue(row, yColumns);
  return rows.some(test) ? test : everyRow;
}

/** The rows that pass `createValueToDrawTest`; the same array when all do. */
export function rowsWithValueToDraw(rows: any[], xFields: Field[], yFields: Field[]): any[] {
  const drawable = rows.filter(createValueToDrawTest(rows, xFields, yFields));
  return drawable.length === rows.length ? rows : drawable;
}

/**
 * Builds the facet value combinations that actually occur in the data, so
 * combinations without any row (e.g. a city under the wrong region) are not
 * rendered as empty grid rows/columns. Combinations are ordered
 * lexicographically by each level's position in `valuesLevels`.
 */
export function buildObservedFacetCombos(rows: any[], fields: Field[], valuesLevels: any[][]): any[][] {
  if (fields.length === 0) return [];
  const columns = fields.map((f) => getFieldColumnName(f));
  const indexByLevel = valuesLevels.map(
    (values) => new Map<any, number>(values.map((v, i) => [categoryIdentity(v), i]))
  );
  const seen = new Map<string, number[]>();
  for (const row of rows) {
    const indices = columns.map((col, level) => indexByLevel[level].get(categoryIdentity(row[col])) ?? -1);
    const key = indices.join(',');
    if (!seen.has(key)) seen.set(key, indices);
  }
  return Array.from(seen.values())
    .sort((a, b) => {
      for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return a[i] - b[i];
      }
      return 0;
    })
    .map((indices) => indices.map((idx, level) => valuesLevels[level][idx]));
}

/**
 * Keeps the values of `domain`, in order, that occur in `field` within `rows`.
 */
export function observedDomainValues(domain: any[], rows: any[], field: Field): any[] {
  const col = getFieldColumnName(field);
  const observed = new Set(rows.map((row) => categoryIdentity(row[col])));
  return domain.filter((value) => observed.has(categoryIdentity(value)));
}

/**
 * Counts unique values for a field without sorting or materializing the values.
 */
export function countUniqueValuesForField(rows: any[], field: Field): number {
  const col = getFieldColumnName(field);
  const seen = new Set<string | number>();
  rows.forEach((row) => {
    const v = row[col];
    const key = v instanceof Date ? v.getTime() : v;
    seen.add(key);
  });
  return seen.size;
}

/**
 * Returns the unique values for a given field from the dataset, in the order
 * the sheet has for it.
 */
export function uniqueValuesForField(rows: any[], field: Field, orders: CategoryOrders | undefined): any[] {
  return sortedUniqueValues(rows, getFieldColumnName(field), categoryOrderOf(orders, field));
}
