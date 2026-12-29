// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useMemo } from 'react';
import { Box, TextField } from '@mui/material';
import {
  ContinuousFilterConfig,
  Field,
  FilterConfig,
  FilterMetadata,
  DiscreteValueListMode,
  DiscreteSelectionMode,
} from '../../../types';
import DiscreteFilterControl from './DiscreteFilterControl';
import DiscreteValueList from './DiscreteValueList';
import ContinuousFilterControl from './ContinuousFilterControl';
import { DateTimeRangeFilter } from '../../DateTime';
import styles from './FilterControl.module.css';
import { T } from '../../../theme/tokens';
import { getResultColumnName } from '../../../utils/fieldUtils';
import { getWindowCalcSpec, isWindowCalcAlias } from '../../../utils/windowCalcUtils';
import { resolveValueListMode } from '../../../utils/cascadingFilters';
import { filtersDatePart, filtersDates, resolveFilterType } from '../../../utils/filterType';
import { asListedDates, displayFilterValue } from '../../../utils/filterValueKey';
import { formatTimelineValue } from '../../../datetime/datetimeDisplayFormat';
import type { FilterValueListFetchOptions } from '../../../hooks/useFilterMetadata';

interface BaseFilterControlProps {
  field: Field;
  filterConfig: FilterConfig | undefined;
  filterMetadata: FilterMetadata | undefined;
  onConfigChange: (config: FilterConfig) => void;
}

/** The Filters panel: a discrete filter gets its full control with all list options. */
interface FullFilterControlProps extends BaseFilterControlProps {
  variant?: 'full';
  onRefetchValues: (
    regexPattern?: string,
    options?: FilterValueListFetchOptions,
  ) => Promise<void>;
  onValueListModeChange?: (mode: DiscreteValueListMode) => void;
  /** Stacked (union) tables a continuous filter can be limited to; omit outside a union. */
  unionTableNames?: string[];
}

/** Next to the chart: a discrete filter is a plain multi-select value list. */
interface ListFilterControlProps extends BaseFilterControlProps {
  variant: 'list';
}

type FilterControlProps = FullFilterControlProps | ListFilterControlProps;

const compactMeasureFieldSx = {
  '& .MuiInputBase-root': {
    minHeight: 0,
    height: 26,
  },
  '& .MuiInputBase-input': {
    fontSize: '0.8125rem',
    lineHeight: 1.25,
    height: 'auto',
    py: '2px',
    px: 0,
  },
  '& .MuiInput-underline:before': {
    borderBottomColor: T.inputUnderline,
  },
  '& .MuiInput-underline:hover:not(.Mui-disabled):before': {
    borderBottomColor: T.inputUnderlineHover,
  },
} as const;

/**
 * The editing control for one filter: picks the control that fits the field
 * (discrete list, numeric range, datetime range or measure min/max) and turns
 * its output into a FilterConfig. Shared by the filter chip in the Properties
 * panel and the filter cards shown next to the chart.
 */
