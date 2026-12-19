// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Choropleth map cell: a region field (country or admin-1 names or codes) on X
 * or Y instead of lon/lat, its regions filled by the colour field.
 *
 * Matching the values to regions (utils/mapRegions) needs tables, and filling
 * them needs shapes, which all load lazily (utils/mapRegionData). So the cell
 * resolves them at draw time, in the frame's `dataMarks`: until they are
 * loaded it draws the basemap with a note and returns the load as `pending`
 * (ObservablePlot draws again once it settles). The home view is read at every
 * draw too, so it follows once the regions are known; nothing re-runs the
 * chart generation.
 *
 * One region shows one row: further rows naming the same region, and values
 * naming no region, are left out and counted in the corner note (its hover
 * lists them).
 */
import * as Plot from '@observablehq/plot';
import type { Geometry } from 'geojson';
import { ColorChannel, Field, MapViewBounds } from '../../types';
import { DEFAULT_CHART_COLOR } from '../../config/chartLayoutConfig';
import { getFieldDisplayName, getResultColumnName } from '../../utils/fieldUtils';
import { T } from '../../theme/tokens';
import { computeGeoBounds, geoBoundsToMapSpace, MAP_SINGLE_PLOT_ID, MAP_WORLD_SPACE_BOUNDS, MapSpaceBounds } from '../../utils/mapUtils';
import { pickBasemapDetail, type BasemapDetail } from '../../utils/mapBasemap';
import type { MapTileConfig } from '../../utils/mapTiles';
import { regionValueKey, type MapRegion } from '../../utils/mapRegions';
import { getShapeSet, getShapeSetIndex } from '../../utils/mapShapeSets';
import { resolveRegionMatch, resolveRegionShapes, type MapRegionSetting } from '../../utils/mapRegionData';
import { cellViewportKey } from '../viewport/chartViewport';
import type { ChartViewport } from '../viewport/chartViewport';
import { deriveColorScaleInfo, ColorScaleInfo } from '../utils/colorSchemeUtils';
import { createTooltipFieldsGetter } from '../utils/tooltipUtils';
import { addMapFrame, mapColorScaleOptions, mapCreditMark, mapNoteMark } from './mapFrame';

export const CHOROPLETH_LOADING_NOTE = 'Loading regions…';
/** Own shapes that are not in memory (a reloaded page: unsaved shapes are lost). */
export const CHOROPLETH_SHAPES_MISSING_NOTE = 'The shapes for this map are not loaded';
/** Fill opacity over raster tiles, so their place names stay readable. */
const FILL_OPACITY_OVER_TILES = 0.7;
/** At most this many values are listed in the note's hover text. */
const NOTE_LIST_MAX = 20;

export interface ChoroplethOptionsInput {
  /** The cell's rows. */
  rows: any[];
  /** The whole result: the region level and admin-1 countries are decided on it, so facet cells agree. */
  allRows: any[];
  regionField: Field;
  regionSetting?: MapRegionSetting;
  /** The user's shapes, for the `custom` setting. */
  shapeSetId?: string | null;
  color?: ColorChannel;
  colorScaleInfo?: ColorScaleInfo | null;
  tooltipFields?: Field[];
  facetFields?: Field[];
  chartViewport?: ChartViewport | null;
  plotId?: string;
  tiles?: MapTileConfig | null;
  outlineOpacity?: number;
}

interface RegionItem {
  row: any;
  region: MapRegion;
  /** Shape per basemap detail level, set when first drawn at it. */
  geometry: Partial<Record<BasemapDetail, Geometry>>;
}

/** Lon/lat bounds of a geometry (cached): which shapes a frame can show. */
const boundsCache = new WeakMap<Geometry, MapViewBounds>();
function geometryBounds(geometry: Geometry): MapViewBounds {
  let bounds = boundsCache.get(geometry);
  if (!bounds) {
    const box: MapViewBounds = [Infinity, Infinity, -Infinity, -Infinity];
    const visit = (coordinates: any): void => {
      if (typeof coordinates[0] === 'number') {
        box[0] = Math.min(box[0], coordinates[0]);
        box[1] = Math.min(box[1], coordinates[1]);
        box[2] = Math.max(box[2], coordinates[0]);
        box[3] = Math.max(box[3], coordinates[1]);
      } else {
        for (const child of coordinates) visit(child);
      }
    };
    const walk = (g: Geometry): void => {
      if (g.type === 'GeometryCollection') g.geometries.forEach(walk);
      else visit(g.coordinates);
    };
    walk(geometry);
    bounds = box;
    boundsCache.set(geometry, bounds);
  }
  return bounds;
}

