// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Shared filter action utilities.
 *
 * Extracted so that both drag-and-drop (useDragDrop) and the legend-to-filter
 * bridge (ChartArea) can create / update discrete filters through a single
 * code path — avoiding logic duplication and keeping one source of truth.
 */

import { v4 as uuidv4 } from 'uuid';
import {
  Field,
  FilterConfig,
  DiscreteFilterConfig,
  ContinuousFilterConfig,
  MeasureFilterConfig,
  TooltipRangeAction,
} from '../types';
import { VisualizationAction } from '../contexts/VisualizationContext';
import { getResultColumnName } from './fieldUtils';

// Re-export for convenience so callers don't need an extra import
export type Dispatch = React.Dispatch<VisualizationAction>;

/** The range or values a zoom brush (or zoom-out) selects on one axis. */
export type ZoomSelection =
  | { type: 'discrete'; selectedValues: any[] }
  | { type: 'continuous'; min: number; max: number }
  | { type: 'datetime'; startDate: string; endDate: string };

/**
 * Zoom filter config for a selection; datetime ranges carry no date part.
 * `previous` is the filter being re-zoomed: a new range replaces its bounds
 * but keeps what the user set on the filter itself (Keep NULL, table choice).
 */
export function buildZoomFilterConfig(
  fieldId: string,
  columnName: string,
  selection: ZoomSelection,
  dateTimePart?: Field['dateTimePart'],
  dateTimeMode?: Field['dateTimeMode'],
  previous?: FilterConfig,
): FilterConfig {
  switch (selection.type) {
    case 'discrete':
      return {
        fieldId,
        columnName,
        type: 'discrete',
        selectedValues: selection.selectedValues,
        matchMode: 'selection',
        isZoomFilter: true,
        dateTimePart,
        dateTimeMode,
      };
    case 'continuous':
      return {
        fieldId,
        columnName,
        type: 'continuous',
        min: selection.min,
        max: selection.max,
        isZoomFilter: true,
        dateTimePart,
        dateTimeMode,
        ...(previous?.type === 'continuous' && {
          includeNulls: previous.includeNulls,
          unionTables: previous.unionTables,
        }),
      };
    case 'datetime':
      return {
        fieldId,
        columnName,
        type: 'datetime',
        startDate: selection.startDate,
        endDate: selection.endDate,
        isZoomFilter: true,
      };
  }
}

/**
 * Find the discrete filter that a keep/exclude action on `sourceField` should
 * update, or undefined when a new filter must be added.
 *
 * One column can sit on the filter shelf several times with different datetime
 * parts (e.g. month and weekday of the same timestamp), so the part must match.
 * A source without a part carries the full value, which converts into any part,
 * so it falls back to the first discrete filter on the column.
 */
export function findDiscreteFilterFor(
  sourceField: Field,
  filterFields: Field[],
  filterConfigurations: Record<string, FilterConfig>,
): Field | undefined {
  const candidates = filterFields.filter(
    (f) =>
      f.columnName === sourceField.columnName &&
      filterConfigurations[f.id]?.type === 'discrete',
  );
  const samePart = candidates.find((f) => f.dateTimePart === sourceField.dateTimePart);
  if (samePart || sourceField.dateTimePart) return samePart;
  return candidates[0];
}

/** An aggregated measure filters its aggregate (HAVING), anything else its rows. */
function filtersAggregate(field: Field): boolean {
  return field.type === 'measure' && !!field.aggregation;
}

/**
 * Find the range filter that a tooltip comparison on `sourceField` should
 * update, or undefined when a new filter must be added. An aggregated measure
 * matches a measure filter on its alias, anything else a continuous filter on
 * its column.
 */
export function findRangeFilterFor(
  sourceField: Field,
  filterFields: Field[],
  filterConfigurations: Record<string, FilterConfig>,
): Field | undefined {
  if (filtersAggregate(sourceField)) {
    const alias = getResultColumnName(sourceField);
    return filterFields.find((f) => {
      const config = filterConfigurations[f.id];
      return config?.type === 'measure' && config.columnName === alias;
    });
  }
  return filterFields.find(
    (f) => f.columnName === sourceField.columnName && filterConfigurations[f.id]?.type === 'continuous',
  );
}

