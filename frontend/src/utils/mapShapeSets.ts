// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * The user's own region shapes for the map's choropleth (districts, postcodes,
 * sales territories, ...). utils/shapeImport turns a file into a ShapeSet; this
 * module reads one, and is all that drawing needs.
 */
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import { feature } from 'topojson-client';
import type { MapViewBounds, SavedShapeSet, Sheet } from '../types';
import { normalizeRegionKey, regionNameKeys, type MapRegion, type RegionMatch } from './mapRegions';
import type { GeometryCollection, Topology } from 'topojson-specification';

/** What a shape keeps of the file's properties. */
export interface ShapeProperties {
  code?: string;
  name?: string;
}

export interface ShapeSet {
  /** Hash of the content: the same file read the same way is the same set. */
  id: string;
  name: string;
  /** Credit drawn on the map; empty if none. */
  source: string;
  /** The file's properties the shapes' `code` and `name` come from. */
  codeProperty: string;
  nameProperty: string | null;
  topology: Topology<{ shapes: GeometryCollection<ShapeProperties> }>;
}

export type ShapeFeature = Feature<Polygon | MultiPolygon, ShapeProperties>;

/** Twice the signed area: positive for a counter-clockwise ring (north up). */
function signedArea(ring: Position[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    sum += (ring[i][0] - ring[0][0]) * (ring[i + 1][1] - ring[0][1]);
    sum -= (ring[i + 1][0] - ring[0][0]) * (ring[i][1] - ring[0][1]);
  }
  return sum;
}

/** The polygon for d3: clockwise outline, counter-clockwise holes; null if it has collapsed to nothing. */
function rewindPolygon(rings: Position[][]): Position[][] | null {
  const wound: Position[][] = [];
  for (let i = 0; i < rings.length; i += 1) {
    const area = signedArea(rings[i]);
    if (area === 0) {
      if (i === 0) return null;
      continue;
    }
    const clockwise = area < 0;
    wound.push(clockwise === (i === 0) ? rings[i] : [...rings[i]].reverse());
  }
  return wound.length > 0 ? wound : null;
}

/**
 * The set's shapes as GeoJSON, ready for d3, which fills the rest of the world
 * when an outline runs counter-clockwise. Files come either way round (the
 * GeoJSON standard asks for counter-clockwise), and rounding the coordinates
 * can flip a sliver, so it is put right here rather than trusted.
 */
export function shapeSetFeatures({ topology }: Pick<ShapeSet, 'topology'>): ShapeFeature[] {
  const out: ShapeFeature[] = [];
  for (const shape of feature(topology, topology.objects.shapes).features) {
    const { geometry } = shape;
    if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') continue;
    const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates)
      .map(rewindPolygon)
      .filter((polygon): polygon is Position[][] => polygon !== null);
    if (polygons.length === 0) continue;
    out.push({
      type: 'Feature',
      properties: shape.properties ?? {},
      geometry:
        polygons.length === 1
          ? { type: 'Polygon', coordinates: polygons[0] }
          : { type: 'MultiPolygon', coordinates: polygons },
    });
  }
  return out;
}

// --- Loaded sets ------------------------------------------------------------
//
// Chart generation is not React, so loaded sets sit in a module store, as the
// tile config does in utils/mapTiles.ts.

const loadedSets = new Map<string, ShapeSet>();
/** Replaced on every change, so React's useSyncExternalStore can compare it. */
let snapshot: ShapeSet[] = [];
const listeners = new Set<() => void>();

function changed(): void {
  snapshot = Array.from(loadedSets.values());
  listeners.forEach((listener) => listener());
}

export function registerShapeSet(set: ShapeSet): void {
  loadedSets.set(set.id, set);
  changed();
}

export function getShapeSet(id: string | null | undefined): ShapeSet | null {
  return (id !== null && id !== undefined && loadedSets.get(id)) || null;
}

export function removeShapeSet(id: string): void {
  if (loadedSets.delete(id)) changed();
}

export function listShapeSets(): ShapeSet[] {
  return snapshot;
}

