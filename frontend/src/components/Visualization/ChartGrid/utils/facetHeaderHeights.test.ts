// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { FacetTopValuesLabelStyle } from '../../../../contexts/VisualizationContext/types';
import type { GridHeaderLevel } from '../../../../observable-plot-generator/gridModel';
import { computeFacetTopValueHeights, countWrappedLines, resolveColumnWidthsPx } from './facetHeaderHeights';

// Without a canvas, text is estimated at 0.6 em per character: 6 px at 10 px.
beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
});

const STYLE: FacetTopValuesLabelStyle = { fontSize: 10, orientation: 'horizontal', heightPx: null };
const level = (...values: string[]) => ({ fieldLabel: 'f', values }) as unknown as GridHeaderLevel;

describe('countWrappedLines', () => {
  it.each([
    { text: 'JFK', widthPx: 60, lines: 1 },
    { text: 'Nassau or Westchester', widthPx: 126, lines: 1 },
    { text: 'Nassau or Westchester', widthPx: 100, lines: 2 },
    // Not two lines, although all characters would fit in two: words stay whole.
    { text: 'aaaaaaa bbbbbbb ccccccc', widthPx: 60, lines: 3 },
    { text: 'first_part.second', widthPx: 66, lines: 2 },
    { text: 'well-known', widthPx: 36, lines: 2 },
    // Longer than a line: broken inside the word.
    { text: 'abcdefghijklmnopqrstuvwxy', widthPx: 60, lines: 3 },
    { text: 'abc', widthPx: 0, lines: 3 },
    { text: '', widthPx: 60, lines: 1 },
  ])('$text in $widthPx px', ({ text, widthPx, lines }) => {
    expect(countWrappedLines(text, widthPx, 10)).toBe(lines);
  });
});

describe('resolveColumnWidthsPx', () => {
  it('shares the room among flexible columns, never below the minimum', () => {
    expect(resolveColumnWidthsPx(3, undefined, null, 120, 600)).toEqual([200, 200, 200]);
    expect(resolveColumnWidthsPx(3, undefined, null, 120, 200)).toEqual([120, 120, 120]);
    expect(resolveColumnWidthsPx(3, [100, 'fr', 'fr'], null, 120, 600)).toEqual([100, 250, 250]);
  });

  it('takes the width the user has set', () => {
    expect(resolveColumnWidthsPx(2, [100, 'fr'], 80, 120, 600)).toEqual([80, 80]);
  });
});

describe('computeFacetTopValueHeights', () => {
  const heights = (values: string[], columnPx: number, style: Partial<FacetTopValuesLabelStyle> = {}) =>
    computeFacetTopValueHeights(
      [level(...values)], values.map((v) => [v]), 1, values.map(() => columnPx), { ...STYLE, ...style }, 20,
    )[0];

  it('keeps one line at the default font as high as before', () => {
    expect(heights(['JFK', 'Newark'], 120)).toBe(20);
  });

  it('grows with the lines of the longest header, up to eight', () => {
    expect(heights(['JFK', 'Nassau or Westchester'], 120)).toBe(31);
    expect(heights(['JFK', 'x'.repeat(500)], 120)).toBe(109);
  });

  it('grows with the font size', () => {
    expect(heights(['JFK'], 120, { fontSize: 20 })).toBe(31);
  });

  it('has one line where the text does not wrap', () => {
    expect(heights(['Nassau or Westchester'], 120, { wrapMode: 'nowrap' })).toBe(20);
  });

  it('is as high as turned text is long, up to a limit', () => {
    expect(heights(['Nassau or Westchester'], 120, { orientation: 'vertical' })).toBe(134);
    expect(heights(['Nassau or Westchester'], 120, { orientation: 'angled' })).toBe(103);
    expect(heights(['x'.repeat(500)], 120, { orientation: 'vertical' })).toBe(200);
  });

  it('lets a header use all columns of its group', () => {
    const long = 'Nassau or Westchester';
    const tuples = [[long, 'a'], [long, 'b'], ['JFK', 'a']];
    expect(computeFacetTopValueHeights([level(long, 'JFK'), level('a', 'b')], tuples, 1, [80, 80, 80], STYLE, 20))
      .toEqual([20, 20]);
    expect(computeFacetTopValueHeights([level(long, 'JFK'), level('a', 'b')], tuples.slice(1), 1, [80, 80], STYLE, 20))
      .toEqual([31, 20]);
  });
});
