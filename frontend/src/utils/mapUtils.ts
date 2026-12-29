// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { Feature, MultiPoint } from 'geojson';
import { Field, MapViewBounds, VirtualColumnDefinition } from '../types';
import { binWidthOf } from './binningUtils';

const LON_NAME = /\b(long|lon|lng|longitude)\b/i;
const LAT_NAME = /\b(lat|latitude)\b/i;

const MIN_PAD_DEG = 0.25;
const PAD_RATIO = 0.05;
const DEG = Math.PI / 180;

/** Mercator cannot show the poles; its world is a square that ends at this latitude. */
export const MAP_MAX_LATITUDE = 85.0511287798;

/**
 * [xMin, yMin, xMax, yMax] in map space: x is longitude, y is the Mercator
 * y of the latitude. Both are in degrees, so the world is the square
 * [-180, 180]² and pan/zoom is linear in both axes.
 */
export type MapSpaceBounds = [xMin: number, yMin: number, xMax: number, yMax: number];

/** The whole Mercator world in map space. */
export const MAP_WORLD_SPACE_BOUNDS: MapSpaceBounds = [-180, -180, 180, 180];

/** Mercator y of a latitude, in degrees (180 at MAP_MAX_LATITUDE). */
export function latitudeToMapY(latitude: number): number {
  const lat = Math.max(-MAP_MAX_LATITUDE, Math.min(MAP_MAX_LATITUDE, latitude));
  return Math.log(Math.tan(Math.PI / 4 + (lat * DEG) / 2)) / DEG;
}

export function mapYToLatitude(y: number): number {
  const clamped = Math.max(-180, Math.min(180, y));
  const lat = (2 * Math.atan(Math.exp(clamped * DEG)) - Math.PI / 2) / DEG;
  // Rounding at the world edge can land just past the limit, where d3's Mercator
  // projects to infinity and Plot draws nothing.
  return Math.max(-MAP_MAX_LATITUDE, Math.min(MAP_MAX_LATITUDE, lat));
}

export function geoBoundsToMapSpace([lonMin, latMin, lonMax, latMax]: MapViewBounds): MapSpaceBounds {
  return [lonMin, latitudeToMapY(latMin), lonMax, latitudeToMapY(latMax)];
}

/** Lon/lat bounds of a map-space region, cut to the Mercator world. */
export function mapSpaceToGeoBounds([xMin, yMin, xMax, yMax]: MapSpaceBounds): MapViewBounds {
  return [Math.max(-180, xMin), mapYToLatitude(yMin), Math.min(180, xMax), mapYToLatitude(yMax)];
}

/**
 * Lon/lat bounds of a dragged map-space rectangle, rounded outwards to the
 * decimals `resolution` (degrees per pixel) can tell apart.
 */
export function roundedGeoBounds(rectangle: MapSpaceBounds, resolution: number): MapViewBounds {
  const factor = 10 ** Math.min(9, Math.max(0, Math.ceil(-Math.log10(resolution))));
  const down = (value: number) => Math.floor(value * factor) / factor;
  const up = (value: number) => Math.ceil(value * factor) / factor;
  const [lonMin, latMin, lonMax, latMax] = mapSpaceToGeoBounds(rectangle);
  return [Math.max(-180, down(lonMin)), Math.max(-90, down(latMin)), Math.min(180, up(lonMax)), Math.min(90, up(latMax))];
}

export function isNumericGeoField(field: Field): boolean {
  return field.dataType === 'integer' || field.dataType === 'float';
}

/**
 * Innermost lon/lat dimension on each shelf (Tableau-style): continuous, or a
 * binned virtual column (a discrete dimension, drawn at its bin centres).
 */
export function pickMapAxisFields(
  xFields: Field[],
  yFields: Field[],
  virtualColumns?: VirtualColumnDefinition[],
): { lonField: Field; latField: Field } | null {
  const isGeoAxisField = (f: Field) =>
    f.type === 'dimension' &&
    isNumericGeoField(f) &&
    (f.flavour === 'continuous' || binWidthOf(f, virtualColumns) !== null);
  const lonField = [...xFields].reverse().find(isGeoAxisField);
  const latField = [...yFields].reverse().find(isGeoAxisField);
  if (!lonField || !latField) return null;
  return { lonField, latField };
}

