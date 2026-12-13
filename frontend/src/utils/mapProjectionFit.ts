// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Frame geometry of a Mercator map cell.
 *
 * Plot fits the projection `domain` (a lon/lat bbox) into the plot frame like
 * d3's fitExtent: one scale for both axes, the bbox centred, letterboxed when
 * the frame's aspect ratio differs. Mercator is linear in longitude and in
 * `latitudeToMapY`, so that fit has a closed form, which gestures, the CSS
 * preview and the basemap culling use without any projection code.
 */
import { MapViewBounds } from '../types';
import { geoBoundsToMapSpace, MapSpaceBounds, mapSpaceToGeoBounds } from './mapUtils';

const MIN_ASPECT_RATIO = 0.2;
const MAX_ASPECT_RATIO = 5;

const VISIBLE_PAD_RATIO = 0.01;

/** Height÷width of a lon/lat bbox on the map; clamped so extreme bboxes keep a usable cell. */
export function computeProjectedAspectRatioForBounds(bounds: MapViewBounds): number {
  const [xMin, yMin, xMax, yMax] = geoBoundsToMapSpace(bounds);
  const ratio = (yMax - yMin) / (xMax - xMin);
  if (!Number.isFinite(ratio) || ratio <= 0) return 1;
  return Math.max(MIN_ASPECT_RATIO, Math.min(MAX_ASPECT_RATIO, ratio));
}

interface FrameFit {
  /** Pixels per map-space degree. */
  scale: number;
  centerX: number;
  centerY: number;
}

function fitFrame([xMin, yMin, xMax, yMax]: MapSpaceBounds, width: number, height: number): FrameFit | null {
  const dx = xMax - xMin;
  const dy = yMax - yMin;
  if (!(dx > 0) || !(dy > 0) || !(width > 0) || !(height > 0)) return null;
  return {
    scale: Math.min(width / dx, height / dy),
    centerX: (xMin + xMax) / 2,
    centerY: (yMin + yMax) / 2,
  };
}

/**
 * SVG range [start, end] of a view's longitude (x) or latitude (y) span on a
 * width×height plot whose projection is fitted to that same view. y runs
 * from the view's south edge (bottom, larger SVG y) to its north edge.
 */
export function projectedViewAxisRange(
  view: MapViewBounds,
  axis: 'x' | 'y',
  width: number,
  height: number,
): [number, number] | null {
  const space = geoBoundsToMapSpace(view);
  const fit = fitFrame(space, width, height);
  if (!fit) return null;
  if (axis === 'x') {
    return [
      width / 2 + fit.scale * (space[0] - fit.centerX),
      width / 2 + fit.scale * (space[2] - fit.centerX),
    ];
  }
  return [
    height / 2 - fit.scale * (space[1] - fit.centerY),
    height / 2 - fit.scale * (space[3] - fit.centerY),
  ];
}

/**
 * Lon/lat bounding box of everything a cell can show when its projection is
 * fitted to `view` in a frame of height÷width = `aspectRatio`. It exceeds the
 * view along the axis the frame letterboxes. Clamped to the Mercator world.
 */
export function visibleGeoBounds(view: MapViewBounds, aspectRatio: number): MapViewBounds {
  const space = geoBoundsToMapSpace(view);
  const fit = fitFrame(space, 1, aspectRatio);
  if (!fit) return view;
  const halfWidth = 0.5 / fit.scale;
  const halfHeight = (0.5 * aspectRatio) / fit.scale;
  const padX = halfWidth * 2 * VISIBLE_PAD_RATIO;
  const padY = halfHeight * 2 * VISIBLE_PAD_RATIO;
  return mapSpaceToGeoBounds([
    Math.max(-180, fit.centerX - halfWidth - padX),
    fit.centerY - halfHeight - padY,
    Math.min(180, fit.centerX + halfWidth + padX),
    fit.centerY + halfHeight + padY,
  ]);
}
