// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only

/**
 * Where the categories of a scale are drawn, as fractions of its length from
 * the left or the top. Each one has a slot around its band, without gaps.
 */
export interface CategoryBands {
  /** Center of the first category. */
  first: number;
  /** From one center to the next; negative if the categories run upwards. */
  step: number;
  count: number;
}

/** What `plot.scale(axis)` returns, as far as it is needed here. */
interface DrawnScale {
  range?: number[];
  domain?: any[];
  bandwidth?: number;
  step?: number;
  apply: (value: any) => number;
}

/**
 * Plot rounds the bands of an axis to whole pixels if that leaves little space
 * at the ends, so their places are read from the drawn scale. Without one, the
 * categories share the length evenly.
 */
export function categoryBandsOf(scale: DrawnScale | undefined, count: number): CategoryBands {
  const even = { first: 0.5 / count, step: 1 / count, count };
  const length = scale?.range ? Math.max(...scale.range) : 0;
  if (!scale || !(length > 0)) return even;

  let first: number;
  let step: number;
  if (scale.bandwidth !== undefined) {
    if (scale.step === undefined || scale.domain?.length !== count) return even;
    first = scale.apply(scale.domain[0]) + scale.bandwidth / 2;
    step = scale.step;
  } else {
    // Sized heatmap cells: a numeric scale with the positions as values.
    first = scale.apply(0);
    step = scale.apply(1) - first;
  }
  return Number.isFinite(first) && Number.isFinite(step) && step !== 0
    ? { first: first / length, step: step / length, count }
    : even;
}

/** The category at a place on the scale; beyond the ends, the nearest one. */
export function categoryIndexAt(bands: CategoryBands, fraction: number): number {
  const index = Math.round((fraction - bands.first) / bands.step);
  return Math.min(bands.count - 1, Math.max(0, index));
}

/** The gap between two categories nearest to a place: 0 is before the first one, `count` behind the last one. */
export function categoryGapAt(bands: CategoryBands, fraction: number): number {
  const gap = Math.round((fraction - bands.first) / bands.step + 0.5);
  return Math.min(bands.count, Math.max(0, gap));
}

/** Where a gap is on the scale. */
export function categoryGapPosition(bands: CategoryBands, gap: number): number {
  return bands.first + (gap - 0.5) * bands.step;
}

/** Start and size of the slots from one category to another. */
export function categorySlots(bands: CategoryBands, from: number, to: number = from): { start: number; size: number } {
  const [a, b] = [bands.first + from * bands.step, bands.first + to * bands.step];
  const slot = Math.abs(bands.step);
  return { start: Math.min(a, b) - slot / 2, size: Math.abs(b - a) + slot };
}

/** Sorted indices as runs of neighbours: [1, 2, 3, 7] gives [[1, 3], [7, 7]]. */
export function consecutiveRuns(indices: number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const index of indices) {
    const last = runs[runs.length - 1];
    if (last && last[1] === index - 1) last[1] = index;
    else runs.push([index, index]);
  }
  return runs;
}
