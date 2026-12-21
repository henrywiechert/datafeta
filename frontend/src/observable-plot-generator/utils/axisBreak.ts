// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { T } from '../../theme/tokens';
import { OVERLAY_NO_HIGHLIGHT_CLASS } from '../overlays/types';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const AXIS_BREAK_CLASS = 'axis-break';
export const AXIS_BREAK_TITLE = 'The value axis does not start at zero';

/** Frame geometry Plot passes to a render-function mark. */
interface FrameDimensions {
  width: number;
  height: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
}

/**
 * The zigzag's points: it starts in the frame corner where the value axis
 * meets the bars' baseline and runs along the value axis into the frame.
 * `atEnd` is the baseline at the axis's upper end (bars of negative values).
 */
export function axisBreakPoints(
  valueAxis: 'x' | 'y',
  atEnd: boolean,
  { width, height, marginTop, marginRight, marginBottom, marginLeft }: FrameDimensions,
): Array<[number, number]> {
  const left = marginLeft;
  const right = width - marginRight;
  const top = marginTop;
  const bottom = height - marginBottom;
  // Corner, direction along the value axis, direction away from the axis line.
  const [corner, along, away]: Array<[number, number]> = valueAxis === 'y'
    ? [[left, atEnd ? top : bottom], [0, atEnd ? 1 : -1], [1, 0]]
    : [[atEnd ? right : left, bottom], [atEnd ? -1 : 1, 0], [0, -1]];
  return [0, 1, 2, 3].map((k) => {
    const a = 2 + 4 * k;
    const b = k % 2 === 1 ? 8 : 1;
    return [corner[0] + along[0] * a + away[0] * b, corner[1] + along[1] * a + away[1] * b];
  });
}

/**
 * A small zigzag at the foot of the value axis: the mark of an axis that does
 * not start at zero, so the bars' lengths do not show their values. A Plot
 * render-function mark, drawn inside the frame because the cell has no margins.
 */
export function axisBreakMark(valueAxis: 'x' | 'y', atEnd: boolean) {
  return (_index: unknown, _scales: unknown, _values: unknown, dimensions: FrameDimensions): SVGGElement => {
    const d = axisBreakPoints(valueAxis, atEnd, dimensions)
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`)
      .join('');
    const g = document.createElementNS(SVG_NS, 'g') as SVGGElement;
    g.setAttribute('class', `overlay-no-tooltip ${OVERLAY_NO_HIGHLIGHT_CLASS} ${AXIS_BREAK_CLASS}`);
    g.setAttribute('fill', 'none');
    g.setAttribute('stroke-linejoin', 'round');
    g.setAttribute('stroke-linecap', 'round');
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = AXIS_BREAK_TITLE;
    g.appendChild(title);
    // Halo first, so the zigzag stays readable over a bar.
    for (const [stroke, strokeWidth] of [[T.chartPlotBg, 4], [T.textMuted, 1.5]] as const) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('stroke', stroke);
      path.setAttribute('stroke-width', String(strokeWidth));
      g.appendChild(path);
    }
    return g;
  };
}
