// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field } from '../../types';
import { getFieldDisplayName } from '../../utils/fieldUtils';

/**
 * Grid layout configuration for faceted charts
 */
export interface GridLayout {
  type: 'grid';
  columns: number;
  rows: number;
  columnSizes: Array<number | 'fr'>;
  rowSizes: Array<number | 'fr'>;
  minColumnSizes?: number[];
  minRowSizes?: number[];
}

/**
 * Facet label configuration for grid headers
 */
export interface FacetLabels {
  rowsLevels?: Array<{ fieldLabel: string; field?: Field; values: any[] }>;
  colsLevels?: Array<{ fieldLabel: string; field?: Field; values: any[] }>;
  groupSpan: { columnsPerFacet: number; rowsPerFacet: number };
  spans: {
    baseCols: number;
    baseRows: number;
    columns: number[];
    rows: number[];
  };
  /**
   * Ordered tuples of facet values in iteration order, parallel to the
   * facet field arrays. When provided, header rendering can compute
   * accurate spans across sparse / non-Cartesian facet spaces.
   */
  rowsOrderedValueTuples?: any[][];
  colsOrderedValueTuples?: any[][];
}

/**
 * Track sizes reported by the cells of one facet column (or row). Facets can
 * differ, e.g. a bar facet column sized by the categories it shows.
 */
export interface FacetTrackSizes {
  sizes?: Array<number | 'fr'>;
  minSizes?: number[];
}

/**
 * Compute grid layout dimensions and sizes.
 * Extracts layout calculation logic from facetGenerator.
 */
export function computeGridLayout(
  baseCols: number,
  baseRows: number,
  colFacetTracks: FacetTrackSizes[],
  rowFacetTracks: FacetTrackSizes[],
): GridLayout {
  const columns = baseCols * colFacetTracks.length;
  const rows = baseRows * rowFacetTracks.length;

  // Each facet contributes its own base tracks
  const columnSizes = colFacetTracks.flatMap((track) => tileTrackSizes(track.sizes, baseCols, 'fr' as const));
  const rowSizes = rowFacetTracks.flatMap((track) => tileTrackSizes(track.sizes, baseRows, 'fr' as const));
  const minColumnSizes = concatOptionalSizes(colFacetTracks, baseCols);
  const minRowSizes = concatOptionalSizes(rowFacetTracks, baseRows);
  
  return {
    type: 'grid',
    columns,
    rows,
    columnSizes,
    rowSizes,
    ...(minColumnSizes ? { minColumnSizes } : {}),
    ...(minRowSizes ? { minRowSizes } : {}),
  };
}

function tileTrackSizes<T extends number | 'fr'>(baseSizes: T[] | undefined, count: number, fallback: T): T[] {
  return baseSizes && baseSizes.length > 0
    ? Array.from({ length: count }, (_, idx) => baseSizes[idx % baseSizes.length])
    : Array.from({ length: count }, () => fallback);
}

function tileOptionalSizes(baseSizes: number[] | undefined, count: number): number[] | undefined {
  return baseSizes && baseSizes.length > 0
    ? Array.from({ length: count }, (_, idx) => baseSizes[idx % baseSizes.length])
    : undefined;
}

function concatOptionalSizes(tracks: FacetTrackSizes[], perFacet: number): number[] | undefined {
  const tiled = tracks.map((track) => tileOptionalSizes(track.minSizes, perFacet));
  return tiled.every((sizes): sizes is number[] => sizes !== undefined) ? tiled.flat() : undefined;
}

/**
 * Compute facet labels with proper span calculations.
 * Moved from facetGenerator to separate layout concerns.
 *
 * `rowOrderedTuples` / `colOrderedTuples` (if provided) capture the
 * iteration order of facet combinations. They are propagated as
 * `rowsOrderedValueTuples` / `colsOrderedValueTuples` for hierarchical
 * header rendering. Fields that have no facets contribute an empty tuple
 * list; callers should pass the safe combos used during cell generation.
 */
export function computeFacetLabels(
  rowFields: Field[],
  colFields: Field[],
  rowValuesLevels: any[][],
  colValuesLevels: any[][],
  baseCols: number,
  baseRows: number,
  rowOrderedTuples?: any[][],
  colOrderedTuples?: any[][],
): FacetLabels {
  return {
    rowsLevels: rowFields.length > 0
      ? rowFields.map((f, i) => ({
          fieldLabel: getFieldDisplayName(f),
          field: f,
          values: rowValuesLevels[i]
        }))
      : undefined,
    colsLevels: colFields.length > 0
      ? colFields.map((f, i) => ({
          fieldLabel: getFieldDisplayName(f),
          field: f,
          values: colValuesLevels[i]
        }))
      : undefined,
    groupSpan: {
      columnsPerFacet: baseCols,
      rowsPerFacet: baseRows
    },
    spans: {
      baseCols,
      baseRows,
      columns: computeLevelSpans(colFields, baseCols, colValuesLevels),
      rows: computeLevelSpans(rowFields, baseRows, rowValuesLevels),
    },
    ...(rowFields.length > 0 && rowOrderedTuples ? { rowsOrderedValueTuples: rowOrderedTuples } : {}),
    ...(colFields.length > 0 && colOrderedTuples ? { colsOrderedValueTuples: colOrderedTuples } : {}),
  };
}

/**
 * Compute span widths for hierarchical facet labels.
 * Each level label should span all inner levels and base plots.
 */
function computeLevelSpans(fields: Field[], base: number, levelValues: any[][]): number[] {
  if (!fields || fields.length === 0) return [];
  const spans: number[] = [];
  for (let i = 0; i < fields.length; i++) {
    const innerLevels = (levelValues || []).slice(i + 1);
    const innerProduct = innerLevels.reduce(
      (acc: number, vals: any[]) => acc * (Array.isArray(vals) ? Math.max(1, vals.length) : 1), 
      1
    );
    spans.push(base * innerProduct);
  }
  return spans;
}
