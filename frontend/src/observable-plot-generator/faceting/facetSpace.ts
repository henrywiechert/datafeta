// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { CategoryOrders, Field } from '../../types';
import { buildObservedFacetCombos, uniqueValuesForField } from './facetUtils';

export interface FacetSpace {
  rowValuesLevels: any[][];
  colValuesLevels: any[][];
  safeRowCombos: any[][];
  safeColCombos: any[][];
}

export function buildFacetSpace(
  rows: any[],
  rowFacetFields: Field[],
  colFacetFields: Field[],
  categoryOrders: CategoryOrders | undefined,
): FacetSpace {
  const rowValuesLevels = rowFacetFields.map((f) => uniqueValuesForField(rows, f, categoryOrders));
  const colValuesLevels = colFacetFields.map((f) => uniqueValuesForField(rows, f, categoryOrders));
  const rowCombos = buildObservedFacetCombos(rows, rowFacetFields, rowValuesLevels);
  const colCombos = buildObservedFacetCombos(rows, colFacetFields, colValuesLevels);

  return {
    rowValuesLevels,
    colValuesLevels,
    safeRowCombos: rowCombos.length > 0 ? rowCombos : [[]],
    safeColCombos: colCombos.length > 0 ? colCombos : [[]],
  };
}
