// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Widths of the lines between facets.
 *
 * A line between two facets belongs to the outermost header level whose value
 * changes there: with Region > Country, the line between two countries of one
 * region is a Country line, the line between two regions a Region line. Each
 * level has its own width (`borderWidthByDepth` of the facet value styles).
 *
 * Lines that separate no facets keep the default width: those between several
 * measures of one facet, and the one that closes the grid.
 */
import { createContext, useContext } from 'react';
import type { GridHeaderAxis } from '../../../../observable-plot-generator/gridModel';
import { GRID_DIVIDER_COLOR } from '../../../../config/chartLayoutConfig';

export const DEFAULT_DIVIDER_PX = 1;
/** The widths on offer; 0 hides the line. */
export const FACET_BORDER_WIDTHS_PX = [0, 1, 2, 3, 4];
const MAX_DIVIDER_PX = FACET_BORDER_WIDTHS_PX[FACET_BORDER_WIDTHS_PX.length - 1];

function sameHeaderValue(a: unknown, b: unknown): boolean {
  return a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;
}

/** The outermost level at which two header tuples differ, or -1 if they are the same. */
function outermostChangedLevel(a: readonly unknown[], b: readonly unknown[]): number {
  for (let level = 0; level < Math.max(a.length, b.length); level++) {
    if (!sameHeaderValue(a[level], b[level])) return level;
  }
  return -1;
}

/** The width set for a level; a missing or unusable entry gives the default. */
export function borderWidthOfLevel(widthByDepth: readonly unknown[] | undefined, level: number): number {
  const width = widthByDepth?.[level];
  if (typeof width !== 'number' || !Number.isFinite(width)) return DEFAULT_DIVIDER_PX;
  return Math.max(0, Math.min(MAX_DIVIDER_PX, Math.round(width)));
}

/**
 * Width of the line behind each cell track of a header axis (columns for the
 * headers on top, rows for those on the left).
 */
export function trackDividerWidths(
  axis: GridHeaderAxis | undefined,
  trackCount: number,
  widthByDepth: readonly unknown[] | undefined,
): number[] {
  const widths = new Array<number>(Math.max(0, trackCount)).fill(DEFAULT_DIVIDER_PX);
  const tuples = axis?.orderedValueTuples;
  if (!axis || !tuples || !widthByDepth || widthByDepth.length === 0) return widths;

  const baseSpan = Math.max(1, axis.baseSpan);
  // The last tuple ends the grid: no facet follows it.
  for (let index = 0; index < tuples.length - 1; index++) {
    const track = (index + 1) * baseSpan - 1;
    if (track >= widths.length) break;
    const level = outermostChangedLevel(tuples[index], tuples[index + 1]);
    if (level >= 0) widths[track] = borderWidthOfLevel(widthByDepth, level);
  }
  return widths;
}

/** Thicker lines for outer levels: the innermost gets 1 px, each level above one more. */
export function gradedBorderWidths(levelCount: number): number[] {
  return Array.from({ length: levelCount }, (_, level) => Math.min(MAX_DIVIDER_PX, levelCount - level));
}

/** Line widths behind each column track and behind each row track of a grid. */
export interface FacetDividers {
  afterColumn: readonly number[];
  afterRow: readonly number[];
}

const DEFAULT_DIVIDERS: FacetDividers = { afterColumn: [], afterRow: [] };

/** Without a provider (a part of the grid rendered on its own) every line has the default width. */
export const FacetDividersContext = createContext<FacetDividers>(DEFAULT_DIVIDERS);

export function useFacetDividers(): FacetDividers {
  return useContext(FacetDividersContext);
}

/** The width of the line behind a track; tracks the grid does not know have the default. */
export function dividerPx(widths: readonly number[], track: number): number {
  return widths[track] ?? DEFAULT_DIVIDER_PX;
}

/** CSS border for the line behind a track; `undefined` when it is hidden. */
export function dividerBorder(widths: readonly number[], track: number): string | undefined {
  const width = dividerPx(widths, track);
  return width > 0 ? `${width}px solid ${GRID_DIVIDER_COLOR}` : undefined;
}
