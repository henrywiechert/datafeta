// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { BEESWARM_DOT_RADIUS } from '../../config/chartLayoutConfig';
import { MARK_FIXED_SIZE_CLASS } from '../overlays/types';
import { layoutSwarm } from './swarmLayout';

/** Dots do not shrink below this; a swarm that still does not fit is squeezed. */
const MIN_DOT_RADIUS = 1.5;

export interface SwarmDotsOptions {
  /** The axis with the values: 'x' for horizontal swarms. */
  orientation: 'x' | 'y';
  /** Column of the values, on a continuous scale. */
  value: string;
  /** Column or accessor of the categories, on a band scale. */
  category: string | ((row: any) => any);
  /** Color, column or accessor. */
  fill: any;
  /** Radius of the dots while there is enough space. */
  radius?: number;
}

/** The dots of a beeswarm: one per row, side by side within the band of their category. */
export function swarmDots(
  data: any[],
  { orientation, value, category, fill, radius = BEESWARM_DOT_RADIUS }: SwarmDotsOptions,
): Plot.Markish {
  const valueAxis = orientation;
  const bandAxis = orientation === 'x' ? 'y' : 'x';

  // Runs with each draw of the chart, when the scales have their final pixels.
  const placeDots = (_data: any, facets: number[][], channels: any, scales: any) => {
    const valueScale = scales[valueAxis];
    const bandScale = scales[bandAxis];
    const values = channels[valueAxis].value;
    const categories = channels[bandAxis].value;

    const positions = new Float64Array(values.length).fill(NaN);
    const bands = new Float64Array(values.length).fill(NaN);
    for (let i = 0; i < values.length; i++) {
      const bandStart = bandScale(categories[i]);
      // A continuous scale would place a missing value at 0.
      if (values[i] == null || bandStart === undefined) continue;
      positions[i] = valueScale(values[i]);
      bands[i] = bandStart;
    }

    const groups = new Map<number, number[]>();
    for (const i of facets.flatMap((facet) => Array.from(facet))) {
      const group = groups.get(bands[i]);
      if (group) group.push(i);
      else groups.set(bands[i], [i]);
    }

    const { offsets, radius: fittingRadius } = layoutSwarm(positions, Array.from(groups.values()), {
      bandWidth: bandScale.bandwidth(),
      maxRadius: radius,
      minRadius: MIN_DOT_RADIUS,
    });
    return {
      channels: {
        // Plot moves the dots of a band scale by half a band when it draws them.
        [valueAxis]: { value: positions },
        [bandAxis]: { value: bands.map((start, i) => start + offsets[i]) },
        r: { value: new Float64Array(values.length).fill(fittingRadius) },
      },
    };
  };

  return Plot.dot(data, Plot.initializer({
    [valueAxis]: value,
    [bandAxis]: category,
    fill,
    // The zoom dialog lays the dots out for its own size; larger ones would overlap.
    className: MARK_FIXED_SIZE_CLASS,
  }, placeDots as any));
}
