// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { buildCategoryTickFormatter } from './categoryTickFormatter';

describe('buildCategoryTickFormatter', () => {
  it('keeps short labels and cuts long ones with an ellipsis', () => {
    const format = buildCategoryTickFormatter('x');
    expect(format('North')).toBe('North');
    expect(format('A category name that is far too long')).toBe('A category name...');
  });

  it('cuts to what the given pixels hold', () => {
    expect(buildCategoryTickFormatter('y', undefined, 70)('Northern Territory')).toBe('Norther...');
  });

  /**
   * The chart is generated without knowing the gutter size, so its tick format
   * cuts at the default length. The axis strip then cuts that result to its
   * gutter. This must give exactly what cutting the raw label to the gutter
   * gives, for every gutter the layout can produce: an automatic one (never
   * holds more than the default length) and one the user dragged wider.
   */
  describe('cutting twice equals cutting once', () => {
    const labels = Array.from({ length: 61 }, (_, length) =>
      'Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do'.slice(0, length));

    it.each([
      ['x', 24, 79],   // automatic x gutter: 24 px baseline up to 14 + 65 px
      ['y', 28, 130],  // automatic y gutter: 28 px minimum up to 120 + 10 px
    ] as const)('automatic %s gutter', (axis, minPx, maxPx) => {
      const generated = buildCategoryTickFormatter(axis);
      for (let gutterPx = minPx; gutterPx <= maxPx; gutterPx++) {
        const strip = buildCategoryTickFormatter(axis, undefined, gutterPx);
        labels.forEach((label) => expect(strip(generated(label))).toBe(strip(label)));
      }
    });

    it.each(['x', 'y'] as const)('%s gutter set by the user', (axis) => {
      for (let gutterPx = 20; gutterPx <= 400; gutterPx += 7) {
        // The chart is generated with the user's size, the strip gets at least that.
        const generated = buildCategoryTickFormatter(axis, undefined, gutterPx);
        const strip = buildCategoryTickFormatter(axis, undefined, Math.max(28, gutterPx));
        labels.forEach((label) => expect(strip(generated(label))).toBe(generated(label)));
      }
    });
  });
});
