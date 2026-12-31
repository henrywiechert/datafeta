// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { borderWidthOfLevel, gradedBorderWidths, trackDividerWidths } from './facetDividers';

const axis = (tuples: unknown[][], baseSpan = 1) => ({ levels: [], baseSpan, orderedValueTuples: tuples as any[][] });

describe('trackDividerWidths', () => {
  const regionsAndCountries = [
    ['Europe', 'France'],
    ['Europe', 'Spain'],
    ['Asia', 'Japan'],
    ['Asia', 'Korea'],
  ];

  it('gives a line the width of the outermost level that changes there', () => {
    // France|Spain is a country line, Spain|Japan a region line; the last line closes the grid.
    expect(trackDividerWidths(axis(regionsAndCountries), 4, [3, 0])).toEqual([0, 3, 0, 1]);
  });

  it('keeps every line at 1 px without widths', () => {
    expect(trackDividerWidths(axis(regionsAndCountries), 4, undefined)).toEqual([1, 1, 1, 1]);
    expect(trackDividerWidths(undefined, 3, [4])).toEqual([1, 1, 1]);
  });

  it('uses 1 px for a level without a width of its own', () => {
    expect(trackDividerWidths(axis(regionsAndCountries), 4, [2])).toEqual([1, 2, 1, 1]);
    expect(trackDividerWidths(axis(regionsAndCountries), 4, [undefined, 4])).toEqual([4, 1, 4, 1]);
  });

  it('leaves the lines between the measures of one facet alone', () => {
    // Two measures per facet: tracks 0-1 are 2024, tracks 2-3 are 2025.
    expect(trackDividerWidths(axis([[2024], [2025]], 2), 4, [3])).toEqual([1, 3, 1, 1]);
  });

  it('compares dates by their time', () => {
    const tuples = [[new Date('2025-01-01'), 'a'], [new Date('2025-01-01'), 'b'], [new Date('2025-02-01'), 'a']];
    expect(trackDividerWidths(axis(tuples), 3, [4, 2])).toEqual([2, 4, 1]);
  });

  it('copes with fewer tracks than the headers describe', () => {
    expect(trackDividerWidths(axis(regionsAndCountries), 2, [3, 0])).toEqual([0, 3]);
  });
});

describe('borderWidthOfLevel', () => {
  it('reads a saved width within the offered range', () => {
    expect(borderWidthOfLevel([0, 2.4, 99, -3], 0)).toBe(0);
    expect(borderWidthOfLevel([0, 2.4, 99, -3], 1)).toBe(2);
    expect(borderWidthOfLevel([0, 2.4, 99, -3], 2)).toBe(4);
    expect(borderWidthOfLevel([0, 2.4, 99, -3], 3)).toBe(0);
  });

  it('falls back to 1 px for a missing or unusable entry', () => {
    expect(borderWidthOfLevel(undefined, 0)).toBe(1);
    expect(borderWidthOfLevel([null, 'wide', NaN], 0)).toBe(1);
    expect(borderWidthOfLevel([null, 'wide', NaN], 1)).toBe(1);
    expect(borderWidthOfLevel([null, 'wide', NaN], 2)).toBe(1);
    expect(borderWidthOfLevel([3], 5)).toBe(1);
  });
});

describe('gradedBorderWidths', () => {
  it('makes outer levels thicker, up to the widest line on offer', () => {
    expect(gradedBorderWidths(1)).toEqual([1]);
    expect(gradedBorderWidths(3)).toEqual([3, 2, 1]);
    expect(gradedBorderWidths(6)).toEqual([4, 4, 4, 3, 2, 1]);
  });
});
