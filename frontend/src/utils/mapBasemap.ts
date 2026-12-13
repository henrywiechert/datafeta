// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Country linework for the map chart.
 *
 * Borders and coasts are drawn as lines (topojson `mesh`: every shared border
 * once, no polygon rings that a frame clip would close along the plot edge).
 * Lines are cut into short chunks with bounding boxes, so a zoomed view only
 * projects the chunks it can show, and wide views use the coarse 110m
 * topology: projecting the whole 50m set costs ~40 ms per redraw.
 */
import { mesh } from 'topojson-client';
import type { MultiLineString } from 'geojson';
import type { GeometryObject, Topology } from 'topojson-specification';
import countries110m from 'world-atlas/countries-110m.json';
import countries50m from 'world-atlas/countries-50m.json';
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

const chunksByDetail: Partial<Record<BasemapDetail, LineChunk[]>> = {};

function chunkLine(line: Position[], out: LineChunk[]): void {
  const step = CHUNK_POINTS - 1;
  for (let start = 0; start < line.length - 1; start += step) {
    const coordinates = line.slice(start, start + CHUNK_POINTS);
    let lonMin = Infinity;
    let latMin = Infinity;
    let lonMax = -Infinity;
    let latMax = -Infinity;
    let onAntimeridian = true;
    for (const [lon, lat] of coordinates) {
      lonMin = Math.min(lonMin, lon);
      lonMax = Math.max(lonMax, lon);
      latMin = Math.min(latMin, lat);
      latMax = Math.max(latMax, lat);
      if (Math.abs(Math.abs(lon) - 180) > ANTIMERIDIAN_EPS) onAntimeridian = false;
    }
    // The cut where the topology splits shapes at ±180° is not a border.
    if (onAntimeridian) continue;
    out.push({ bounds: [lonMin, latMin, lonMax, latMax], coordinates });
  }
}

function getChunks(detail: BasemapDetail): LineChunk[] {
  let chunks = chunksByDetail[detail];
  if (!chunks) {
    const topology = (detail === '50m' ? countries50m : countries110m) as unknown as Topology;
    const lines = mesh(topology, topology.objects.countries as GeometryObject) as MultiLineString;
    chunks = [];
    for (const line of lines.coordinates) chunkLine(line as Position[], chunks);
    chunksByDetail[detail] = chunks;
  }
  return chunks;
}

export function pickBasemapDetail(view: MapViewBounds): BasemapDetail {
  const span = Math.max(view[2] - view[0], view[3] - view[1]);
  return span > BASEMAP_FINE_MAX_SPAN_DEG ? '110m' : '50m';
}

/**
 * Country borders and coastlines for a map showing `view`. The view picks the
 * detail level; `visible`, the lon/lat region the plot frame can actually show
 * (see visibleGeoBounds), culls lines. Pass `visible = null` to keep every line.
 */
export function getBasemapLines(view: MapViewBounds, visible: MapViewBounds | null): MultiLineString {
  const chunks = getChunks(pickBasemapDetail(view));
  const coordinates = visible
    ? chunks
        .filter(({ bounds: b }) => b[0] <= visible[2] && b[2] >= visible[0] && b[1] <= visible[3] && b[3] >= visible[1])
        .map((chunk) => chunk.coordinates)
    : chunks.map((chunk) => chunk.coordinates);
  return { type: 'MultiLineString', coordinates };
}
