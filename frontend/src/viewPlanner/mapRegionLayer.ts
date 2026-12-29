// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Map region layer: regions filled under a map's points.
 *
 * A map with lon/lat on X/Y and a field on Regions draws points over region
 * fills. The points stay the main query (raw or binned, point budget, zoom
 * refinement). The fills come from a side query of their own, a "layer": the
 * query the same sheet would run as a choropleth of the region fill field
 * (Regions field, the facet fields, the Fill by field, the same filters),
 * cached and not re-run on pan/zoom. Region values cannot be summed from the
 * point rows: sampling and binning make them wrong, and AVG or COUNT DISTINCT
 * do not re-aggregate.
 *
 * The Fill by field colours the regions and Color the points: the points query
 * leaves out the Regions and Fill by fields. Only the layer queries Fill by;
 * without points (a choropleth) Color fills the regions and Fill by is unused.
 */

import type { Field, FilterConfig, VirtualColumnDefinition } from '../types';
import { pickMapAxisFields } from '../utils/mapUtils';
import type { BuildViewSpecInput } from './types';

export interface MapRegionLayerSpec {
  /** Columns of the points' lon and lat, whose zoom the layer leaves out (mapRegionLayerFilters). */
  coordinateColumns: string[];
  regionField: Field;
  /** Fills the regions (the Fill by field); null fills them in one colour. */
  colorField: Field | null;
  /** The discrete X/Y fields (facets), so each facet cell gets its own region values. */
  xFacetFields: Field[];
  yFacetFields: Field[];
}

/**
 * The region layer of a map with points and a Regions field; undefined for any
 * other view. Expects active (not disabled) axis fields.
 */
export function planMapRegionLayer(input: BuildViewSpecInput): MapRegionLayerSpec | undefined {
  if (input.globalChartType !== 'map' || !input.regionField) return undefined;
  const picked = pickMapAxisFields(input.xAxisFields, input.yAxisFields, input.virtualColumns);
  if (!picked) return undefined;
  const isFacet = (field: Field) =>
    field.flavour === 'discrete' && field.id !== picked.lonField.id && field.id !== picked.latField.id;
  return {
    coordinateColumns: [picked.lonField.columnName, picked.latField.columnName],
    regionField: input.regionField,
    colorField: input.regionFillField ?? null,
    xFacetFields: input.xAxisFields.filter(isFacet),
    yFacetFields: input.yAxisFields.filter(isFacet),
  };
}

/**
 * The filters of the layer: all but a zoom to a part of the map. That would
 * leave a region cut by the rectangle with a smaller value.
 */
export function mapRegionLayerFilters(
  layer: MapRegionLayerSpec,
  filterConfigurations: Record<string, FilterConfig>,
): Record<string, FilterConfig> {
  return Object.fromEntries(
    Object.entries(filterConfigurations)
      .filter(([, config]) => !(config.isZoomFilter && layer.coordinateColumns.includes(config.columnName))),
  );
}

/** The view input of the points: without the fields the region layer draws. */
export function withoutMapRegionLayerFields(input: BuildViewSpecInput): BuildViewSpecInput {
  return { ...input, regionField: null, regionFillField: null };
}

/**
 * The layer's own view input: a choropleth of the same sheet (no lon/lat), so
 * its query is the one the sheet would run without points.
 */
export function mapRegionLayerViewInput(
  layer: MapRegionLayerSpec,
  filterConfigurations: Record<string, FilterConfig>,
  virtualColumns?: VirtualColumnDefinition[],
): BuildViewSpecInput {
  return {
    globalChartType: 'map',
    xAxisFields: layer.xFacetFields,
    yAxisFields: layer.yFacetFields,
    regionField: layer.regionField,
    colorField: layer.colorField,
    filterConfigurations,
    virtualColumns,
  };
}