export function isMapAllowed(
  xFields: Field[],
  yFields: Field[],
  virtualColumns?: VirtualColumnDefinition[],
): boolean {
  const picked = pickMapAxisFields(xFields, yFields, virtualColumns);
  if (!picked) return false;
  const xHasMeasure = xFields.some((f) => f.type === 'measure');
  const yHasMeasure = yFields.some((f) => f.type === 'measure');
  return !(xHasMeasure && yHasMeasure);
}

export function looksLikeLongitudeField(field: Field): boolean {
  const names = [field.columnName, field.displayAlias || ''].join(' ');
  return LON_NAME.test(names);
}

export function looksLikeLatitudeField(field: Field): boolean {
  const names = [field.columnName, field.displayAlias || ''].join(' ');
  return LAT_NAME.test(names);
}

export function shouldWarnGeoScatter(
  globalChartType: string | null | undefined,
  xFields: Field[],
  yFields: Field[],
): boolean {
  if (globalChartType === 'map') return false;
  const picked = pickMapAxisFields(xFields, yFields);
  if (!picked) return false;
  return looksLikeLongitudeField(picked.lonField) && looksLikeLatitudeField(picked.latField);
}

export function isValidGeoCoordinate(lon: number, lat: number): boolean {
  return (
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= -180 &&
    lon <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

/** A valid coordinate the Mercator map can place (not at the poles). */
export function isMappableCoordinate(lon: number, lat: number): boolean {
  return isValidGeoCoordinate(lon, lat) && Math.abs(lat) <= MAP_MAX_LATITUDE;
}

/** A coordinate cell as a number; null and blank are NaN (Number() would make them 0). */
function geoNumber(value: unknown): number {
  return value === null || value === undefined || value === '' ? NaN : Number(value);
}

/** Row columns the map positions dots with when a lon/lat field is binned. */
export const MAP_BIN_CENTRE_LON = '__mapBinCentreLon';
export const MAP_BIN_CENTRE_LAT = '__mapBinCentreLat';

/**
 * Binned lon/lat values are bin lower edges (`FLOOR(x / w) * w`). For a binned
 * field, copies each row with its bin centre in an extra column and returns
 * that column to position by; the original value stays for tooltips. Rows of
 * an unbinned map are returned as they are.
 */
export function centreMapBins(
  rows: any[],
  lonColumn: string,
  latColumn: string,
  lonBinWidth: number | null,
  latBinWidth: number | null,
): { rows: any[]; lonColumn: string; latColumn: string } {
  if (lonBinWidth === null && latBinWidth === null) return { rows, lonColumn, latColumn };
  const centre = (value: unknown, width: number | null) =>
    width === null ? geoNumber(value) : geoNumber(value) + width / 2;
  return {
    rows: rows.map((row) => ({
      ...row,
      [MAP_BIN_CENTRE_LON]: centre(row?.[lonColumn], lonBinWidth),
      [MAP_BIN_CENTRE_LAT]: centre(row?.[latColumn], latBinWidth),
    })),
    lonColumn: MAP_BIN_CENTRE_LON,
    latColumn: MAP_BIN_CENTRE_LAT,
  };
}

/**
 * The bin starts whose centres lie between `min` and `max`: the range for a
 * filter on a binned lon/lat column that keeps the dots drawn in that range.
 * An unbinned range is returned as it is.
 */
export function binStartsCentredIn(min: number, max: number, binWidth: number | null): { min: number; max: number } {
  if (binWidth === null) return { min, max };
  // Without the rounding, 8.41 - 0.05 would read 8.360000000000001 in the filter.
  const shifted = (value: number) => Number((value - binWidth / 2).toFixed(9));
  return { min: shifted(min), max: shifted(max) };
}

export function filterValidGeoRows(rows: any[], lonColumn: string, latColumn: string): any[] {
  return rows.filter((row) => {
    const lon = geoNumber(row?.[lonColumn]);
    const lat = geoNumber(row?.[latColumn]);
    return isMappableCoordinate(lon, lat);
  });
}

/** Returns [lonMin, latMin, lonMax, latMax] with padding, or null when no valid points. */
export function computeGeoBounds(
  rows: any[],
  lonColumn: string,
  latColumn: string,
): [number, number, number, number] | null {
  let lonMin = Infinity;
  let lonMax = -Infinity;
  let latMin = Infinity;
  let latMax = -Infinity;
  let count = 0;

  for (const row of rows) {
    const lon = geoNumber(row?.[lonColumn]);
    const lat = geoNumber(row?.[latColumn]);
    if (!isMappableCoordinate(lon, lat)) continue;
    count += 1;
    lonMin = Math.min(lonMin, lon);
    lonMax = Math.max(lonMax, lon);
    latMin = Math.min(latMin, lat);
    latMax = Math.max(latMax, lat);
  }

  if (count === 0) return null;

  let lonSpan = lonMax - lonMin;
  let latSpan = latMax - latMin;
  if (lonSpan === 0) {
    lonMin -= MIN_PAD_DEG;
    lonMax += MIN_PAD_DEG;
    lonSpan = MIN_PAD_DEG * 2;
  }
  if (latSpan === 0) {
    latMin -= MIN_PAD_DEG;
    latMax += MIN_PAD_DEG;
    latSpan = MIN_PAD_DEG * 2;
  }

  const lonPad = Math.max(lonSpan * PAD_RATIO, MIN_PAD_DEG);
  const latPad = Math.max(latSpan * PAD_RATIO, MIN_PAD_DEG);

  return [
    Math.max(-180, lonMin - lonPad),
    Math.max(-90, latMin - latPad),
    Math.min(180, lonMax + lonPad),
    Math.min(90, latMax + latPad),
  ];
}

/**
 * Build a projection `domain` for Observable Plot: the bbox corners as a
 * MultiPoint. On Mercator, which is rectilinear, the plot frame then shows
 * exactly the bbox (letterboxed to the frame's aspect ratio).
 */
export function boundsToProjectionDomain(
  bounds: [number, number, number, number],
): Feature<MultiPoint> {
  const [lonMin, latMin, lonMax, latMax] = bounds;
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'MultiPoint',
      coordinates: [
        [lonMin, latMin],
        [lonMax, latMin],
        [lonMax, latMax],
        [lonMin, latMax],
      ],
    },
  };
}

