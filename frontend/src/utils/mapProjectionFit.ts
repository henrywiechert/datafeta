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
