// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Layout of a beeswarm: how far each dot moves off the middle of its category's
 * band, so that dots with close values lie side by side.
 *
 * Pure pixel arithmetic, the same for both orientations. "Position" is the place
 * of a dot along the value axis, "offset" its distance from the middle of the
 * band, negative or positive. Plot's own dodge transform cannot do this: it
 * places dots relative to the frame, not to the bands of a scale.
 */

/** Free space between two dots that lie side by side. */
const DOT_GAP_PX = 1;
/** Radii are tried in steps of this size, from the largest to the smallest. */
const RADIUS_STEP_PX = 0.5;
/**
 * Limit for the time a swarm takes, roughly 80 ms at most. That depends on how
 * many dots lie close to each other more than on their number: 2,000 spread out
 * take 10 ms, 2,000 with the same value 160 ms. Above the limit, the dots are
 * stacked (`stackOffsets`).
 */
const MAX_CLOSE_PAIRS = 500_000;

export interface SwarmLayoutOptions {
  /** Width of a category's band. */
  bandWidth: number;
  /** Radius of the dots while there is enough space. */
  maxRadius: number;
  /** Dots do not shrink below this radius; the swarm is squeezed instead. */
  minRadius: number;
}

export interface SwarmLayout {
  /** The offset of each dot, by its index in `positions`. 0 without a position. */
  offsets: Float64Array;
  /** One radius for all dots. */
  radius: number;
}

/**
 * Lay out the dots of all categories. `groups` has the indices into `positions`
 * of each category.
 *
 * The dots get the largest radius with which every category fits its band. If
 * none does, all offsets are scaled by the same factor and dots overlap, so the
 * widths of the categories stay comparable.
 */
export function layoutSwarm(
  positions: ArrayLike<number>,
  groups: ReadonlyArray<ReadonlyArray<number>>,
  { bandWidth, maxRadius, minRadius }: SwarmLayoutOptions,
): SwarmLayout {
  // Sorted before they are mixed, so the same rows give the same picture however they are ordered.
  const mixed = groups.map((group) =>
    mixedOrder(group.filter((i) => Number.isFinite(positions[i])).sort((a, b) => positions[a] - positions[b]))
  );
  const place = countClosePairs(positions, mixed, 2 * minRadius + DOT_GAP_PX) > MAX_CLOSE_PAIRS
    ? stackOffsets
    : swarmOffsets;
  const available = (radius: number) => Math.max(0, bandWidth / 2 - radius);

  const layoutWith = (radius: number, placeGroup: typeof stackOffsets) => {
    const offsets = new Float64Array(positions.length);
    let extent = 0;
    for (const group of mixed) {
      extent = Math.max(extent, placeGroup(positions, group, 2 * radius + DOT_GAP_PX, offsets));
    }
    return { offsets, extent };
  };

  const largest = Math.min(maxRadius, bandWidth / 2);
  for (let radius = largest; radius > minRadius; radius -= RADIUS_STEP_PX) {
    // Stacks are narrower than the swarm and take almost no time, so they rule
    // out the radii that are far too large.
    if (layoutWith(radius, stackOffsets).extent > available(radius)) continue;
    const { offsets, extent } = layoutWith(radius, place);
    if (extent <= available(radius)) return { offsets, radius };
  }

  const radius = Math.min(maxRadius, minRadius);
  const { offsets, extent } = layoutWith(radius, place);
  if (extent > available(radius)) {
    const factor = available(radius) / extent;
    for (let i = 0; i < offsets.length; i++) offsets[i] *= factor;
  }
  return { offsets, radius };
}

/** About how many pairs of dots in the same category are closer than `distance`. */
function countClosePairs(
  positions: ArrayLike<number>,
  groups: ReadonlyArray<ReadonlyArray<number>>,
  distance: number,
): number {
  let pairs = 0;
  for (const group of groups) {
    const heights = new Map<number, number>();
    for (const i of group) {
      const step = Math.round(positions[i] / distance);
      const height = heights.get(step) ?? 0;
      heights.set(step, height + 1);
      pairs += 2 * height + 1; // adds up to height², as every dot looks at all others
    }
  }
  return pairs;
}

/**
 * The dots in a mixed order that is always the same for the same dots. Placed in
 * the order of their positions, most dots would land outside of one with a
 * slightly lower position, and swarms and stacks would consist of slanted rows.
 */
function mixedOrder(group: ReadonlyArray<number>): number[] {
  const order = [...group];
  let random = 1;
  for (let i = order.length - 1; i > 0; i--) {
    // Small enough factors to stay exact; larger ones repeat after a few thousand numbers.
    random = (random * 48271) % 2147483647;
    const j = Math.floor((random / 2147483647) * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/**
 * Place each dot of a group as close to the middle as the dots before it allow,
 * without overlap, like Plot's dodge. `distance` is the smallest one between the
 * centers of two dots. Returns the largest distance from the middle.
 */
function swarmOffsets(
  positions: ArrayLike<number>,
  group: ReadonlyArray<number>,
  distance: number,
  offsets: Float64Array,
): number {
  // The placed dots, by steps along the value axis: only those in the same step
  // and the ones next to it can be in the way.
  const placed = new Map<number, number[]>();
  let extent = 0;
  for (const i of group) {
    const step = Math.floor(positions[i] / distance);

    // The offsets each dot nearby leaves no space for.
    const blocked: Array<[number, number]> = [];
    for (let near = step - 1; near <= step + 1; near++) {
      for (const j of placed.get(near) ?? []) {
        const along = positions[i] - positions[j];
        if (Math.abs(along) >= distance) continue;
        const across = Math.sqrt(distance * distance - along * along);
        blocked.push([offsets[j] - across, offsets[j] + across]);
      }
    }

    offsets[i] = nearestFree(blocked);
    extent = Math.max(extent, Math.abs(offsets[i]));
    const dots = placed.get(step);
    if (dots) dots.push(i);
    else placed.set(step, [i]);
  }
  return extent;
}

/** The number closest to 0 that is inside none of the open intervals. */
function nearestFree(intervals: Array<[number, number]>): number {
  // Dots that touch leave a gap of 0, which rounding must not close.
  const tolerance = 1e-6;
  let above = 0;
  intervals.sort((a, b) => a[0] - b[0]);
  for (const [low, high] of intervals) {
    if (low + tolerance < above && above < high - tolerance) above = high;
  }
  let below = 0;
  intervals.sort((a, b) => b[1] - a[1]);
  for (const [low, high] of intervals) {
    if (low + tolerance < below && below < high - tolerance) below = low;
  }
  return above <= -below ? above : below;
}

/**
 * Collect the dots of a group in steps of `distance` along the value axis and
 * stack each step from the middle outwards. The dots keep their exact position,
 * so those of neighboring steps can overlap a little. Close to the look of a
 * swarm, but the time does not depend on how close the dots are.
 */
function stackOffsets(
  positions: ArrayLike<number>,
  group: ReadonlyArray<number>,
  distance: number,
  offsets: Float64Array,
): number {
  const heights = new Map<number, number>();
  let extent = 0;
  for (const i of group) {
    const step = Math.round(positions[i] / distance);
    const height = heights.get(step) ?? 0;
    heights.set(step, height + 1);
    // 0, 1, -1, 2, -2, …
    offsets[i] = (height % 2 === 1 ? 1 : -1) * Math.ceil(height / 2) * distance;
    extent = Math.max(extent, Math.abs(offsets[i]));
  }
  return extent;
}