/**
 * Range filter config for a tooltip comparison. `lte` and `gte` move one bound
 * and keep the other, so two clicks build a range; `eq` sets both. Whatever
 * else the user set on `existing` (Keep NULL, table choice) is kept.
 */
export function buildRangeFilterConfig(
  fieldId: string,
  sourceField: Field,
  action: TooltipRangeAction,
  value: number,
  existing: ContinuousFilterConfig | MeasureFilterConfig | undefined,
): ContinuousFilterConfig | MeasureFilterConfig {
  const min = action === 'lte' ? existing?.min ?? null : value;
  const max = action === 'gte' ? existing?.max ?? null : value;
  if (filtersAggregate(sourceField)) {
    return {
      ...existing,
      fieldId,
      columnName: getResultColumnName(sourceField),
      type: 'measure',
      min,
      max,
    };
  }
  return {
    ...existing,
    fieldId,
    columnName: sourceField.columnName,
    type: 'continuous',
    min,
    max,
  };
}

/**
 * Create a new discrete filter field from an existing Field (e.g. the color
 * field) and immediately configure + apply it.
 *
 * The config is pre-seeded *before* metadata arrives so that
 * `useFilterMetadata`'s auto-init guard (`if (!filterConfigurations[field.id])`)
 * is satisfied and does not overwrite our selection.
 *
 * @returns The newly created filter Field (with its new id)
 */
export function addFieldAsDiscreteFilter(
  sourceField: Field,
  selectedValues: any[],
  currentFilterFields: Field[],
  dispatch: Dispatch,
): Field {
  // Clone the source field with a fresh ID, force discrete flavour
  const filterField: Field = {
    ...sourceField,
    id: uuidv4(),
    flavour: 'discrete',
  };

  // 1. Append to the filter field list
  dispatch({
    type: 'SET_FILTER_FIELDS',
    payload: [...currentFilterFields, filterField],
  });

  // 2. Pre-seed the filter configuration
  const config: DiscreteFilterConfig = {
    fieldId: filterField.id,
    columnName: filterField.columnName,
    type: 'discrete',
    selectedValues,
    matchMode: 'selection',
    dateTimePart: filterField.dateTimePart,
    dateTimeMode: filterField.dateTimeMode,
  };

  dispatch({
    type: 'SET_FILTER_CONFIGURATION',
    payload: { fieldId: filterField.id, config },
  });

  // 3. Auto-apply so the query re-executes immediately
  dispatch({ type: 'APPLY_FILTERS' });

  return filterField;
}

/**
 * Update an existing discrete filter's selected values and auto-apply.
 */
export function updateExistingDiscreteFilter(
  existingFilterFieldId: string,
  columnName: string,
  newSelectedValues: any[],
  dispatch: Dispatch,
  dateTimePart?: Field['dateTimePart'],
  dateTimeMode?: Field['dateTimeMode'],
): void {
  const config: DiscreteFilterConfig = {
    fieldId: existingFilterFieldId,
    columnName,
    type: 'discrete',
    selectedValues: newSelectedValues,
    matchMode: 'selection',
    dateTimePart,
    dateTimeMode,
  };

  dispatch({
    type: 'SET_FILTER_CONFIGURATION',
    payload: { fieldId: existingFilterFieldId, config },
  });

  dispatch({ type: 'APPLY_FILTERS' });
}

/**
 * Create a new continuous (min/max) filter from an axis field and immediately
 * configure + apply it. Used by the chart zoom brush.
 *
 * @returns The newly created filter Field (with its new id)
 */
export function addFieldAsContinuousFilter(
  sourceField: Field,
  min: number,
  max: number,
  currentFilterFields: Field[],
  dispatch: Dispatch,
): Field {
  const filterField: Field = {
    ...sourceField,
    id: uuidv4(),
    flavour: 'continuous',
  };

  dispatch({
    type: 'SET_FILTER_FIELDS',
    payload: [...currentFilterFields, filterField],
  });

  const config = buildZoomFilterConfig(
    filterField.id,
    filterField.columnName,
    { type: 'continuous', min, max },
    sourceField.dateTimePart,
    sourceField.dateTimeMode,
  );

  dispatch({
    type: 'SET_FILTER_CONFIGURATION',
    payload: { fieldId: filterField.id, config },
  });

  dispatch({ type: 'APPLY_FILTERS' });

  return filterField;
}

