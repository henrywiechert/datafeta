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
import { categoryValueKey } from '../observable-plot-generator/utils/categoryColors';
import { filtersWholeDates } from './filterType';
import { dateFilterValueKey, toFilterValues } from './filterValueKey';

// Re-export for convenience so callers don't need an extra import
export type Dispatch = React.Dispatch<VisualizationAction>;

/**
 * The range or values a zoom brush (or zoom-out) selects on one axis.
 * `measure` is a range of an aggregated measure: it filters the aggregate, not the rows.
 */
export type ZoomSelection =
  | { type: 'discrete'; selectedValues: any[] }
  | { type: 'continuous'; min: number; max: number }
  | { type: 'measure'; min: number; max: number }
  | { type: 'datetime'; startDate: string; endDate: string };

/**
 * Zoom filter config for a selection; datetime ranges carry no date part.
 * `columnName` is what the filter compares, see zoomFilterColumn().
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
        selectedValues: toFilterValues(selection.selectedValues),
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
    case 'measure':
      return { fieldId, columnName, type: 'measure', min: selection.min, max: selection.max, isZoomFilter: true };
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
 * What a zoom filter on `field` compares: the alias of the aggregate for a
 * range of a measure (so SUM(x) and AVG(x) get a zoom filter each), else the column.
 */
