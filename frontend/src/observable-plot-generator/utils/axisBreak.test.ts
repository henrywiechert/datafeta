// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { AXIS_BREAK_CLASS, AXIS_BREAK_TITLE, axisBreakMark, axisBreakPoints } from './axisBreak';

const frame = { width: 200, height: 100, marginTop: 10, marginRight: 20, marginBottom: 30, marginLeft: 40 };

describe('axisBreakPoints', () => {
  it('starts in the bottom-left corner and runs up a vertical value axis', () => {
    const points = axisBreakPoints('y', false, frame);
    expect(points[0]).toEqual([41, 68]);
    expect(points[3]).toEqual([48, 56]);
  });

  it('starts at the top for bars hanging from the upper edge', () => {
    expect(axisBreakPoints('y', true, frame)[0]).toEqual([41, 12]);
  });

  it('runs along the bottom of a horizontal value axis, from either end', () => {
    expect(axisBreakPoints('x', false, frame)[0]).toEqual([42, 69]);
    expect(axisBreakPoints('x', true, frame)[0]).toEqual([178, 69]);
  });

  it('stays inside the frame', () => {
    for (const axis of ['x', 'y'] as const) {
      for (const atEnd of [false, true]) {
        for (const [x, y] of axisBreakPoints(axis, atEnd, frame)) {
          expect(x).toBeGreaterThanOrEqual(40);
          expect(x).toBeLessThanOrEqual(180);
          expect(y).toBeGreaterThanOrEqual(10);
          expect(y).toBeLessThanOrEqual(70);
        }
      }
    }
  });
});

describe('axisBreakMark', () => {
  it('draws a titled zigzag that is no data mark', () => {
    const g = axisBreakMark('y', false)(null, null, null, frame);
    expect(g.getAttribute('class')).toContain(AXIS_BREAK_CLASS);
    expect(g.getAttribute('class')).toContain('overlay-no-tooltip');
    expect(g.querySelector('title')?.textContent).toBe(AXIS_BREAK_TITLE);
    const paths = g.querySelectorAll('path');
    expect(paths).toHaveLength(2);
    expect(paths[1].getAttribute('d')).toBe('M41,68L48,64L41,60L48,56');
  });
});
