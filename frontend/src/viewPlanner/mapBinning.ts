// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Map binning: a map whose query aggregates (a measure on color/size/...)
 * groups lon/lat into squares in the query instead of by exact coordinates.
 *
 * The squares are two hidden virtual columns (`FLOOR(x / w) * w`, so values are
 * bin lower edges). They exist only in the map's query: not in the field list,
 * the sheet, or other chart types. The map draws each bin at its centre.
 */

import type { Field, MapChartParams, UserChartType, VirtualColumnDefinition } from '../types';
import { generateBinExpression } from '../utils/binningUtils';
import { isNumericGeoField } from '../utils/mapUtils';

export const MAP_BIN_LON_COLUMN = '__map_bin_lon';
export const MAP_BIN_LAT_COLUMN = '__map_bin_lat';

export interface MapBinningSpec {
  /** The shelf fields being binned (the map's lon and lat). */
  lonField: Field;
  latField: Field;
  /** Bin width in degrees; null while the automatic width is not known yet. */
  width: number | null;
}

/** Innermost continuous numeric dimension on a shelf, or undefined. */
function pickContinuous(fields: Field[]): Field | undefined {
  return [...fields]
    .reverse()
    .find((f) => f.type === 'dimension' && f.flavour === 'continuous' && isNumericGeoField(f));
}

/**
 * The lon/lat fields to bin, or undefined when the map should not be binned:
 * not a map, the user chose points, the query does not aggregate, or lon/lat
 * are not continuous (already binned by the user, or discrete).
 */
export function mapBinningFields(input: {
  globalChartType?: UserChartType | null;
  xAxisFields: Field[];
  yAxisFields: Field[];
  mapParams?: MapChartParams;
  aggregates: boolean;
}): { lonField: Field; latField: Field } | undefined {
  if (input.globalChartType !== 'map') return undefined;
  if (input.mapParams?.binning === 'points') return undefined;
  if (!input.aggregates) return undefined;
  const lonField = pickContinuous(input.xAxisFields);
  const latField = pickContinuous(input.yAxisFields);
  if (!lonField || !latField) return undefined;
  return { lonField, latField };
}

/** The query field that stands in for lon or lat once the width is known. */
export function mapBinField(axis: 'lon' | 'lat', field: Field): Field {
  return {
    ...field,
    columnName: axis === 'lon' ? MAP_BIN_LON_COLUMN : MAP_BIN_LAT_COLUMN,
    flavour: 'discrete',
    dataType: 'float',
    is_virtual: true,
    // The bin column is a plain number: no datetime handling, casts or alias.
    dateTimePart: undefined,
    dateTimeMode: undefined,
    castType: undefined,
    castReplacement: undefined,
    displayAlias: undefined,
  };
}

/** Definitions of the hidden bin columns for the query; none until the width is known. */
export function mapBinVirtualColumns(binning: MapBinningSpec): VirtualColumnDefinition[] {
  const { width } = binning;
  if (width === null || !Number.isFinite(width) || width <= 0) return [];
  return [
    {
      name: MAP_BIN_LON_COLUMN,
      expression: generateBinExpression(binning.lonField.columnName, width),
      output_type: 'numeric',
    },
    {
      name: MAP_BIN_LAT_COLUMN,
      expression: generateBinExpression(binning.latField.columnName, width),
      output_type: 'numeric',
    },
  ];
}

/** True when a query's virtual columns include the hidden map bin columns. */
export function usesMapBinColumns(virtualColumns?: VirtualColumnDefinition[]): boolean {
  return !!virtualColumns?.some(
    (vc) => vc.name === MAP_BIN_LON_COLUMN || vc.name === MAP_BIN_LAT_COLUMN,
  );
}
