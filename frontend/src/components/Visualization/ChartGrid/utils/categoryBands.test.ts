// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { categoryBandsOf, categoryGapAt, categoryGapPosition, categoryIndexAt, categorySlots, consecutiveRuns } from './categoryBands';

/** A band scale as Plot draws it: `offset` px stay free at each end because of rounding. */
const band = (domain: any[], step: number, bandwidth: number, offset: number, length: number) => ({
  domain,
  step,
  bandwidth,
  range: [0, length],
  apply: (value: any) => offset + (step - bandwidth) / 2 + domain.indexOf(value) * step,
});

describe('categoryBandsOf', () => {
  it('shares the length evenly without a drawn scale', () => {
    const bands = categoryBandsOf(undefined, 4);
    expect([0, 0.24, 0.26, 0.99, 1].map((at) => categoryIndexAt(bands, at))).toEqual([0, 0, 1, 3, 3]);
  });

  it('follows bands that were rounded to whole pixels', () => {
    // 100 categories on 130 px: 1 px each, 15 px free at both ends.
    const domain = Array.from({ length: 100 }, (_, index) => `c${index}`);
    const bands = categoryBandsOf(band(domain, 1, 1, 15, 130), 100);
    expect(categoryIndexAt(bands, 15.5 / 130)).toBe(0);
    expect(categoryIndexAt(bands, 65.5 / 130)).toBe(50);
    expect([categoryIndexAt(bands, 0), categoryIndexAt(bands, 1)]).toEqual([0, 99]);
    const { start, size } = categorySlots(bands, 10, 19);
    expect(start * 130).toBeCloseTo(25);
    expect(size * 130).toBeCloseTo(10);
  });

  it('reads the positions of sized heatmap cells, which run upwards on y', () => {
    const scale = { domain: [-0.5, 3.5], range: [80, 0], apply: (index: number) => 70 - index * 20 };
    const bands = categoryBandsOf(scale, 4);
    expect(categoryIndexAt(bands, 0.05)).toBe(3);
    expect(categoryIndexAt(bands, 0.95)).toBe(0);
    expect(categorySlots(bands, 0, 1)).toEqual({ start: 0.5, size: 0.5 });
  });

  it('does not trust a scale with other categories', () => {
    expect(categoryBandsOf(band(['a'], 10, 8, 0, 10), 2)).toEqual({ first: 0.25, step: 0.5, count: 2 });
  });
});

describe('gaps between categories', () => {
  it('finds the nearest one, also beyond the ends', () => {
    const bands = { first: 0.125, step: 0.25, count: 4 };
    expect([-1, 0.1, 0.15, 0.35, 0.4, 0.9, 2].map((at) => categoryGapAt(bands, at))).toEqual([0, 0, 1, 1, 2, 4, 4]);
    expect([0, 1, 4].map((gap) => categoryGapPosition(bands, gap))).toEqual([0, 0.25, 1]);
  });

  it('counts from the bottom if the categories run upwards', () => {
    const bands = { first: 0.875, step: -0.25, count: 4 };
    expect([0, 0.3, 1].map((at) => categoryGapAt(bands, at))).toEqual([4, 3, 0]);
    expect([0, 3, 4].map((gap) => categoryGapPosition(bands, gap))).toEqual([1, 0.25, 0]);
  });
});

it('consecutiveRuns joins neighbours', () => {
  expect(consecutiveRuns([])).toEqual([]);
  expect(consecutiveRuns([1, 2, 3, 7])).toEqual([[1, 3], [7, 7]]);
});