export const MAP_ATTRIBUTION = 'Country outlines and city names © Natural Earth';

/** Plot id for a single (non-faceted) map cell. */
export const MAP_SINGLE_PLOT_ID = 'map';

/** Whether a viewport key belongs to the cell of a map without facets (`column@map`, or `column@map:x` of a choropleth). */
export function isSingleMapViewportKey(key: string): boolean {
  return new RegExp(`@${MAP_SINGLE_PLOT_ID}(:[xy])?$`).test(key);
}

/**
 * Plot id of a map cell; it keys the cell's pan/zoom view. A facet cell is
 * named by its facet fields and values, not its grid position, so it keeps its
 * view when cells reorder, and a view never passes to another cell. Encoded so
 * no value can contain the viewport key separator ('@').
 */
export function formatMapPlotId(
  facetPosition: { row: number; col: number },
  isFaceted: boolean,
  facet?: { rowFacetFields: Field[]; colFacetFields: Field[]; rowValues: unknown[]; colValues: unknown[] },
): string {
  if (!isFaceted) return MAP_SINGLE_PLOT_ID;
  if (!facet) return `${MAP_SINGLE_PLOT_ID}-r${facetPosition.row}-c${facetPosition.col}`;
  const pairs = (fields: Field[], values: unknown[]) =>
    fields.map((field, i) => [field.columnName, values[i] instanceof Date ? (values[i] as Date).toISOString() : values[i] ?? null]);
  const identity = JSON.stringify([pairs(facet.rowFacetFields, facet.rowValues), pairs(facet.colFacetFields, facet.colValues)]);
  return `${MAP_SINGLE_PLOT_ID}-${encodeURIComponent(identity)}`;
}
