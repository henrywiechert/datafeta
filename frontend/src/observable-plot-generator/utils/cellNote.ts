// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { T } from '../../theme/tokens';

/** Height of a line of corner notes. */
const CELL_NOTE_LINE_PX = 14;

type CellCorner = 'bottom-left' | 'top-left' | 'bottom-right';

/**
 * Small note in a corner of the cell, by default the bottom-left one (a map's
 * bin width or empty view, a layer still loading, values not shown). With
 * `title`, hovering the note shows that text. `line` stacks notes from
 * different sources: 0 is the line at the edge.
 */
export function cellNoteMark(note: string, title?: string, line = 0, corner: CellCorner = 'bottom-left'): Plot.Markish {
  const atTop = corner === 'top-left';
  const atRight = corner === 'bottom-right';
  const dy = 6 + line * CELL_NOTE_LINE_PX;
  return Plot.text([note], {
    frameAnchor: corner,
    dx: atRight ? -6 : 6,
    dy: atTop ? dy : -dy,
    fontSize: 10,
    fill: T.textMuted,
    stroke: T.chartPlotBg,
    strokeWidth: 3,
    textAnchor: atRight ? 'end' : 'start',
    ...(title ? { title: () => title } : { pointerEvents: 'none' }),
  });
}
