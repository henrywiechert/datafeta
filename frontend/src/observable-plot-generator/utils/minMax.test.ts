// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { minMax } from './minMax';

describe('minMax', () => {
  it('gives what Math.min and Math.max give', () => {
    const cases: number[][] = [[3, -1, 2], [5], [], [1, NaN, 2], [-Infinity, 4]];
    for (const values of cases) {
      expect(minMax(values)).toEqual([Math.min(...values), Math.max(...values)]);
    }
  });

  it('handles more values than a spread can pass as arguments', () => {
    const values = Array.from({ length: 2_000_000 }, (_, i) => (i * 7919) % 1_000_003);
    expect(minMax(values)).toEqual([0, 1_000_002]);
  });

  it('reads typed arrays', () => {
    expect(minMax(new Float64Array([2.5, -1.5, 0]))).toEqual([-1.5, 2.5]);
  });
});