const intersects = (a: MapViewBounds, b: MapViewBounds) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Home view: the padded union of the regions' main parts; the world without any. */
function regionsHome(regions: MapRegion[]): MapSpaceBounds {
  const corners = regions.flatMap(({ bounds: [w, s, e, n] }) => [{ lon: w, lat: s }, { lon: e, lat: n }]);
  const bounds = computeGeoBounds(corners, 'lon', 'lat');
  return bounds ? geoBoundsToMapSpace(bounds) : MAP_WORLD_SPACE_BOUNDS;
}

function matchedAs(level: MapRegion['level'], shapeSetName?: string): string {
  if (level === 'custom') return `regions of "${shapeSetName ?? 'own shapes'}"`;
  return level === 'admin1' ? 'states or provinces' : 'countries';
}

function listed(values: string[]): string {
  const shown = values.slice(0, NOTE_LIST_MAX).join(', ');
  return values.length > NOTE_LIST_MAX ? `${shown}, … (${values.length - NOTE_LIST_MAX} more)` : shown;
}

export function buildChoroplethOptions(input: ChoroplethOptionsInput): Plot.PlotOptions {
  const {
    rows,
    allRows,
    regionField,
    regionSetting = 'auto',
    shapeSetId = null,
    color,
    colorScaleInfo,
    tooltipFields = [],
    facetFields = [],
    chartViewport = null,
    plotId = MAP_SINGLE_PLOT_ID,
    tiles = null,
    outlineOpacity = 0.35,
  } = input;

  const regionColumn = getResultColumnName(regionField);
  const regionLabel = getFieldDisplayName(regionField);
  const colorField = color?.field || undefined;
  const shapeSet = regionSetting === 'custom' ? getShapeSet(shapeSetId) : null;
  const colorInfo = colorField && color ? (colorScaleInfo || deriveColorScaleInfo(rows, color)) : null;

  // The tooltip resolves a hovered shape by its index in this array, so it is
  // created once and filled once the regions are known.
  const items: RegionItem[] = [];
  let resolved: { home: MapSpaceBounds; note?: Plot.Markish } | null = null;

  /** Matches the cell's rows to regions once the tables have loaded; else the load to wait for. */
  const resolveItems = (): Promise<unknown> | null => {
    if (resolved) return null;
    const match = resolveRegionMatch(allRows, regionColumn, regionSetting, shapeSetId);
    if (!match.ready) return match.wait;

    const notMatched: string[] = [];
    const sameRegion: string[] = [];
    const shownValueByRegion = new Map<string, string>();
    for (const row of rows) {
      const value = regionValueKey(row?.[regionColumn]);
      const region = value.trim() === '' ? undefined : match.value.regions.get(value);
      if (!region) {
        notMatched.push(value.trim() === '' ? '(blank)' : value);
        continue;
      }
      const shown = shownValueByRegion.get(region.id);
      if (shown !== undefined) {
        sameRegion.push(`${value} (as ${shown})`);
        continue;
      }
      shownValueByRegion.set(region.id, value);
      items.push({ row, region, geometry: {} });
    }

    const parts = [
      notMatched.length > 0 ? `${notMatched.length} not matched` : null,
      sameRegion.length > 0 ? `${sameRegion.length} more in a shown region` : null,
    ].filter((part): part is string => part !== null);
    const title = [
      notMatched.length > 0 ? `Not matched as ${matchedAs(match.value.level, shapeSet?.name)}: ${listed(notMatched)}` : null,
      sameRegion.length > 0 ? `Not shown, region already shown: ${listed(sameRegion)}` : null,
    ].filter((line): line is string => line !== null).join('\n');
    resolved = {
      home: regionsHome(items.map((item) => item.region)),
      note: parts.length > 0 ? mapNoteMark(`${regionLabel}: ${parts.join(' · ')}`, title) : undefined,
    };
    return null;
  };

  const isMissingShapeSet = () => regionSetting === 'custom' && !shapeSet;

  let fill: any;
  if (colorField && colorInfo) {
    const colorColumn = getResultColumnName(colorField);
    fill = colorInfo.kind === 'continuous' && colorInfo.accessor
      ? (d: RegionItem) => colorInfo.accessor?.(d.row) ?? null
      : (d: RegionItem) => d.row?.[colorColumn];
  } else {
    // A channel, not a constant: shapes then carry their own fill attribute,
    // which the tooltip needs to find them.
    const manual = color?.manual || DEFAULT_CHART_COLOR;
    fill = () => manual;
  }

  const plotOptions: Plot.PlotOptions = { marks: [] };
  if (colorField && colorInfo) plotOptions.color = mapColorScaleOptions(colorField, colorInfo);

  addMapFrame(plotOptions, {
    // The frame is fitted to the home view before the data marks are drawn, so
    // the regions must be known by now when their tables are already loaded
    // (else the first draw after a change shows the world, with no redraw to follow).
    home: () => {
      if (!isMissingShapeSet()) resolveItems();
      return resolved?.home ?? MAP_WORLD_SPACE_BOUNDS;
    },
    xKey: cellViewportKey(regionColumn, `${plotId}:x`),
    yKey: cellViewportKey(regionColumn, `${plotId}:y`),
    chartViewport,
    tiles,
    outlineOpacity,
    dataMarks: (frame) => {
      if (isMissingShapeSet()) return { marks: [mapNoteMark(CHOROPLETH_SHAPES_MISSING_NOTE)] };
      const loading = resolveItems();
      if (loading) return { marks: [mapNoteMark(CHOROPLETH_LOADING_NOTE)], pending: loading };
      const notes: Plot.Markish[] = resolved?.note ? [resolved.note] : [];

      const detail = pickBasemapDetail(frame);
      const shapes = resolveRegionShapes(items.map((item) => item.region), detail);
      if (!shapes.ready) return { marks: [mapNoteMark(CHOROPLETH_LOADING_NOTE)], pending: shapes.wait };
      for (const item of items) {
        const geometry = shapes.value.get(item.region.id);
        if (geometry) item.geometry[detail] = geometry;
      }

      const fills = [
        Plot.geo(items, {
          geometry: (d: RegionItem) => d.geometry[detail],
          // Only shapes that reach the frame: projecting the rest costs a redraw.
          filter: (d: RegionItem) => {
            const geometry = d.geometry[detail];
            return !!geometry && intersects(geometryBounds(geometry), frame);
          },
          fill,
          fillOpacity: tiles ? FILL_OPACITY_OVER_TILES : 1,
          stroke: T.chartPlotBg,
          strokeWidth: 0.5,
        }),
      ];
      if (shapeSet) {
        // The set's own borders, so regions without data show; the basemap has country borders only.
        const { features } = getShapeSetIndex(shapeSet);
        fills.push(Plot.geo(features, {
          filter: (shape: any) => intersects(geometryBounds(shape.geometry), frame),
          stroke: T.textMuted,
          strokeOpacity: 0.6,
          strokeWidth: 0.4,
          fill: 'none',
          pointerEvents: 'none',
        }) as any);
        if (shapeSet.source) notes.push(mapCreditMark(shapeSet.source));
      }
      return { fills, marks: notes };
    },
  });

  const rowFields = createTooltipFieldsGetter(
    [{ label: regionLabel, column: regionColumn, sourceField: regionField }],
    colorField,
    undefined,
    tooltipFields,
    undefined,
    facetFields,
  );
  (plotOptions as any).__customTooltip = {
    enabled: true,
    data: items,
    getFields: (item: RegionItem) => {
      const fields = rowFields(item.row);
      // "DEU" → also say which region it was drawn as.
      if (item.region.label !== regionValueKey(item.row?.[regionColumn])) {
        const at = fields.findIndex((field) => field.label === regionLabel);
        fields.splice(at + 1, 0, { label: 'Region', value: item.region.label });
      }
      return fields;
    },
  };

  return plotOptions;
}
