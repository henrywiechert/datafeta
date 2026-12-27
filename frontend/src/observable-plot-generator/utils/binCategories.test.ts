// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { binsBetweenObserved, fillEmptyBins, MAX_FILLED_BINS } from './binCategories';

describe('fillEmptyBins', () => {
  test('adds the bins between those with rows', () => {
    expect(fillEmptyBins([0, 10, 40], 10)).toEqual({ categories: [0, 10, 20, 30, 40], complete: true, omitted: 0 });
    expect(fillEmptyBins([-20, 10], 10).categories).toEqual([-20, -10, 0, 10]);
  });

  test('keeps a descending order, and an empty value last', () => {
    expect(fillEmptyBins([40, 20, 10, null], 10).categories).toEqual([40, 30, 20, 10, null]);
  });

  test('fractional bins have tidy starts, and the values of the rows stay as they are', () => {
    const noisy = 0.1 * 3;
    const { categories } = fillEmptyBins([0.1, noisy, 0.5], 0.1);
    expect(categories).toEqual([0.1, 0.2, noisy, 0.4, 0.5]);
  });

  test('returns the same bins if none is missing', () => {
    const bins = [10, 20, 30];
    const result = fillEmptyBins(bins, 10);
    expect(result.categories).toBe(bins);
    expect(result.complete).toBe(true);
    expect(fillEmptyBins([10], 10).complete).toBe(true);
  });

  test('leaves out too many empty bins and counts them', () => {
    const bins = [0, 10, 1_000_000];
    expect(fillEmptyBins(bins, 10)).toEqual({ categories: bins, complete: false, omitted: 99_998 });
    // Mostly full: a few more bins do not matter.
    const many = Array.from({ length: MAX_FILLED_BINS + 100 }, (_, i) => i).filter((i) => i !== 5);
    expect(fillEmptyBins(many, 1).categories).toHaveLength(MAX_FILLED_BINS + 100);
  });

  test('does not touch other values, or bins in another order', () => {
    for (const values of [[0, 15, 20], ['a', 'b'], [], [null], [30, 0, 20], [10, 10]]) {
      expect(fillEmptyBins(values, 10)).toEqual({ categories: values, complete: false, omitted: 0 });
    }
  });
});

test('binsBetweenObserved keeps the bins without rows inside the range of a facet', () => {
  const bins = [0, 10, 20, 30, 40, null];
  expect(binsBetweenObserved(bins, [10, 30], 10)).toEqual([10, 20, 30]);
  expect(binsBetweenObserved(bins, [0, null], 10)).toEqual([0, null]);
  expect(binsBetweenObserved(bins, [], 10)).toEqual([]);
});
