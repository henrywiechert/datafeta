// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { layoutSwarm, SwarmLayout } from './swarmLayout';

const OPTIONS = { bandWidth: 200, maxRadius: 3, minRadius: 1.5 };

/** Repeatable numbers in [0, 1). */
function randomNumbers(seed: number) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** Values with a peak in the middle of `length`. */
function peak(count: number, length: number, seed = 1): number[] {
  const random = randomNumbers(seed);
  return Array.from({ length: count }, () => ((random() + random() + random()) / 3) * length);
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

/** The smallest distance between the centers of two dots of a group. */
function closest(positions: number[], group: number[], { offsets }: SwarmLayout): number {
  let min = Infinity;
  for (const a of group) {
    for (const b of group) {
      if (a < b) min = Math.min(min, Math.hypot(positions[a] - positions[b], offsets[a] - offsets[b]));
    }
  }
  return min;
}

const extentOf = (group: number[], { offsets }: SwarmLayout) =>
  Math.max(...group.map((i) => Math.abs(offsets[i])));

describe('layoutSwarm', () => {
  it('leaves dots with enough space on the middle line', () => {
    const { offsets, radius } = layoutSwarm([0, 50, 100], [[0, 1, 2]], OPTIONS);

    expect(Array.from(offsets)).toEqual([0, 0, 0]);
    expect(radius).toBe(3);
  });

  it('puts equal values side by side, around the middle', () => {
    const { offsets } = layoutSwarm([10, 10, 10], [[0, 1, 2]], OPTIONS);

    // Diameter 6 plus a gap of 1.
    expect(Array.from(offsets).sort((a, b) => a - b)).toEqual([-7, 0, 7]);
  });

  it('has no overlapping dots while the swarm fits', () => {
    const positions = peak(300, 600);
    const group = range(0, 300);
    const layout = layoutSwarm(positions, [group], OPTIONS);

    expect(closest(positions, group, layout)).toBeGreaterThanOrEqual(2 * layout.radius + 1 - 1e-3);
    expect(extentOf(group, layout)).toBeLessThanOrEqual(100 - layout.radius);
  });

  it('shrinks the dots before it squeezes them', () => {
    const positions = peak(300, 600);
    const group = range(0, 300);
    const layout = layoutSwarm(positions, [group], { ...OPTIONS, bandWidth: 70 });

    expect(layout.radius).toBeLessThan(3);
    expect(layout.radius).toBeGreaterThan(1.5);
    expect(closest(positions, group, layout)).toBeGreaterThanOrEqual(2 * layout.radius + 1 - 1e-3);
  });

  it('squeezes a swarm that does not fit, up to the edges of the band', () => {
    const positions = peak(1500, 600);
    const group = range(0, 1500);
    const layout = layoutSwarm(positions, [group], { ...OPTIONS, bandWidth: 36 });

    expect(layout.radius).toBe(1.5);
    expect(extentOf(group, layout)).toBeCloseTo(18 - 1.5, 6);
  });

  it('uses one radius and one factor for all categories', () => {
    const large = peak(1200, 600, 1);
    const small = peak(300, 600, 2);
    const positions = [...large, ...small];
    const groups = [range(0, 1200), range(1200, 1500)];
    const squeezed = layoutSwarm(positions, groups, { ...OPTIONS, bandWidth: 36 });
    const free = layoutSwarm(positions, groups, { ...OPTIONS, bandWidth: 1e6, maxRadius: 1.5 });

    const ratio = (layout: SwarmLayout) => extentOf(groups[1], layout) / extentOf(groups[0], layout);
    expect(ratio(squeezed)).toBeCloseTo(ratio(free), 6);
    expect(extentOf(groups[1], squeezed)).toBeLessThan(extentOf(groups[0], squeezed) / 2);
  });

  it('does not let categories push each other', () => {
    const { offsets } = layoutSwarm([10, 10], [[0], [1]], OPTIONS);

    expect(Array.from(offsets)).toEqual([0, 0]);
  });

  it.each([
    ['a swarm', 1500, 1.5],
    ['stacks', 8000, 1.5],
  ])('does not line the dots up in slanted rows: %s', (_name, count, radius) => {
    const positions = peak(count, 600);
    const { offsets } = layoutSwarm(positions, [range(0, count)], { bandWidth: 1e6, maxRadius: radius, minRadius: radius });
    const byPosition = range(0, count).sort((a, b) => positions[a] - positions[b]);

    // Of two touching dots on the same side, how often has the outer one the
    // higher position? Half of the time if they are mixed, about 88% in slanted rows.
    const touch = (2 * radius + 1) * 1.05;
    let pairs = 0;
    let slanted = 0;
    byPosition.forEach((a, n) => {
      for (const b of byPosition.slice(n + 1)) {
        if (positions[b] - positions[a] > touch) break;
        const across = Math.abs(offsets[b]) - Math.abs(offsets[a]);
        const sameSide = offsets[a] * offsets[b] > 0;
        if (!sameSide || across === 0 || Math.hypot(positions[b] - positions[a], across) > touch) continue;
        pairs++;
        if (across > 0) slanted++;
      }
    });
    expect(pairs).toBeGreaterThan(1000);
    expect(slanted / pairs).toBeGreaterThan(0.4);
    expect(slanted / pairs).toBeLessThan(0.6);
  });

  it('gives the same picture for the same rows in another order', () => {
    const positions = peak(200, 300).map(Math.round);
    const reversed = [...positions].reverse();
    const dots = (values: number[]) => {
      const { offsets } = layoutSwarm(values, [range(0, 200)], OPTIONS);
      return values.map((value, i) => `${value}/${offsets[i].toFixed(6)}`).sort();
    };

    expect(dots(reversed)).toEqual(dots(positions));
  });

  /** In stacks, every offset is a multiple of the same distance. */
  const isStacked = ({ offsets }: SwarmLayout) => {
    const distances = Array.from(offsets, Math.abs).filter((offset) => offset > 0);
    const unit = Math.min(...distances);
    return distances.every((offset) => Math.abs(offset / unit - Math.round(offset / unit)) < 1e-6);
  };

  it('stacks the dots if too many are close to each other, within the band', () => {
    const group = range(0, 2000);
    const spread = peak(2000, 600);
    const halfEqual = spread.map((value, i) => (i % 2 ? 300 : value));
    const layoutOf = (positions: number[]) => layoutSwarm(positions, [group], { ...OPTIONS, bandWidth: 36 });

    expect(isStacked(layoutOf(spread))).toBe(false);
    expect(isStacked(layoutOf(halfEqual))).toBe(true);
    expect(extentOf(group, layoutOf(halfEqual))).toBeCloseTo(18 - 1.5, 6);
  });

  it('ignores dots without a position', () => {
    const { offsets } = layoutSwarm([10, NaN, 10], [[0, 1, 2]], OPTIONS);

    expect(offsets[1]).toBe(0);
    expect(Math.abs(offsets[0] - offsets[2])).toBe(7);
  });

  it('keeps the dots on the middle line in a band narrower than a dot', () => {
    const { offsets, radius } = layoutSwarm([10, 10], [[0, 1]], { ...OPTIONS, bandWidth: 2 });

    expect(radius).toBe(1.5);
    expect(Array.from(offsets).map(Math.abs)).toEqual([0, 0]);
  });

  it('draws no dot larger than its band', () => {
    expect(layoutSwarm([10], [[0]], { bandWidth: 36, maxRadius: 40, minRadius: 1.5 }).radius).toBe(18);
  });

  it('uses a largest radius below the smallest one as it is', () => {
    expect(layoutSwarm([10], [[0]], { ...OPTIONS, maxRadius: 1 }).radius).toBe(1);
  });

  it('has nothing to do without dots', () => {
    expect(layoutSwarm([], [], OPTIONS)).toEqual({ offsets: new Float64Array(0), radius: 3 });
    expect(layoutSwarm([], [[]], OPTIONS).radius).toBe(3);
  });
});
