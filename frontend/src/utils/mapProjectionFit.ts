// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Frame geometry of a Mercator map cell.
 *
 * A map fills its cell. Mercator is linear in longitude and in
 * `latitudeToMapY` (map space), so what a cell shows is a map-space rectangle
 * with the cell's aspect ratio: the view, widened along one axis to it.
 */
import { MAP_WORLD_SPACE_BOUNDS, MapSpaceBounds } from './mapUtils';

function placeInside(center: number, span: number, min: number, max: number): [number, number] {
  if (span >= max - min) {
    const middle = (min + max) / 2;
    return [middle - span / 2, middle + span / 2];
  }
  const start = Math.min(Math.max(center - span / 2, min), max - span);
  return [start, start + span];
}

/**
 * The map-space region a frame of height÷width = `aspect` shows for `view`:
 * the view widened around its centre to the frame's aspect ratio, then moved
 * inside the world. An axis wider than the world is centred on it, blank
 * beyond its edges.
 */
export function fitViewToFrame(view: MapSpaceBounds, aspect: number): MapSpaceBounds {
  const [x0, y0, x1, y1] = view;
  let dx = x1 - x0;
  let dy = y1 - y0;
  if (!(dx > 0) || !(dy > 0) || !(aspect > 0) || !Number.isFinite(aspect)) return view;
  if (dy / dx < aspect) dy = dx * aspect;
  else dx = dy / aspect;
  const [worldX0, worldY0, worldX1, worldY1] = MAP_WORLD_SPACE_BOUNDS;
  const [nx0, nx1] = placeInside((x0 + x1) / 2, dx, worldX0, worldX1);
  const [ny0, ny1] = placeInside((y0 + y1) / 2, dy, worldY0, worldY1);
  return [nx0, ny0, nx1, ny1];
}
