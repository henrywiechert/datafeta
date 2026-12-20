// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Pure pan/zoom arithmetic on a 1D viewport range. Shared by the wheel, drag
 * and keyboard handlers so they clamp and limit identically.
 *
 * A result of `null` means "back to the natural view" (the range would cover
 * the bounds entirely), so callers clear the viewport entry instead of storing
 * a range equal to the bounds.
 */
import type { ViewportRange } from '../../../../observable-plot-generator/viewport/chartViewport';

/** Smallest span a viewport may zoom to: 1 ms on time axes, a millionth of the bounds otherwise. */
export function minSpanFor(bounds: ViewportRange, temporal: boolean): number {
  const boundsSpan = bounds.max - bounds.min;
  return temporal ? Math.max(1, boundsSpan * 1e-9) : boundsSpan * 1e-6;
}

/** Shift a range back inside the bounds without changing its span. */
export function clampToBounds(range: ViewportRange, bounds: ViewportRange): ViewportRange | null {
  const span = range.max - range.min;
  if (span >= bounds.max - bounds.min) return null;
  if (range.min < bounds.min) return { min: bounds.min, max: bounds.min + span };
  if (range.max > bounds.max) return { min: bounds.max - span, max: bounds.max };
  return range;
}

/**
 * Zoom by `factor` (< 1 zooms in) keeping `anchor` at the same relative position.
 */
export function zoomAt(
  range: ViewportRange,
  anchor: number,
  factor: number,
  bounds: ViewportRange,
  minSpan: number,
): ViewportRange | null {
  const span = range.max - range.min;
  if (!(span > 0) || !(factor > 0)) return range;
  const nextSpan = Math.max(minSpan, span * factor);
  if (nextSpan >= bounds.max - bounds.min) return null;
  const ratio = nextSpan / span;
  return clampToBounds(
    { min: anchor - (anchor - range.min) * ratio, max: anchor + (range.max - anchor) * ratio },
    bounds,
  );
}

/** Pan by `delta` data units. */
export function panBy(range: ViewportRange, delta: number, bounds: ViewportRange): ViewportRange | null {
  return clampToBounds({ min: range.min + delta, max: range.max + delta }, bounds);
}

/**
 * Common zoom factor for axes that zoom together to keep the frame's aspect
 * ratio (a map): limited so no axis zooms out past its bounds or in past its
 * minimum span. 1 when one of them cannot zoom further that way.
 */
export function lockedZoomFactor(
  axes: Array<{ range: ViewportRange; bounds: ViewportRange; minSpan: number }>,
  factor: number,
): number {
  if (!(factor > 0)) return 1;
  let limited = factor;
  for (const { range, bounds, minSpan } of axes) {
    const span = range.max - range.min;
    if (!(span > 0)) return 1;
    limited = factor > 1
      ? Math.min(limited, (bounds.max - bounds.min) / span)
      : Math.max(limited, minSpan / span);
  }
  return factor > 1 ? Math.max(1, limited) : Math.min(1, limited);
}

/**
 * Zoom an aspect-locked axis by a factor from lockedZoomFactor. Unlike zoomAt
 * it never returns null, which would reset the axis to its natural range: a
 * range reaching the bounds is kept as such, and one wider than the bounds (a
 * home view widened to its frame) stays centred on them.
 */
export function zoomLocked(
  range: ViewportRange,
  anchor: number,
  factor: number,
  bounds: ViewportRange,
): ViewportRange {
  if (factor === 1) return range;
  const nextSpan = (range.max - range.min) * factor;
  if (nextSpan >= bounds.max - bounds.min) {
    const center = (bounds.min + bounds.max) / 2;
    return { min: center - nextSpan / 2, max: center + nextSpan / 2 };
  }
  const next = { min: anchor - (anchor - range.min) * factor, max: anchor + (range.max - anchor) * factor };
  return clampToBounds(next, bounds) ?? bounds;
}

/** Pan an aspect-locked axis by `delta`; an axis wider than its bounds does not move. */
export function panLocked(range: ViewportRange, delta: number, bounds: ViewportRange): ViewportRange {
  return clampToBounds({ min: range.min + delta, max: range.max + delta }, bounds) ?? range;
}
