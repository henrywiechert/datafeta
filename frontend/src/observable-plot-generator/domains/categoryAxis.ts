// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Category axes: which field an axis shows, and its categories in drawing order.
 *
 * Chart builders declare them with `declareCategoryAxis`, so that the scales
 * can offer selecting categories. The scale of the plot is not enough for that:
 * its domain can hold text made from dates, or the positions of sized heatmap
 * cells, and it does not know its field.
 */
import type * as Plot from '@observablehq/plot';
import type { Field } from '../../types';
import { isMeasureNamesField } from '../../utils/syntheticFields';

export interface CategoryAxisInfo {
  field: Field;
  /** The values as they are in the data, one per band of the scale. */
  values: any[];
  /** Ids of the measures the categories can be sorted by, if the chart does that. */
  sortMeasureIds?: string[];
  /**
   * For dates: whether one of them has a time of day anywhere in the chart.
   * The axis of a facet holds its own categories only, and writes them like the
   * other facets do. Missing: `values` are all there is.
   */
  datesHaveTimes?: boolean;
}

export type CategoryAxes = Partial<Record<'x' | 'y', CategoryAxisInfo>>;

const CATEGORY_AXES_KEY = '__categoryAxes';

/** Whether the values of a field are categories one can filter by and order: not for measures and Measure Names. */
export function isCategoryField(field: Field | null | undefined): field is Field {
  return field?.type === 'dimension' && field.flavour === 'discrete' && !isMeasureNamesField(field);
}

/**
 * Note on the options which categories an axis shows. Does nothing for an axis
 * whose categories are not values of a discrete dimension (Measure Names).
 */
export function declareCategoryAxis(
  options: Plot.PlotOptions,
  axis: 'x' | 'y',
  field: Field | null | undefined,
  values: any[],
  sortMeasureIds?: string[],
  datesHaveTimes?: boolean,
): void {
  if (!isCategoryField(field)) return;
  const target = options as any;
  const axes: CategoryAxes = target[CATEGORY_AXES_KEY] ?? (target[CATEGORY_AXES_KEY] = {});
  axes[axis] = {
    field,
    values,
    ...(sortMeasureIds?.length && { sortMeasureIds }),
    ...(datesHaveTimes !== undefined && { datesHaveTimes }),
  };
}

/** `declareCategoryAxis` for every band axis whose domain holds the values of its field. */
export function declareBandAxes(options: Plot.PlotOptions, fields: Record<'x' | 'y', Field>): void {
  for (const axis of ['x', 'y'] as const) {
    const scale = (options as any)[axis];
    if (scale?.type === 'band' && Array.isArray(scale.domain)) {
      declareCategoryAxis(options, axis, fields[axis], scale.domain);
    }
  }
}

export function getCategoryAxes(options: Plot.PlotOptions | undefined | null): CategoryAxes | undefined {
  return (options as any)?.[CATEGORY_AXES_KEY];
}
