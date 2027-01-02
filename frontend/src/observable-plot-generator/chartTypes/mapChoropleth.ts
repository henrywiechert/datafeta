// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Choropleth map cell: a field of country or admin-1 names or codes on the
 * Regions shelf, its regions filled by the colour field. The fills are a layer
 * (`createRegionFillLayer`) that a points map also draws under its points,
 * filled by the Fill by field there. The layer fills with literal colours, not
 * the plot's colour scale, which is then free for the points' Color.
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
import { deriveColorScaleInfo, ColorScaleInfo, resolveColorForRow } from '../utils/colorSchemeUtils';
import type { TooltipField } from '../../types/tooltip';
import { createTooltipFieldsGetter } from '../utils/tooltipUtils';
import { OVERLAY_NO_HIGHLIGHT_CLASS } from '../overlays/types';
import { addMapFrame, mapCreditMark } from './mapFrame';
import { cellNoteMark } from '../utils/cellNote';

export const CHOROPLETH_LOADING_NOTE = 'Loading regions…';
/** Own shapes that are not in memory (a reloaded page: unsaved shapes are lost). */
export const CHOROPLETH_SHAPES_MISSING_NOTE = 'The shapes for this map are not loaded';
/** Fill opacity over raster tiles, so their place names stay readable. */
export const FILL_OPACITY_OVER_TILES = 0.7;
/** Regions in one colour (no colour field) over raster tiles: lighter, so the tiles show through. */
export const PLAIN_FILL_OPACITY_OVER_TILES = 0.1;
/** At most this many values are listed in the note's hover text. */
const NOTE_LIST_MAX = 20;
/** A region whose colour value is missing (or not in the scale): outline only. */
const NO_VALUE_FILL = 'none';

export interface RegionFillInput {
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
  tiles?: MapTileConfig | null;
  /** Line of the cell's corner notes for this layer's notes (above another note). */
  noteLine?: number;
  /** The regions lie under points: the color legend then highlights the points, not the regions. */
  underPoints?: boolean;
}

export interface ChoroplethOptionsInput extends RegionFillInput {
  chartViewport?: ChartViewport | null;
  plotId?: string;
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

/**
 * Filled regions of a map cell, for a choropleth or under a points map. The
 * regions resolve lazily (tables and shapes load on demand), so everything is
 * read at draw time.
 */
export interface RegionFillLayer {
  /** Home view of the matched regions; null while they are not known or none matched. */
  home: () => MapSpaceBounds | null;
  /** Fills (under the basemap's borders) and notes for a frame; `pending` while loading. */
  draw: (frame: MapViewBounds) => { fills: Plot.Markish[]; notes: Plot.Markish[]; pending?: Promise<unknown> | null };
  /** Whether a tooltip datum is one of this layer's regions. */
  isRegion: (datum: unknown) => boolean;
  /** Tooltip lines of a region. */
  tooltipFields: (datum: any) => TooltipField[];
}

/**
 * `items` is the array the regions are appended to once resolved: the cell's
 * tooltip data, which Plot indexes per mark. A map with points passes the
 * array that holds its points, and gives the dots a filter.
 */
export function createRegionFillLayer(input: RegionFillInput, items: any[] = []): RegionFillLayer {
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
    tiles = null,
    noteLine = 0,
    underPoints = false,
  } = input;
  const note = (text: string, title?: string) => cellNoteMark(text, title, noteLine);

  const regionColumn = getResultColumnName(regionField);
  const regionLabel = getFieldDisplayName(regionField);
  const colorField = color?.field || undefined;
  const shapeSet = regionSetting === 'custom' ? getShapeSet(shapeSetId) : null;
  const colorInfo = colorField && color ? (colorScaleInfo || deriveColorScaleInfo(rows, color)) : null;

  const regionItems = new Set<RegionItem>();
  let resolved: { home: MapSpaceBounds | null; note?: Plot.Markish } | null = null;