/**
 * Update an existing continuous filter's range and auto-apply.
 * Used by the chart zoom brush when narrowing an existing zoom, or by zoom-out.
 * `previous` is the filter's current config; see buildZoomFilterConfig.
 */
export function updateExistingContinuousFilter(
  existingFilterFieldId: string,
  columnName: string,
  min: number,
  max: number,
  dispatch: Dispatch,
  dateTimePart?: Field['dateTimePart'],
  dateTimeMode?: Field['dateTimeMode'],
  previous?: FilterConfig,
): void {
  const config = buildZoomFilterConfig(
    existingFilterFieldId,
    columnName,
    { type: 'continuous', min, max },
    dateTimePart,
    dateTimeMode,
    previous,
  );

  dispatch({
    type: 'SET_FILTER_CONFIGURATION',
    payload: { fieldId: existingFilterFieldId, config },
  });

  dispatch({ type: 'APPLY_FILTERS' });
}

/**
 * Create a new discrete zoom filter from an axis field (band/categorical axis)
 * and immediately configure + apply it. Used by the chart zoom brush.
 *
 * @returns The newly created filter Field (with its new id)
 */
export function addFieldAsDiscreteZoomFilter(
  sourceField: Field,
  selectedValues: any[],
  currentFilterFields: Field[],
  dispatch: Dispatch,
): Field {
  const filterField: Field = {
    ...sourceField,
    id: uuidv4(),
    flavour: 'discrete',
  };

  dispatch({
    type: 'SET_FILTER_FIELDS',
    payload: [...currentFilterFields, filterField],
  });

  const config = buildZoomFilterConfig(
    filterField.id,
    filterField.columnName,
    { type: 'discrete', selectedValues },
    sourceField.dateTimePart,
    sourceField.dateTimeMode,
  );

  dispatch({
    type: 'SET_FILTER_CONFIGURATION',
    payload: { fieldId: filterField.id, config },
  });

  dispatch({ type: 'APPLY_FILTERS' });

  return filterField;
}

/**
 * Create a new DateTime zoom filter from an axis field and immediately
 * configure + apply it. Used by the chart zoom brush for temporal axes.
 *
 * @returns The newly created filter Field (with its new id)
 */
export function addFieldAsDateTimeZoomFilter(
  sourceField: Field,
  startDate: string,
  endDate: string,
  currentFilterFields: Field[],
  dispatch: Dispatch,
): Field {
  const filterField: Field = {
    ...sourceField,
    id: uuidv4(),
    flavour: 'continuous',
  };

  dispatch({
    type: 'SET_FILTER_FIELDS',
    payload: [...currentFilterFields, filterField],
  });

  const config = buildZoomFilterConfig(
    filterField.id,
    filterField.columnName,
    { type: 'datetime', startDate, endDate },
  );

  dispatch({
    type: 'SET_FILTER_CONFIGURATION',
    payload: { fieldId: filterField.id, config },
  });

  dispatch({ type: 'APPLY_FILTERS' });

  return filterField;
}

/**
 * Update an existing DateTime filter's date range and auto-apply.
 * Used by the chart zoom brush when narrowing an existing zoom, or by zoom-out.
 */
export function updateExistingDateTimeFilter(
  existingFilterFieldId: string,
  columnName: string,
  startDate: string,
  endDate: string,
  dispatch: Dispatch,
): void {
  const config = buildZoomFilterConfig(
    existingFilterFieldId,
    columnName,
    { type: 'datetime', startDate, endDate },
  );

  dispatch({
    type: 'SET_FILTER_CONFIGURATION',
    payload: { fieldId: existingFilterFieldId, config },
  });

  dispatch({ type: 'APPLY_FILTERS' });
}
