// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only

/**
 * `[Math.min(...values), Math.max(...values)]` without the spread: a spread
 * passes every value as a function argument, which overflows the call stack
 * for data-sized arrays (about 100,000 values and up).
 *
 * Same results as the spread: `[Infinity, -Infinity]` for no values, and
 * `[NaN, NaN]` when a value is not a number. (Only the sign of a zero may
 * differ, which no caller tells apart.)
 */
export function minMax(values: ArrayLike<number>): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const value = +values[i];
    if (Number.isNaN(value)) return [NaN, NaN];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
}
