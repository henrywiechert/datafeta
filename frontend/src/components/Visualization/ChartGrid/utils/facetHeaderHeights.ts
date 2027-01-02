// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Heights of the facet header rows above a chart, from the text they have to show.
 * The grid needs them before it draws, so the line breaks of `FacetValueLevel` are
 * computed here instead of measured in the page.
 */
import type { FacetTopValuesLabelStyle } from '../../../../contexts/VisualizationContext/types';
import type { GridHeaderLevel } from '../../../../observable-plot-generator/gridModel';
import { facetValueFormatOf, resolveDepthValue } from './facetLabelUtils';
import { buildHierarchicalHeaderSegments } from './hierarchicalHeaderUtils';
import { estimateTextPxForFont, FACET_HEADER_LINE_HEIGHT_EM } from './layoutUtils';

/** Padding (2 px above and below) and the line under the row. */
const ROW_EXTRA_PX = 5;
/** Padding beside the text (4 px each), the line behind the header, and 1 px of slack. */
const CELL_EXTRA_PX = 10;
/** Longer text is cut; the tooltip of the header shows all of it. */
const MAX_LINES = 8;
const MAX_TURNED_TEXT_PX = 200;

/** Widths of the plot columns in the room the grid leaves them (see `generateColumnTemplate`). */
export function resolveColumnWidthsPx(
  columns: number,
  columnSizes: Array<number | 'fr'> | undefined,
  userCellWidth: number | null,
  minColumnPx: number,
  availablePx: number,
): number[] {
  if (userCellWidth !== null) return Array(columns).fill(userCellWidth);
  const sizes = Array.from({ length: columns }, (_, i) => columnSizes?.[i] ?? 'fr');
  const fixedPx = sizes.reduce<number>((sum, size) => sum + (typeof size === 'number' ? size : 0), 0);
  const flexible = sizes.filter((size) => typeof size !== 'number').length;
  const sharePx = Math.max(minColumnPx, (availablePx - fixedPx) / Math.max(1, flexible));
  return sizes.map((size) => (typeof size === 'number' ? size : sharePx));
}

/** Number of lines of a text that breaks after spaces, "_", "." and hyphens, and inside a word only if it is too long for a line. */
export function countWrappedLines(text: string, widthPx: number, fontSize: number): number {
  const fits = (line: string) => estimateTextPxForFont(line.trimEnd(), fontSize) <= widthPx;
  if (fits(text)) return 1;
  let lines = 1;
  let line = '';
  for (const word of text.split(/(?<=[\s_.])|(?<=-)(?=\p{L})/u)) {
    if (fits(line + word)) {
      line += word;
      continue;
    }
    if (line) lines += 1;
    line = '';
    for (const char of word) {
      if (line && !fits(line + char)) {
        lines += 1;
        line = '';
      }
      line += char;
    }
  }
  return lines;
}

/** Height of each header level that shows its values in full, within limits. */
export function computeFacetTopValueHeights(
  levels: GridHeaderLevel[],
  orderedTuples: any[][],
  baseSpan: number,
  columnWidthsPx: number[],
  style: FacetTopValuesLabelStyle,
  minHeightPx: number,
): number[] {
  const { fontSize } = style;
  const linesPx = (lines: number) => Math.ceil(lines * fontSize * FACET_HEADER_LINE_HEIGHT_EM) + ROW_EXTRA_PX;

  return levels.map((level, depth) => {
    const orientation = resolveDepthValue(style.orientationByDepth, style.orientation, depth, 'horizontal');
    const wraps = resolveDepthValue(style.wrapModeByDepth, style.wrapMode, depth, 'wrap') === 'wrap';
    const format = facetValueFormatOf(level.values, level.field);
    if (orientation !== 'horizontal') {
      // At 45 degrees, text is about 0.7 times as high as it is long.
      const slope = orientation === 'angled' ? 0.75 : 1;
      const longestPx = Math.max(0, ...level.values.map((value) => estimateTextPxForFont(format(value), fontSize)));
      const turnedPx = Math.min(MAX_TURNED_TEXT_PX, Math.ceil(longestPx * slope) + 8);
      return Math.max(minHeightPx, linesPx(1), turnedPx);
    }
    if (!wraps) return Math.max(minHeightPx, linesPx(1));
    const lines = buildHierarchicalHeaderSegments(orderedTuples, depth, baseSpan).map(({ value, startIndex, span }) => {
      const widthPx = columnWidthsPx.slice(startIndex - 1, startIndex - 1 + span).reduce((sum, width) => sum + width, 0);
      return countWrappedLines(format(value), widthPx - CELL_EXTRA_PX, fontSize);
    });
    return Math.max(minHeightPx, linesPx(Math.min(MAX_LINES, Math.max(1, ...lines))));
  });
}
