// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Facet validation utilities.
 * 
 * Validates facet counts before rendering to prevent browser overwhelm
 * when too many facets would be created.
 */

import { Field } from '../../types';
import { ChartGenerationContext } from '../types';
import { FacetPlan } from './facetPlanner';
import { buildObservedFacetCombos, uniqueValuesForField, detectBarChartConfiguration, rowsWithValueToDraw } from './facetUtils';

/**
 * Maximum number of facets allowed in a single direction (rows or columns)
 * before showing a warning to the user.
 */
export const FACET_LIMIT = 500;

/**
 * Result of facet validation, including counts and which direction exceeds the limit.
 */
export interface FacetValidationResult {
  /** Whether the facet counts are within acceptable limits */
  isValid: boolean;
  /** Number of row facets (row facet value combinations present in the data) */
  rowFacetCount: number;
  /** Number of column facets (column facet value combinations present in the data) */
  colFacetCount: number;
  /** Fields contributing to row facets */
  rowFacetFields: Field[];
  /** Fields contributing to column facets */
  colFacetFields: Field[];
  /** Which direction exceeds the limit, if any */
  exceedsLimit: 'row' | 'col' | 'both' | null;
}

/**
 * Determines if a bar/tick strip category field should be excluded from faceting.
 * 
 * In bar/tick strip scenarios, one discrete dimension is used for the category axis
 * (e.g., the bars' categories) and should not count toward faceting.
 */
function getCategoryFieldId(context: ChartGenerationContext): string | null {
  const detection = detectBarChartConfiguration(context.xFields, context.yFields);
  return detection.categoryField?.id ?? null;
}

function countObservedFacetCombos(rows: any[], fields: Field[]): number {
  if (fields.length === 0) return 1;
  const valuesLevels = fields.map((f) => uniqueValuesForField(rows, f, undefined));
  return buildObservedFacetCombos(rows, fields, valuesLevels).length;
}

/**
 * Validates facet counts based on the query result data.
 * 
 * This should be called after the query returns but before chart generation,
 * using actual unique values from the result data (which respects filters).
 * 
 * @param context - The chart generation context with query results
 * @param plan - The facet plan specifying row and column facet fields
 * @returns Validation result with counts and limit status
 */
export function validateFacetCounts(
  context: ChartGenerationContext,
  plan: FacetPlan
): FacetValidationResult {
  const { queryResult } = context;
  const { rowFacetFields, colFacetFields } = plan;

  // Get the category field ID to exclude from facet counting
  const categoryFieldId = getCategoryFieldId(context);

  // Filter out the category field from faceting (it's used for bar categories, not facets)
  const effectiveRowFacetFields = rowFacetFields.filter((f) => f.id !== categoryFieldId);
  const effectiveColFacetFields = colFacetFields.filter((f) => f.id !== categoryFieldId);

  // Facet counts are the value combinations that occur in the data, matching
  // the grid built by buildFacetSpace (empty combinations are not rendered).
  // No facet fields in a direction means 1 implicit row/column.
  const drawableRows = rowsWithValueToDraw(queryResult.rows, context.xFields, context.yFields);
  const rowFacetCount = countObservedFacetCombos(drawableRows, effectiveRowFacetFields);
  const colFacetCount = countObservedFacetCombos(drawableRows, effectiveColFacetFields);

  // Determine which direction(s) exceed the limit
  const rowExceeds = rowFacetCount > FACET_LIMIT;
  const colExceeds = colFacetCount > FACET_LIMIT;
  
  let exceedsLimit: 'row' | 'col' | 'both' | null = null;
  if (rowExceeds && colExceeds) {
    exceedsLimit = 'both';
  } else if (rowExceeds) {
    exceedsLimit = 'row';
  } else if (colExceeds) {
    exceedsLimit = 'col';
  }

  return {
    isValid: exceedsLimit === null,
    rowFacetCount,
    colFacetCount,
    rowFacetFields: effectiveRowFacetFields,
    colFacetFields: effectiveColFacetFields,
    exceedsLimit,
  };
}