  /** Matches the cell's rows to regions once the tables have loaded; else the load to wait for. */
  const resolveItems = (): Promise<unknown> | null => {
    if (resolved) return null;
    const match = resolveRegionMatch(allRows, regionColumn, regionSetting, shapeSetId);
    if (!match.ready) return match.wait;

    const notMatched: string[] = [];
    const sameRegion: string[] = [];
    const shownValueByRegion = new Map<string, string>();
    const matched: RegionItem[] = [];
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
      matched.push({ row, region, geometry: {} });
    }
    for (const item of matched) {
      items.push(item);
      regionItems.add(item);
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
      home: matched.length > 0 ? regionsHome(matched.map((item) => item.region)) : null,
      note: parts.length > 0 ? note(`${regionLabel}: ${parts.join(' · ')}`, title) : undefined,
    };
    return null;
  };

  const isMissingShapeSet = () => regionSetting === 'custom' && !shapeSet;

  // A channel, not a constant: shapes then carry their own fill attribute,
  // which the tooltip needs to find them.
  const manual = color?.manual || DEFAULT_CHART_COLOR;
  const fill = colorField && colorInfo
    ? (d: RegionItem) => resolveColorForRow(d.row, colorInfo, colorField, NO_VALUE_FILL)
    : () => manual;

  const draw: RegionFillLayer['draw'] = (frame) => {
    if (isMissingShapeSet()) return { fills: [], notes: [note(CHOROPLETH_SHAPES_MISSING_NOTE)] };
    const loading = resolveItems();
    if (loading) return { fills: [], notes: [note(CHOROPLETH_LOADING_NOTE)], pending: loading };
    const notes: Plot.Markish[] = resolved?.note ? [resolved.note] : [];

    const detail = pickBasemapDetail(frame);
    const matched = Array.from(regionItems);
    const shapes = resolveRegionShapes(matched.map((item) => item.region), detail);
    if (!shapes.ready) return { fills: [], notes: [note(CHOROPLETH_LOADING_NOTE)], pending: shapes.wait };
    for (const item of matched) {
      const geometry = shapes.value.get(item.region.id);
      if (geometry) item.geometry[detail] = geometry;
    }

    const fills = [
      Plot.geo(items, {
        geometry: (d: any) => (regionItems.has(d) ? d.geometry[detail] : undefined),
        // Only this layer's shapes that reach the frame: projecting the rest costs a redraw.
        filter: (d: any) => {
          if (!regionItems.has(d)) return false;
          const geometry = d.geometry[detail];
          return !!geometry && intersects(geometryBounds(geometry), frame);
        },
        fill,
        fillOpacity: !tiles ? 1 : colorField && colorInfo ? FILL_OPACITY_OVER_TILES : PLAIN_FILL_OPACITY_OVER_TILES,
        stroke: T.chartPlotBg,
        strokeWidth: 0.5,
        ...(underPoints && { className: OVERLAY_NO_HIGHLIGHT_CLASS }),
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
    return { fills, notes };
  };

  const rowFields = createTooltipFieldsGetter(
    [{ label: regionLabel, column: regionColumn, sourceField: regionField }],
    colorField,
    undefined,
    tooltipFields,
    undefined,
    facetFields,
  );

  return {
    // The frame is fitted to the home view before the data marks are drawn, so
    // the regions must be known by now when their tables are already loaded
    // (else the first draw after a change shows the world, with no redraw to follow).
    home: () => {
      if (!isMissingShapeSet()) resolveItems();
      return resolved?.home ?? null;
    },
    draw,
    isRegion: (datum) => regionItems.has(datum as RegionItem),
    tooltipFields: (item: RegionItem) => {
      const fields = rowFields(item.row);
      // "DEU" → also say which region it was drawn as.
      if (item.region.label !== regionValueKey(item.row?.[regionColumn])) {
        const at = fields.findIndex((field) => field.label === regionLabel);
        fields.splice(at + 1, 0, { label: 'Region', value: item.region.label });
      }
      return fields;
    },
  };
}

export function buildChoroplethOptions(input: ChoroplethOptionsInput): Plot.PlotOptions {
  const { chartViewport = null, plotId = MAP_SINGLE_PLOT_ID, tiles = null, outlineOpacity = 0.35 } = input;
  const regionColumn = getResultColumnName(input.regionField);

  // The tooltip resolves a hovered shape by its index in this array, so it is
  // created once and filled once the regions are known.
  const items: any[] = [];
  const layer = createRegionFillLayer(input, items);

  const plotOptions: Plot.PlotOptions = { marks: [] };

  addMapFrame(plotOptions, {
    home: () => layer.home() ?? MAP_WORLD_SPACE_BOUNDS,
    xKey: cellViewportKey(regionColumn, `${plotId}:x`),
    yKey: cellViewportKey(regionColumn, `${plotId}:y`),
    chartViewport,
    tiles,
    outlineOpacity,
    dataMarks: (frame) => {
      const { fills, notes, pending } = layer.draw(frame);
      return { fills, marks: notes, pending };
    },
  });

  (plotOptions as any).__customTooltip = {
    enabled: true,
    data: items,
    getFields: layer.tooltipFields,
  };
  (plotOptions as any).__seriesHighlightRow = (item: RegionItem) => item.row;

  return plotOptions;
}