export function subscribeShapeSets(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The loaded sets these sheets use (own shapes chosen on a map), as a
 * configuration saves them; reading them back is in utils/shapeImport
 * (`registerSavedShapeSets`). A set that is not loaded cannot be saved.
 */
export function savedShapeSetsFor(sheets: readonly Sheet[]): SavedShapeSet[] {
  const ids = new Set<string>();
  for (const sheet of sheets) {
    const map = sheet.visualizationState.chartTypeParams?.map;
    if (map?.regionLevel === 'custom' && map.shapeSetId) ids.add(map.shapeSetId);
  }
  const saved: SavedShapeSet[] = [];
  ids.forEach((id) => {
    const set = loadedSets.get(id);
    if (!set) return;
    const { name, source, codeProperty, nameProperty, topology } = set;
    saved.push({ id, name, source, codeProperty, nameProperty, topology: JSON.stringify(topology) });
  });
  return saved;
}

// --- Matching ---------------------------------------------------------------

export interface ShapeSetIndex {
  /** Normalized code or name → region, or null when the key names several regions. */
  byKey: Map<string, MapRegion | null>;
  /** The set's shapes as drawn; a region's `shapes` are indices into this. */
  features: ShapeFeature[];
}

function featureBounds(geometry: Polygon | MultiPolygon): MapViewBounds {
  const box: MapViewBounds = [Infinity, Infinity, -Infinity, -Infinity];
  const rings = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  for (const polygon of rings) {
    // Holes lie inside the outline.
    for (const [lon, lat] of polygon[0]) {
      box[0] = Math.min(box[0], lon);
      box[1] = Math.min(box[1], lat);
      box[2] = Math.max(box[2], lon);
      box[3] = Math.max(box[3], lat);
    }
  }
  return box;
}

/**
 * Regions of a set. Shapes with the same code are one region (a postcode area
 * in two parts); a shape without a code is its own region, named by its name.
 * A code is found by its normalized form (leading zeros do not matter); a name
 * that belongs to several regions is ambiguous and matches nothing, unless it
 * is some region's code.
 */
export function buildShapeSetIndex(set: Pick<ShapeSet, 'id' | 'topology'>): ShapeSetIndex {
  const features = shapeSetFeatures(set);
  const regions = new Map<string, MapRegion>();
  const codeless = new Set<string>();
  features.forEach((shape, index) => {
    const { code, name } = shape.properties;
    const id = code ?? (name !== undefined ? `name:${name}` : undefined);
    if (id === undefined) return;
    if (code === undefined) codeless.add(id);
    const bounds = featureBounds(shape.geometry);
    const region = regions.get(id);
    if (region) {
      region.shapes.push(String(index));
      region.bounds = [
        Math.min(region.bounds[0], bounds[0]),
        Math.min(region.bounds[1], bounds[1]),
        Math.max(region.bounds[2], bounds[2]),
        Math.max(region.bounds[3], bounds[3]),
      ];
      if (region.label === id && name !== undefined) region.label = name;
    } else {
      regions.set(id, { id, label: name ?? code ?? id, level: 'custom', shapes: [String(index)], chunks: [set.id], bounds });
    }
  });

  const byKey = new Map<string, MapRegion | null>();
  const regionOf = (id: string) => regions.get(id)!;
  const codeKeys = new Set<string>();
  regions.forEach((region, id) => {
    if (codeless.has(id)) return;
    for (const key of regionNameKeys(id)) {
      const existing = byKey.get(key);
      byKey.set(key, existing === undefined || existing?.id === id ? region : null);
      codeKeys.add(key);
    }
  });
  const byName = new Map<string, Set<string>>();
  regions.forEach((region, id) => {
    const names = new Set<string>();
    for (const index of region.shapes) {
      for (const key of regionNameKeys(features[Number(index)].properties.name ?? null)) names.add(key);
    }
    names.forEach((key) => {
      if (codeKeys.has(key)) return;
      if (!byName.has(key)) byName.set(key, new Set());
      byName.get(key)!.add(id);
    });
  });
  byName.forEach((ids, key) => byKey.set(key, ids.size === 1 ? regionOf(Array.from(ids)[0]) : null));
  return { byKey, features };
}

const indexCache = new WeakMap<object, ShapeSetIndex>();

/** The set's index, built on first use. */
export function getShapeSetIndex(set: ShapeSet): ShapeSetIndex {
  let index = indexCache.get(set);
  if (!index) indexCache.set(set, (index = buildShapeSetIndex(set)));
  return index;
}

export function matchShapeSet(values: string[], index: ShapeSetIndex): RegionMatch {
  const regions = new Map<string, MapRegion>();
  const unmatched: string[] = [];
  for (const value of values) {
    const region = index.byKey.get(normalizeRegionKey(value));
    if (region) regions.set(value, region);
    else unmatched.push(value);
  }
  return { level: 'custom', regions, unmatched };
}
