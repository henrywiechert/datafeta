// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useCategoryOrderActions – sorts and moves the categories of an axis.
 *
 * An axis has one order at a time: by the value of a measure (`barSortOrder`),
 * or the order the sheet has for the field (`categoryOrders`). The latter comes
 * back when the sort by value ends.
 */
import { useMemo, useRef } from 'react';
import { useVisualizationContext } from '../../../../contexts/VisualizationContext';
import { isDateTimeField } from '../../../../datetime/datetimeUtils';
import { useRecordUndoPoint } from '../../../../hooks/useRecordUndoPoint';
import type { CategoryAxisInfo } from '../../../../observable-plot-generator/domains/categoryAxis';
import { categoryValueKey } from '../../../../observable-plot-generator/utils/categoryColors';
import {
  categoryOrderOf,
  moveCategories,
  sortCategoriesByMeasure,
  sortedUniqueValues,
  type CategoryMove,
} from '../../../../observable-plot-generator/utils/categoryOrder';
import type { CategoryOrderActions, CategorySort } from '../../../../utils/categoryAxisActions';
import { getResultColumnName } from '../../../../utils/fieldUtils';

/** Above this, a manual order is not offered: the sheet would have to store it. */
export const MANUAL_ORDER_MAX_CATEGORIES = 1000;

export function useCategoryOrderActions(): CategoryOrderActions {
  const { state, dispatch } = useVisualizationContext();
  const recordUndoPoint = useRecordUndoPoint();
  // Read through a ref: a new identity of the actions would re-render every scale.
  const latest = useRef(state);
  latest.current = state;

  return useMemo<CategoryOrderActions>(() => {
    /** The measures the categories can be sorted by, the active one first. */
    const sortMeasuresOf = ({ sortMeasureIds = [] }: CategoryAxisInfo) => {
      const { xAxisFields, yAxisFields } = latest.current;
      const measures = [...xAxisFields, ...yAxisFields].filter((field) => sortMeasureIds.includes(field.id));
      const isActive = (field: typeof measures[number]) => Boolean(field.barSortOrder && field.barSortOrder !== 'none');
      return { measures: [...measures.filter(isActive), ...measures.filter((field) => !isActive(field))], active: measures.find(isActive) };
    };

    const orderAfterMove = (axis: CategoryAxisInfo, moved: any[], move: CategoryMove) => {
      const { queryResult, categoryOrders } = latest.current;
      const { field, values: shown } = axis;
      // Dates can only be reversed.
      if (isDateTimeField(field) || field.dateTimePart) return null;
      const rows = queryResult?.rows ?? [];
      const column = getResultColumnName(field);
      const order = categoryOrderOf(categoryOrders, field);
      const all = sortCategoriesByMeasure(
        sortedUniqueValues(rows, column, order), rows, column, sortMeasuresOf(axis).measures,
      );
      if (all.length > MANUAL_ORDER_MAX_CATEGORIES) return null;
      const keys = moveCategories({ stored: order?.values, all, shown, moved, move });
      // What the user would see: a change among hidden categories only is none.
      const shownKeys = shown.map(categoryValueKey);
      const isShown = new Set(shownKeys);
      const changes = keys.filter((key) => isShown.has(key)).some((key, index) => key !== shownKeys[index]);
      return changes ? keys : null;
    };

    const onSort: CategoryOrderActions['onSort'] = (axis, sort) => {
      const { measures, active } = sortMeasuresOf(axis);
      const measureIds = measures.map(({ id }) => id);
      recordUndoPoint();
      if (sort === 'value-asc' || sort === 'value-desc') {
        dispatch({
          type: 'SORT_CATEGORIES_BY_VALUE',
          payload: { measureIds, direction: sort === 'value-asc' ? 'asc' : 'desc' },
        });
        return;
      }
      dispatch({
        type: 'SET_CATEGORY_ORDER',
        payload: {
          fieldKey: getResultColumnName(axis.field),
          order: { ...categoryOrderOf(latest.current.categoryOrders, axis.field), mode: sort },
          measureIds: active ? measureIds : undefined,
        },
      });
    };

    return {
      sortOptions: (axis) => {
        const { measures, active } = sortMeasuresOf(axis);
        const order = categoryOrderOf(latest.current.categoryOrders, axis.field);
        const available: CategorySort[] = [
          'asc',
          'desc',
          ...(measures.length > 0 ? ['value-asc', 'value-desc'] as const : []),
          ...(order?.values ? ['manual'] as const : []),
        ];
        return {
          current: active ? (active.barSortOrder === 'asc' ? 'value-asc' : 'value-desc') : order?.mode ?? 'asc',
          available,
        };
      },
      onSort,
      canMove: (axis, values, move) => orderAfterMove(axis, values, move) !== null,
      onMove: (axis, values, move) => {
        const keys = orderAfterMove(axis, values, move);
        if (!keys) return;
        recordUndoPoint();
        dispatch({
          type: 'SET_CATEGORY_ORDER',
          payload: {
            fieldKey: getResultColumnName(axis.field),
            order: { mode: 'manual', values: keys },
            measureIds: sortMeasuresOf(axis).measures.map(({ id }) => id),
          },
        });
      },
    };
  }, [dispatch, recordUndoPoint]);
}
