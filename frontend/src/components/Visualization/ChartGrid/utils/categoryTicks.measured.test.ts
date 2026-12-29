// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Category labels where text can be measured, as in a browser. jsdom has no
 * canvas, so one is stood in here whose digits and hyphens are narrower than
 * its letters, as they are in the app's font.
 */
import { categoryTicksFor } from './categoryTicks';
import { computeDynamicYAxisGutterPx } from './layoutUtils';
import type { GridResultModel } from '../../../../observable-plot-generator/gridModel';

const widthOf = (text: string) => Array.from(text).reduce((sum, char) => sum + (/[\d-]/.test(char) ? 5.5 : 7), 0);

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    value: () => ({ measureText: (text: string) => ({ width: widthOf(text) }) }),
    configurable: true,
  });
});

const gridOf = (domain: string[]): GridResultModel => ({
  cells: [{ id: 'c', position: { row: 0, col: 0 }, content: { kind: 'plot', options: { y: { type: 'band', domain } } } }],
  layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
}) as unknown as GridResultModel;

describe('category labels in the gutter that was sized for them', () => {
  it('are not cut: a date is narrower than its number of characters suggests', () => {
    const days = ['2025-08-01', '2025-08-02'];
    const gutterPx = computeDynamicYAxisGutterPx(gridOf(days), 1, null);
    // 55 px of text and the allowance; counted as 6 px each, only 9 of the 10 characters fit.
    expect(gutterPx).toBe(65);
    expect(days.map(categoryTicksFor({ y: { type: 'band', domain: days } }, 'y', gutterPx)!.tickFormat!)).toEqual(days);
  });

  it('are still cut where the gutter has reached its limit', () => {
    const long = ['A category name that is far too long for the gutter of an axis'];
    const gutterPx = computeDynamicYAxisGutterPx(gridOf(long), 1, null);
    const [label] = long.map(categoryTicksFor({ y: { type: 'band', domain: long } }, 'y', gutterPx)!.tickFormat!);
    expect(label).toBe('A category name t...');
  });
});
