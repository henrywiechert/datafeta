// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Map binning: a map whose query aggregates (a measure on color/size/...)
 * groups lon/lat into squares in the query instead of by exact coordinates.
 *
 * The squares are two hidden virtual columns (`FLOOR(x / w) * w`, so values are
 * bin lower edges). They exist only in the map's query: not in the field list,
 * the sheet, or other chart types. The map draws each bin at its centre.
 */

import type {
  Field,
  Filter,
  MapChartParams,
  MapViewBounds,
  UserChartType,
  VirtualColumnDefinition,
} from '../types';
import { generateBinExpression, roundToNiceNumber } from '../utils/binningUtils';
import { isNumericGeoField, MAP_MAX_LATITUDE } from '../utils/mapUtils';

export const MAP_BIN_LON_COLUMN = '__map_bin_lon';
export const MAP_BIN_LAT_COLUMN = '__map_bin_lat';

export interface MapBinningSpec {
  /** The shelf fields being binned (the map's lon and lat). */
  lonField: Field;
  latField: Field;
  /** Bin width in degrees; null while the automatic width is not known yet. */
  width: number | null;
  /**
   * Zoomed in: only bins inside this lon/lat region are queried (the view plus
   * a margin, on bin edges). Absent: the whole data.
   */
  region?: MapViewBounds;
}

/** At most this many bins on the longer side of the data's extent or of the view. */
export const MAP_MAX_BINS = 64;

/** Nice bin width (rounded up) for a lon/lat span, or null without a usable span. */
export function autoBinWidthForExtent(lonSpan: number, latSpan: number): number | null {
  const span = Math.max(lonSpan, latSpan);
  if (!Number.isFinite(span) || span <= 0) return null;
  return roundToNiceNumber(span / MAP_MAX_BINS);
}

/** Bins of a zoomed-in map: a width finer than the home width, and the region queried. */
export interface MapViewBinning {
  width: number;
  region: MapViewBounds;
}

/** Share of the view's span queried beyond each side, so small pans need no re-query. */
export const MAP_VIEW_MARGIN = 0.25;

function regionContains(region: MapViewBounds, view: MapViewBounds): boolean {
  return view[0] >= region[0] && view[1] >= region[1] && view[2] <= region[2] && view[3] <= region[3];
}

/**
 * Bins for the map's visible lon/lat bounds. Null (bin the whole data at the
 * home width) when there is no view or the view would not get finer bins.
 * Returns `current` itself while its width still fits the view and its region
 * still covers it, so panning and zooming within one width step do not re-query.
 */
export function nextMapViewBinning(
  current: MapViewBinning | null,
  view: MapViewBounds | null,
  homeWidth: number | null,
): MapViewBinning | null {
  if (!view || homeWidth === null) return null;
  const lonSpan = view[2] - view[0];
  const latSpan = view[3] - view[1];
  const width = autoBinWidthForExtent(lonSpan, latSpan);
  if (width === null || width >= homeWidth) return null;
  if (current && current.width === width && regionContains(current.region, view)) return current;

  const down = (v: number) => Math.floor(v / width) * width;
  const up = (v: number) => Math.ceil(v / width) * width;
  const round = (v: number) => Number(v.toPrecision(12)); // 0.1 * 3 → 0.3
  const region: MapViewBounds = [
    round(Math.max(-180, down(view[0] - lonSpan * MAP_VIEW_MARGIN))),
    round(Math.max(-90, down(view[1] - latSpan * MAP_VIEW_MARGIN))),
    round(Math.min(180, up(view[2] + lonSpan * MAP_VIEW_MARGIN))),
    round(Math.min(90, up(view[3] + latSpan * MAP_VIEW_MARGIN))),
  ];
  return { width, region };
}

/** Filters that keep a zoomed map's query to its region; none without one. */
export function mapRegionFilters(binning: MapBinningSpec | undefined): Filter[] {
  const region = binning?.region;
  if (!binning || !region || binning.width === null) return [];
  const lon = binning.lonField.columnName;
  const lat = binning.latField.columnName;
  const filters: Filter[] = [];
  // Edges at the world's limits filter nothing; leave them out.
  if (region[0] > -180) filters.push({ field: lon, operator: '>=', value: region[0] });
  if (region[2] < 180) filters.push({ field: lon, operator: '<', value: region[2] });
  if (region[1] > -MAP_MAX_LATITUDE) filters.push({ field: lat, operator: '>=', value: region[1] });
  if (region[3] < MAP_MAX_LATITUDE) filters.push({ field: lat, operator: '<', value: region[3] });
  return filters;
}

/**
 * Identity of a zoomed-in map's bins (width and region); '' when the map bins
 * its whole data or is not binned. Other width changes come with a queryVersion
 * bump or a pending query already.
 */
export function mapRegionKey(binning: MapBinningSpec | undefined): string {
  if (!binning?.region) return '';
  return JSON.stringify([binning.width, binning.region]);
}

/** Innermost continuous numeric dimension on a shelf, or undefined. */
function pickContinuous(fields: Field[]): Field | undefined {
  return [...fields]
    .reverse()
    .find((f) => f.type === 'dimension' && f.flavour === 'continuous' && isNumericGeoField(f));
}

/** The continuous numeric lon/lat of a map, or undefined without both. */
export function mapContinuousLonLat(input: {
  globalChartType?: UserChartType | null;
  xAxisFields: Field[];
  yAxisFields: Field[];
}): { lonField: Field; latField: Field } | undefined {
  if (input.globalChartType !== 'map') return undefined;
  const lonField = pickContinuous(input.xAxisFields);
  const latField = pickContinuous(input.yAxisFields);
  return lonField && latField ? { lonField, latField } : undefined;
}

/**
 * Bin width a points map uses to size its query region. Only a view finer than
 * this (that is, narrower than the world) is limited to a region.
 */
export const MAP_POINTS_HOME_WIDTH = autoBinWidthForExtent(360, 170) as number;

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
  return mapContinuousLonLat(input);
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
