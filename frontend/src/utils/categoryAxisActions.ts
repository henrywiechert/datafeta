// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/** What the scale of a category axis and the facet headers offer for their categories. */
import type { CategoryOrder } from '../types';
import type { CategoryAxisInfo } from '../observable-plot-generator/domains/categoryAxis';
import type { CategoryFilterActions } from './filterActions';

export type CategorySort = CategoryOrder['mode'] | 'value-asc' | 'value-desc';

export interface CategoryOrderActions {
  /** The order the axis has now, and the others it can have. */
  sortOptions: (axis: CategoryAxisInfo) => { current: CategorySort; available: CategorySort[] };
  onSort: (axis: CategoryAxisInfo, sort: CategorySort) => void;
  /**
   * Whether moving the values before the category at index `to` of the axis changes
   * anything. Never if the field has no manual order.
   */
  canMove: (axis: CategoryAxisInfo, values: any[], to: number) => boolean;
  onMove: (axis: CategoryAxisInfo, values: any[], to: number) => void;
}

export type CategoryAxisActions = CategoryFilterActions & CategoryOrderActions;
