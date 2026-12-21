// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { T } from '../../theme/tokens';

/** Height of a line of corner notes. */
const CELL_NOTE_LINE_PX = 14;

/**
 * Small note in the cell's bottom-left corner (a map's bin width or empty
 * view, a layer still loading, values not shown). With `title`, hovering the
 * note shows that text. `line` stacks notes from different sources: 0 is the
 * bottom line.
 */
export function cellNoteMark(note: string, title?: string, line = 0): Plot.Markish {
  return Plot.text([note], {
    frameAnchor: 'bottom-left',
    dx: 6,
    dy: -6 - line * CELL_NOTE_LINE_PX,
    fontSize: 10,
    fill: T.textMuted,
    stroke: T.chartPlotBg,
    strokeWidth: 3,
    textAnchor: 'start',
    ...(title ? { title: () => title } : { pointerEvents: 'none' }),
  });
}
