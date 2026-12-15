// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Country linework for the map chart.
 *
 * Borders and coasts are drawn as lines (topojson `mesh`: every shared border
 * once, no polygon rings that a frame clip would close along the plot edge).
 * Lines are cut into short chunks with bounding boxes, so a zoomed view only
 * projects the chunks it can show, and wide views use the coarse 110m
 * topology: projecting the whole 50m set costs ~40 ms per redraw.
 *
 * The topologies are loaded on demand (separate chunks, ~840 KB with the
 * cities): until a detail level has arrived, a map draws the other one, or no
 * lines, and `basemapPending` gives the load to redraw after.
 */
import { feature, mesh } from 'topojson-client';
import type { Feature, MultiLineString } from 'geojson';
import type { GeometryObject, Topology } from 'topojson-specification';
import { MapViewBounds } from '../types';

export type BasemapDetail = '110m' | '50m';

/** Views wider than this (degrees) use the coarse topology. */
export const BASEMAP_FINE_MAX_SPAN_DEG = 90;

const CHUNK_POINTS = 48;
const ANTIMERIDIAN_EPS = 1e-6;

type Position = [number, number];

interface LineChunk {
  bounds: MapViewBounds;
  coordinates: Position[];
}

const TOPOLOGY_IMPORTS: Record<BasemapDetail, () => Promise<{ default: unknown }>> = {
  '110m': () => import('world-atlas/countries-110m.json'),
  '50m': () => import('world-atlas/countries-50m.json'),
};

const topologies: Partial<Record<BasemapDetail, Topology>> = {};
const loads: Partial<Record<BasemapDetail, Promise<void>>> = {};
const chunksByDetail: Partial<Record<BasemapDetail, LineChunk[]>> = {};
const shapesByDetail: Partial<Record<BasemapDetail, Map<string, Feature>>> = {};

/** Loads a detail level once; a failed load is retried on the next call. */
export function loadBasemap(detail: BasemapDetail): Promise<void> {
  if (topologies[detail]) return Promise.resolve();
  let load = loads[detail];
  if (!load) {
    load = TOPOLOGY_IMPORTS[detail]()
      .then((module) => {
        topologies[detail] = module.default as Topology;
      })
      .finally(() => {
        delete loads[detail];
      });
    loads[detail] = load;
  }
  return load;
}

const onAntimeridian = ([lon]: Position) => Math.abs(Math.abs(lon) - 180) < ANTIMERIDIAN_EPS;

/** Pieces of a line between its antimeridian segments, where the topology cuts shapes at ±180°: not borders. */
function splitAtAntimeridian(line: Position[]): Position[][] {
  const pieces: Position[][] = [];
  let piece: Position[] = [line[0]];
  for (let i = 1; i < line.length; i += 1) {
    if (onAntimeridian(line[i - 1]) && onAntimeridian(line[i])) {
      if (piece.length > 1) pieces.push(piece);
      piece = [line[i]];
    } else {
      piece.push(line[i]);
    }
  }
  if (piece.length > 1) pieces.push(piece);
  return pieces;
}

function chunkLine(line: Position[], out: LineChunk[]): void {
  const step = CHUNK_POINTS - 1;
  for (let start = 0; start < line.length - 1; start += step) {
    const coordinates = line.slice(start, start + CHUNK_POINTS);
    let lonMin = Infinity;
    let latMin = Infinity;
    let lonMax = -Infinity;
    let latMax = -Infinity;
    for (const [lon, lat] of coordinates) {
      lonMin = Math.min(lonMin, lon);
      lonMax = Math.max(lonMax, lon);
      latMin = Math.min(latMin, lat);
      latMax = Math.max(latMax, lat);
    }
    out.push({ bounds: [lonMin, latMin, lonMax, latMax], coordinates });
  }
}

function getChunks(detail: BasemapDetail): LineChunk[] | null {
  let chunks = chunksByDetail[detail];
  if (!chunks) {
    const topology = topologies[detail];
    if (!topology) return null;
    const lines = mesh(topology, topology.objects.countries as GeometryObject) as MultiLineString;
    chunks = [];
    for (const line of lines.coordinates) {
      for (const piece of splitAtAntimeridian(line as Position[])) chunkLine(piece, chunks);
    }
    chunksByDetail[detail] = chunks;
  }
  return chunks;
}

export function pickBasemapDetail(view: MapViewBounds): BasemapDetail {
  const span = Math.max(view[2] - view[0], view[3] - view[1]);
  return span > BASEMAP_FINE_MAX_SPAN_DEG ? '110m' : '50m';
}

/** The load a map showing `view` waits for, or null when its detail level is loaded. */
export function basemapPending(view: MapViewBounds): Promise<void> | null {
  const detail = pickBasemapDetail(view);
  return topologies[detail] ? null : loadBasemap(detail);
}

/**
 * Country borders and coastlines for a map showing `view`. The view picks the
 * detail level (the other one while it loads, none before either has);
 * lines that cannot reach the lon/lat region `visible` are culled. Pass
 * `visible = null` to keep every line.
 */
export function getBasemapLines(view: MapViewBounds, visible: MapViewBounds | null): MultiLineString {
  const detail = pickBasemapDetail(view);
  const chunks = getChunks(detail) ?? getChunks(detail === '50m' ? '110m' : '50m') ?? [];
  const coordinates = visible
    ? chunks
        .filter(({ bounds: b }) => b[0] <= visible[2] && b[2] >= visible[0] && b[1] <= visible[3] && b[3] >= visible[1])
        .map((chunk) => chunk.coordinates)
    : chunks.map((chunk) => chunk.coordinates);
  return { type: 'MultiLineString', coordinates };
}

/**
 * Country polygons of a detail level by atlas name (the choropleth fills
 * them; see mapRegionData), or null until it has loaded (`loadBasemap`).
 */
export function getCountryShapes(detail: BasemapDetail): Map<string, Feature> | null {
  let shapes = shapesByDetail[detail];
  if (!shapes) {
    const topology = topologies[detail];
    if (!topology) return null;
    const collection = feature(topology, topology.objects.countries as GeometryObject) as unknown as { features: Feature[] };
    shapes = new Map(collection.features.map((shape) => [String(shape.properties?.name), shape]));
    shapesByDetail[detail] = shapes;
  }
  return shapes;
}
