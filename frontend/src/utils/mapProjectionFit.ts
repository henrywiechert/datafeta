// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { geoEqualEarth, geoPath } from 'd3-geo';
import { MapViewBounds } from '../types';
import { boundsToProjectionDomain, MAP_EQUAL_EARTH_ASPECT_RATIO } from './mapUtils';

/** Height÷width from equal-earth fit — matches Observable Plot cell layout. */
export function computeProjectedAspectRatioForBounds(bounds: MapViewBounds): number {
  const projection = geoEqualEarth();
  const domain = boundsToProjectionDomain(bounds);
  projection.fitWidth(100, domain);
  const [[x0, y0], [x1, y1]] = geoPath(projection).bounds(domain);
  const width = Math.max(x1 - x0, 1e-6);
  const height = Math.max(y1 - y0, 1e-6);
  const ratio = height / width;
  if (!Number.isFinite(ratio) || ratio <= 0) return MAP_EQUAL_EARTH_ASPECT_RATIO;
  return Math.max(0.2, Math.min(5, ratio));
}

/**
 * SVG range [start, end] of a view's longitude (x) or latitude (y) span on a
 * plot that fitted its equal-earth projection to `domain` in width×height.
 * Plot fits like d3's fitExtent, and map cells render without margins.
 * Equal-earth is linear in longitude only along a parallel, so x is measured
 * at the view's middle latitude and y at its middle longitude.
 */
export function projectedViewAxisRange(
  domain: unknown,
  view: MapViewBounds,
  axis: 'x' | 'y',
  width: number,
  height: number,
): [number, number] | null {
  if (!(width > 0) || !(height > 0)) return null;
  const projection = geoEqualEarth().fitExtent([[0, 0], [width, height]], domain);
  const [lonMin, latMin, lonMax, latMax] = view;
  const lonMid = (lonMin + lonMax) / 2;
  const latMid = (latMin + latMax) / 2;
  const i = axis === 'x' ? 0 : 1;
  const start = axis === 'x' ? projection([lonMin, latMid]) : projection([lonMid, latMin]);
  const end = axis === 'x' ? projection([lonMax, latMid]) : projection([lonMid, latMax]);
  if (!start || !end || !Number.isFinite(start[i]) || !Number.isFinite(end[i]) || start[i] === end[i]) return null;
  return [start[i], end[i]];
}

const VISIBLE_SAMPLES = 16;
const VISIBLE_PAD_RATIO = 0.02;
const VISIBLE_MIN_PAD_DEG = 0.5;

/**
 * Lon/lat bounding box of everything a map cell can show: the plot frame
 * (height÷width = `aspectRatio`) with the projection fitted to `domain`. This
 * can exceed the view, since Plot letterboxes the view in the frame and
 * meridians converge toward the poles. Null when the frame reaches past the
 * globe or the antimeridian, so callers draw everything.
 */
export function visibleGeoBounds(domain: unknown, aspectRatio: number): MapViewBounds | null {
  if (!(aspectRatio > 0)) return null;
  const width = 1000;
  const height = width * aspectRatio;
  const projection = geoEqualEarth().fitExtent([[0, 0], [width, height]], domain);
  if (typeof projection.invert !== 'function') return null;

  let lonMin = Infinity;
  let latMin = Infinity;
  let lonMax = -Infinity;
  let latMax = -Infinity;
  for (let i = 0; i <= VISIBLE_SAMPLES; i += 1) {
    for (let j = 0; j <= VISIBLE_SAMPLES; j += 1) {
      const point = projection.invert([(width * i) / VISIBLE_SAMPLES, (height * j) / VISIBLE_SAMPLES]);
      if (!point) return null;
      const [lon, lat] = point;
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) return null;
      lonMin = Math.min(lonMin, lon);
      lonMax = Math.max(lonMax, lon);
      latMin = Math.min(latMin, lat);
      latMax = Math.max(latMax, lat);
    }
  }
  const lonPad = Math.max((lonMax - lonMin) * VISIBLE_PAD_RATIO, VISIBLE_MIN_PAD_DEG);
  const latPad = Math.max((latMax - latMin) * VISIBLE_PAD_RATIO, VISIBLE_MIN_PAD_DEG);
  return [lonMin - lonPad, latMin - latPad, lonMax + lonPad, latMax + latPad];
}