export function zoomFilterColumn(field: Field, selection: ZoomSelection): string {
  return selection.type === 'measure' ? getResultColumnName(field) : field.columnName;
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
export function filtersAggregate(field: Field): boolean {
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

/** What the user does with values picked in the chart, a legend or the table. */
export type CategoryFilterAction = 'keep' | 'exclude';

/** Filtering by the categories selected on an axis. */
export interface CategoryFilterActions {
  onFilter: (action: CategoryFilterAction, field: Field, values: any[]) => void;
  canExclude: (field: Field, values: any[]) => boolean;
}

/**
 * The values of `column` behind the categories picked on an axis or in a legend.
 * Charts draw timestamps of the same millisecond as one category, so it can
 * stand for several values.
 */
export function valuesOfCategories(picked: any[], rows: any[] | undefined, column: string): any[] {
  if (!rows || !picked.some((value) => value instanceof Date)) return picked;
  const keys = new Set(picked.map(categoryValueKey));
  return unionValues(
    picked,
    rows.map((row) => row[column]).filter((value) => value instanceof Date && keys.has(categoryValueKey(value))),
    dateFilterValueKey,
  );
}

/** Whether a discrete filter currently lets every value through (mirrors the query builder). */
function passesEverything(config: DiscreteFilterConfig): boolean {
  if (config.matchMode === 'pattern') return !config.pattern?.trim();
  if (config.excludedValues?.length) return false;
  const selectedCount = config.selectedValues.length;
  return selectedCount === 0 || selectedCount === config.totalAvailableCount;
}

/** `values` followed by those of `added` it does not contain yet; undefined counts as NULL. */
function unionValues(values: any[], added: any[], keyOf = categoryValueKey): any[] {
  const byKey = new Map<string, any>();
  for (const value of [...values, ...added]) {
    const key = keyOf(value);
    if (!byKey.has(key)) byKey.set(key, value ?? null);
  }
  return Array.from(byKey.values());
}

function withoutValues(values: any[], removed: any[], keyOf = categoryValueKey): any[] {
  const removedKeys = new Set(removed.map(keyOf));
  return values.filter((value) => !removedKeys.has(keyOf(value)));
}

/**
 * Discrete filter config for "Keep only" / "Exclude" on `pickedValues`.
 *
 * Keep replaces whatever the filter held by a selection. Exclude stores an
 * exclusion list, so values that appear later are still shown, unless
 * `existing` is a selection: then the values are taken out of it.
 *
 * A filter cannot hold a pattern and a list at once. Excluding from a pattern
 * filter therefore selects the rest of `visibleValues`, if the caller knows them.
 *
 * Returns null when Exclude would leave a selection without values: the query
 * builders read an empty selection as "no filter", which would bring all values back.
 */
export function buildCategoryFilterConfig(
  target: Pick<Field, 'id' | 'columnName' | 'dateTimePart' | 'dateTimeMode'> & Partial<Pick<Field, 'dataType'>>,
  action: CategoryFilterAction,
  pickedValues: any[],
  existing?: DiscreteFilterConfig,
  visibleValues?: any[],
): DiscreteFilterConfig | null {
  const values = toFilterValues(pickedValues);
  // `existing` may hold dates as text, from the filter panel or a saved sheet.
  const keyOf = filtersWholeDates(target) ? dateFilterValueKey : categoryValueKey;
  const base = {
    fieldId: target.id,
    columnName: target.columnName,
    type: 'discrete' as const,
    matchMode: 'selection' as const,
    dateTimePart: target.dateTimePart,
    dateTimeMode: target.dateTimeMode,
    valueListMode: existing?.valueListMode,
  };
  const selection = (selectedValues: any[]): DiscreteFilterConfig | null =>
    selectedValues.length > 0 ? { ...base, selectedValues } : null;

  if (action === 'keep') return selection(unionValues(values, [], keyOf));

  const restricts = existing !== undefined && !passesEverything(existing);
  if (restricts && existing.matchMode === 'pattern') {
    if (visibleValues) return selection(withoutValues(toFilterValues(visibleValues), values, keyOf));
  } else if (restricts && existing.selectionMode !== 'exclude' && existing.selectedValues.length > 0) {
    const remaining = selection(withoutValues(existing.selectedValues, values, keyOf));
    return remaining && {
      ...remaining,
      // The filter panel stores the unticked values too, for a shorter NOT IN query.
      excludedValues: existing.excludedValues?.length
        ? unionValues(existing.excludedValues, values, keyOf)
        : undefined,
      totalAvailableCount: existing.totalAvailableCount,
    };
  }

  const alreadyExcluded = existing && existing.matchMode !== 'pattern' ? existing.excludedValues ?? [] : [];
  return {
    ...base,
    selectedValues: [],
    excludedValues: unionValues(alreadyExcluded, values, keyOf),
    selectionMode: 'exclude',
  };
}

/** "Keep only" / "Exclude" on the sheet's filter for `sourceField`. */
export interface CategoryFilterRequest {
  sourceField: Field;
  action: CategoryFilterAction;
  values: any[];
  visibleValues?: any[];
  /** Date mode of the filter when `values` were converted for it; default: that of the field. */
  dateTimeMode?: Field['dateTimeMode'];
  filterFields: Field[];
  filterConfigurations: Record<string, FilterConfig>;
}

/** The filter field and config the request leads to, or null if it cannot be applied. */
function resolveCategoryFilterRequest(request: CategoryFilterRequest) {
  const { sourceField, action, values, visibleValues, filterFields, filterConfigurations } = request;
  const existingField = findDiscreteFilterFor(sourceField, filterFields, filterConfigurations);
  const dateTimeMode = request.dateTimeMode ?? (existingField ?? sourceField).dateTimeMode;
  const target: Field = existingField
    ?? { ...sourceField, id: uuidv4(), flavour: 'discrete', dateTimeMode, binWidth: undefined };
  const config = buildCategoryFilterConfig(
    { ...target, dateTimeMode },
    action,
    values,
    existingField && (filterConfigurations[existingField.id] as DiscreteFilterConfig),
    visibleValues,
  );
  return config && { target, config, isNew: !existingField };
}

/** False if Exclude would take the last value out of a selection (see `buildCategoryFilterConfig`). */
export function canApplyCategoryFilterAction(request: CategoryFilterRequest): boolean {
  return resolveCategoryFilterRequest(request) !== null;
}

/**
 * Apply a request: add the filter if there is none, and re-run the query.
 *
 * A new filter gets its config before its metadata arrives, so that the
 * auto-init of `useFilterMetadata` does not overwrite it.
 *
 * `beforeChange` runs only if something changes (e.g. to record an undo point).
 */
export function applyCategoryFilterAction(
  request: CategoryFilterRequest & { dispatch: Dispatch; beforeChange?: () => void },
): void {
  const resolved = resolveCategoryFilterRequest(request);
  if (!resolved) return;
  const { target, config, isNew } = resolved;
  const { filterFields, dispatch, beforeChange } = request;

  beforeChange?.();
  if (isNew) {
    dispatch({ type: 'SET_FILTER_FIELDS', payload: [...filterFields, target] });
  }
  dispatch({ type: 'SET_FILTER_CONFIGURATION', payload: { fieldId: target.id, config } });
  dispatch({ type: 'APPLY_FILTERS' });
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
    selectedValues: toFilterValues(newSelectedValues),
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

/** The filter a zoom on `columnName` wrote, if there is one. */
export function findZoomFilter(
  configs: Record<string, FilterConfig>,
  columnName: string,
): { fieldId: string; config: FilterConfig } | null {
  for (const [fieldId, config] of Object.entries(configs)) {
    if (config.columnName === columnName && config.isZoomFilter) return { fieldId, config };
  }
  return null;
}

/**
 * Zoom on several fields in one step: their zoom filters are added or narrowed
 * together, so the chart queries once.
 */
export function applyZoomFilters(
  zooms: Array<{ field: Field; selection: ZoomSelection }>,
  currentFilterFields: Field[],
  appliedConfigurations: Record<string, FilterConfig>,
  dispatch: Dispatch,
): void {
  const filters = zooms.map(({ field, selection }) => {
    const columnName = zoomFilterColumn(field, selection);
    const existing = findZoomFilter(appliedConfigurations, columnName);
    const fieldId = existing?.fieldId ?? uuidv4();
    const flavour: Field['flavour'] = selection.type === 'discrete' ? 'discrete' : 'continuous';
    return {
      added: existing ? null : { ...field, id: fieldId, flavour },
      fieldId,
      config: buildZoomFilterConfig(
        fieldId, columnName, selection, field.dateTimePart, field.dateTimeMode, existing?.config,
      ),
    };
  });
  const added = filters.flatMap((filter) => filter.added ?? []);
  if (added.length > 0) dispatch({ type: 'SET_FILTER_FIELDS', payload: [...currentFilterFields, ...added] });
  filters.forEach(({ fieldId, config }) => dispatch({ type: 'SET_FILTER_CONFIGURATION', payload: { fieldId, config } }));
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