const FilterControl: React.FC<FilterControlProps> = (props) => {
  const { field, filterConfig, filterMetadata, onConfigChange } = props;
  const discretePattern = filterConfig?.type === 'discrete' ? filterConfig.pattern : undefined;
  const discretePatternOperator = filterConfig?.type === 'discrete' ? filterConfig.patternOperator : undefined;
  const discreteInversePattern = filterConfig?.type === 'discrete' ? filterConfig.isInversePattern : undefined;

  const discreteSelectionMode: DiscreteSelectionMode = filterConfig?.type === 'discrete'
    ? filterConfig.selectionMode ?? 'include'
    : 'include';
  const discreteExcludedValues = filterConfig?.type === 'discrete' ? filterConfig.excludedValues : undefined;
  // The ticked values: the selection when including, the exclusion list when excluding.
  const listsDates = filtersDates(field);
  const discreteCheckedValues = useMemo<any[]>(() => {
    if (filterConfig?.type !== 'discrete') return [];
    const checked = discreteSelectionMode === 'exclude' ? discreteExcludedValues ?? [] : filterConfig.selectedValues;
    // Dates picked in the chart are written differently in the list.
    return listsDates && filterMetadata?.type === 'discrete'
      ? asListedDates(checked, filterMetadata.availableValues)
      : checked;
  }, [filterConfig, discreteSelectionMode, discreteExcludedValues, listsDates, filterMetadata]);
  const timelinePart = listsDates && !filtersDatePart(field) ? field.dateTimePart : undefined;
  const formatValue = useCallback(
    (value: unknown) => (timelinePart && formatTimelineValue(value, timelinePart)) || displayFilterValue(value),
    [timelinePart],
  );

  // Memoize these handlers to keep callbacks stable for child components (CheckboxItem memoization)
  const emitDiscreteSelection = useCallback((values: any[], selectionMode: DiscreteSelectionMode) => {
    // Exclude mode keeps the ticked values as the exclusion list and no selection, so a
    // value that appears later still passes. The query builders already turn an empty
    // selection with an exclusion list into NOT IN.
    if (selectionMode === 'exclude') {
      onConfigChange({
        fieldId: field.id,
        columnName: field.columnName,
        type: 'discrete',
        selectedValues: [],
        excludedValues: values,
        selectionMode: 'exclude',
        matchMode: 'selection',
        pattern: discretePattern,
        patternOperator: discretePatternOperator,
        isInversePattern: discreteInversePattern,
        dateTimePart: field.dateTimePart,
        dateTimeMode: field.dateTimeMode,
        isZoomFilter: filterConfig?.isZoomFilter,
        valueListMode: filterConfig?.type === 'discrete' ? filterConfig.valueListMode : undefined,
      });
      return;
    }

    // Compute excludedValues for query optimization (NOT IN when shorter than IN).
    // Both fields describe the column's full value universe, so they may only be
    // derived from a complete list: a Relevant (sibling-constrained) list would make
    // "all visible values selected" look like "all values selected" and drop the
    // filter, and would turn NOT IN into a pass for every value outside the list.
    let excludedValues: any[] | undefined;
    let totalAvailableCount: number | undefined;
    if (
      filterMetadata
      && filterMetadata.type === 'discrete'
      && !filterMetadata.isPartial
      && !filterMetadata.constrainedByOtherFilters
    ) {
      const available = filterMetadata.availableValues;
      totalAvailableCount = available.length;
      const selectedKeySet = new Set(values.map(v => v === null || v === undefined ? '__NULL__' : String(v)));
      const excluded = available.filter(v => !selectedKeySet.has(v === null || v === undefined ? '__NULL__' : String(v)));
      // Only store excludedValues when it would actually be shorter
      if (excluded.length > 0 && excluded.length < values.length) {
        excludedValues = excluded;
      }
    }
    onConfigChange({
      fieldId: field.id,
      columnName: field.columnName,
      type: 'discrete',
      selectedValues: values,
      matchMode: 'selection',
      pattern: discretePattern,
      patternOperator: discretePatternOperator,
      isInversePattern: discreteInversePattern,
      excludedValues,
      totalAvailableCount,
      dateTimePart: field.dateTimePart,
      dateTimeMode: field.dateTimeMode,
      isZoomFilter: filterConfig?.isZoomFilter,
      valueListMode: filterConfig?.type === 'discrete' ? filterConfig.valueListMode : undefined,
    });
  }, [
    field.id,
    field.columnName,
    field.dateTimePart,
    field.dateTimeMode,
    onConfigChange,
    filterMetadata,
    discretePattern,
    discretePatternOperator,
    discreteInversePattern,
    filterConfig,
  ]);

  const handleDiscreteChange = useCallback(
    (values: any[]) => emitDiscreteSelection(values, discreteSelectionMode),
    [emitDiscreteSelection, discreteSelectionMode],
  );

  // Switching the mode keeps the ticked values and changes what they mean.
  const handleSelectionModeChange = useCallback(
    (mode: DiscreteSelectionMode) => emitDiscreteSelection(discreteCheckedValues, mode),
    [emitDiscreteSelection, discreteCheckedValues],
  );

  const handleDiscretePatternChange = useCallback((patternConfig: {
    matchMode: 'selection' | 'pattern';
    pattern: string;
    patternOperator: 'like' | 'ilike';
    isInversePattern: boolean;
  }) => {
    onConfigChange({
      fieldId: field.id,
      columnName: field.columnName,
      type: 'discrete',
      selectedValues: filterConfig && filterConfig.type === 'discrete' ? filterConfig.selectedValues : [],
      // Remembered so toggling pattern mode does not lose an exclusion list.
      ...(discreteSelectionMode === 'exclude'
        ? { selectionMode: 'exclude' as const, excludedValues: discreteExcludedValues }
        : {}),
      matchMode: patternConfig.matchMode,
      pattern: patternConfig.pattern,
      patternOperator: patternConfig.patternOperator,
      isInversePattern: patternConfig.isInversePattern,
      dateTimePart: field.dateTimePart,
      dateTimeMode: field.dateTimeMode,
      isZoomFilter: filterConfig?.isZoomFilter,
      valueListMode: filterConfig?.type === 'discrete' ? filterConfig.valueListMode : undefined,
    });
  }, [
    field.id,
    field.columnName,
    field.dateTimePart,
    field.dateTimeMode,
    onConfigChange,
    filterConfig,
    discreteSelectionMode,
    discreteExcludedValues,
  ]);

  const updateContinuous = useCallback((changes: Partial<ContinuousFilterConfig>) => {
    const current = filterConfig?.type === 'continuous' ? filterConfig : undefined;
    onConfigChange({
      fieldId: field.id,
      columnName: field.columnName,
      type: 'continuous',
      min: current?.min ?? null,
      max: current?.max ?? null,
      adaptToRange: current?.adaptToRange,
      includeNulls: current?.includeNulls,
      unionTables: current?.unionTables,
      isZoomFilter: filterConfig?.isZoomFilter,
      ...changes,
    });
  }, [field.id, field.columnName, onConfigChange, filterConfig]);

  const handleContinuousChange = useCallback((
    newMin: number | null,
    newMax: number | null,
    adaptToRange: boolean,
  ) => {
    updateContinuous({ min: newMin, max: newMax, adaptToRange });
  }, [updateContinuous]);

  // Unset rather than false, so switching it back off restores the original config.
  const handleIncludeNullsChange = useCallback((includeNulls: boolean) => {
    updateContinuous({ includeNulls: includeNulls || undefined });
  }, [updateContinuous]);

  const handleUnionTablesChange = useCallback((unionTables: string[] | undefined) => {
    updateContinuous({ unionTables });
  }, [updateContinuous]);

  const handleMeasureChange = useCallback((newMin: number | null, newMax: number | null) => {
    onConfigChange({
      fieldId: field.id,
      columnName: getResultColumnName(field),
      type: 'measure',
      min: newMin,
      max: newMax,
    });
  }, [field, onConfigChange]);

  const handleDateTimeChange = useCallback((
    startDate: string | null,
    endDate: string | null,
    preset?: string,
  ) => {
    onConfigChange({
      fieldId: field.id,
      columnName: field.columnName,
      type: 'datetime',
      startDate,
      endDate,
      // Kept so relative ranges ('Last 7 Days') are recalculated on load
      // instead of restoring the dates they resolved to when saved.
      preset,
      dateTimePart: field.dateTimePart,
      dateTimeMode: field.dateTimeMode,
      isZoomFilter: filterConfig?.isZoomFilter,
    });
  }, [field.id, field.columnName, field.dateTimePart, field.dateTimeMode, onConfigChange, filterConfig?.isZoomFilter]);

  const filterType = resolveFilterType(field, filterConfig);

  // Measure filters don't need metadata (no API fetch)
  if (filterType === 'measure') {
    const windowCalc = getWindowCalcSpec(field.windowCalc);
    if (windowCalc) {
      return (
        <div className={styles.note}>
          Not applied: filters run before the table calculation, so they can&apos;t use the result
          of {windowCalc.label}. To filter the value before the calculation, set Table Calculation
          to None in the menu of this chip in the Filters panel.
        </div>
      );
    }

    // A range set while the field had a table calculation is not applied (see
    // convertFilterConfigsToFilters), so it must not show as if it were.
    const range = filterConfig?.type === 'measure' && !isWindowCalcAlias(filterConfig.columnName)
      ? filterConfig
      : undefined;
    const min = range?.min ?? null;
    const max = range?.max ?? null;

    return (
      <Box className={styles.measureFilter} title="Filter aggregated values (HAVING)">
        <Box className={styles.measureInputGroup}>
          <Box component="label" className={styles.measureRowLabel}>
            Min
          </Box>
          <TextField
            aria-label="Min value"
            type="number"
            size="small"
            variant="standard"
            value={min ?? ''}
            onChange={(e) => {
              const v = e.target.value === '' ? null : Number(e.target.value);
              handleMeasureChange(Number.isNaN(v as number) ? null : v, max);
            }}
            inputProps={{ step: 'any' }}
            className={styles.measureInput}
            sx={compactMeasureFieldSx}
          />
        </Box>
        <Box className={styles.measureInputGroup}>
          <Box component="label" className={styles.measureRowLabel}>
            Max
          </Box>
          <TextField
            aria-label="Max value"
            type="number"
            size="small"
            variant="standard"
            value={max ?? ''}
            onChange={(e) => {
              const v = e.target.value === '' ? null : Number(e.target.value);
              handleMeasureChange(min, Number.isNaN(v as number) ? null : v);
            }}
            inputProps={{ step: 'any' }}
            className={styles.measureInput}
            sx={compactMeasureFieldSx}
          />
        </Box>
      </Box>
    );
  }

  if (!filterMetadata) {
    return <div className={styles.loading}>Loading...</div>;
  }

  if (filterType === 'discrete' && filterMetadata.type === 'discrete') {
    const selectedValues = discreteCheckedValues;

    if (props.variant === 'list') {
      // A pattern cannot be shown as ticked values, and ticking one would
      // replace the pattern, so the list gives way to a pointer to the panel.
      if (filterConfig && filterConfig.type === 'discrete' && filterConfig.matchMode === 'pattern') {
        const pattern = filterConfig.pattern?.trim();
        return (
          <div className={styles.note}>
            Filtered by a pattern{pattern ? `: ${pattern}` : ''}. Change it in the Filters panel.
          </div>
        );
      }
      return (
        <DiscreteValueList
          metadata={filterMetadata}
          selectedValues={selectedValues}
          formatValue={formatValue}
          onChange={handleDiscreteChange}
        />
      );
    }

    return (
      <DiscreteFilterControl
        metadata={filterMetadata}
        selectedValues={selectedValues}
        formatValue={formatValue}
        matchMode={filterConfig && filterConfig.type === 'discrete' ? filterConfig.matchMode : 'selection'}
        pattern={filterConfig && filterConfig.type === 'discrete' ? filterConfig.pattern : ''}
        patternOperator={filterConfig && filterConfig.type === 'discrete' ? filterConfig.patternOperator : 'like'}
        isInversePattern={filterConfig && filterConfig.type === 'discrete' ? filterConfig.isInversePattern : false}
        valueListMode={resolveValueListMode(filterConfig)}
        selectionMode={discreteSelectionMode}
        onSelectionModeChange={handleSelectionModeChange}
        onChange={handleDiscreteChange}
        // Databases cannot compare a date with a LIKE pattern. Periods of a timeline are compared as text.
        onPatternChange={listsDates && !timelinePart ? undefined : handleDiscretePatternChange}
        onValueListModeChange={props.onValueListModeChange}
        onRefetchValues={props.onRefetchValues}
      />
    );
  }

  if (filterType === 'continuous' && filterMetadata.type === 'continuous') {
    const min = filterConfig && filterConfig.type === 'continuous' ? filterConfig.min : null;
    const max = filterConfig && filterConfig.type === 'continuous' ? filterConfig.max : null;

    return (
      <ContinuousFilterControl
        metadata={filterMetadata}
        min={min}
        max={max}
        adaptToRange={filterConfig && filterConfig.type === 'continuous' ? filterConfig.adaptToRange : undefined}
        includeNulls={filterConfig?.type === 'continuous' && filterConfig.includeNulls === true}
        onChange={handleContinuousChange}
        onIncludeNullsChange={handleIncludeNullsChange}
        unionTableNames={props.variant === 'list' ? undefined : props.unionTableNames}
        unionTables={filterConfig?.type === 'continuous' ? filterConfig.unionTables : undefined}
        onUnionTablesChange={handleUnionTablesChange}
      />
    );
  }

  if (filterType === 'datetime' && filterMetadata.type === 'datetime') {
    const startDateTime = filterConfig && filterConfig.type === 'datetime' ? filterConfig.startDate : null;
    const endDateTime = filterConfig && filterConfig.type === 'datetime' ? filterConfig.endDate : null;
    const preset = filterConfig && filterConfig.type === 'datetime' ? filterConfig.preset : undefined;

    return (
      <DateTimeRangeFilter
        metadata={filterMetadata}
        startDateTime={startDateTime}
        endDateTime={endDateTime}
        dateTimePart={field.dateTimePart}
        preset={preset}
        onChange={handleDateTimeChange}
      />
    );
  }

  return null;
};

export default FilterControl;
