// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useFilterActions – handles legend-filter and tooltip-filter interactions.
 *
 * Encapsulates:
 *  • Legend "Keep only" / "Exclude" from discrete colour legend
 *  • Tooltip-initiated keep / exclude (with datetime-part normalisation)
 *  • Tooltip-initiated ≤ / = / ≥ on continuous fields and aggregated measures
 *  • The same tooltip actions written to the session (global) filter store
 *  • Injection of the tooltip callback into the chart grid
 */

import { useCallback, useMemo, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useDataSourceSessionFilters } from '../../../../contexts/DataSourceContext';
import { captureSessionFilterUndo } from '../../../../contexts/sessionFilterUndo';
import { useVisualizationContext } from '../../../../contexts/VisualizationContext';
import { useRecordUndoPoint } from '../../../../hooks/useRecordUndoPoint';
import { toDatePartInteger } from '../utils/dateTimeConversion';
import {
  applyCategoryFilterAction,
  buildCategoryFilterConfig,
  buildRangeFilterConfig,
  findDiscreteFilterFor,
  findRangeFilterFor,
} from '../../../../utils/filterActions';
import { getResultColumnName } from '../../../../utils/fieldUtils';
import type {
  ContinuousFilterConfig,
  DateTimePart,
  DiscreteFilterConfig,
  Field,
  FilterScope,
  MeasureFilterConfig,
  TooltipField,
  TooltipFilterAction,
  TooltipRangeAction,
  VirtualColumnDefinition,
} from '../../../../types';
import type { LegendFilterAction } from '../../Legend/LegendPanel';
import type { GridResultModel } from '../../../../observable-plot-generator/gridModel';

function distinctNormalised(
  rows: any[] | undefined,
  columnName: string,
  normalise: (value: any) => any,
): any[] {
  if (!rows) return [];
  return Array.from(new Set(rows.map((row) => normalise(row[columnName]))));
}

interface UseFilterActionsProps {
  /** Chart grid produced by useChartGeneration – used for tooltip callback injection. */
  grid: GridResultModel | null;
  /**
   * Virtual columns whose value is a URL. Injected into each cell's tooltip
   * config so a pinned tooltip can render them as links.
   */
  virtualColumns?: VirtualColumnDefinition[];
}

export function useFilterActions({
  grid,
  virtualColumns,
}: UseFilterActionsProps) {
  const { state, dispatch } = useVisualizationContext();
  const { colorField, filterFields, filterConfigurations, queryResult, shapeField, lineStyleField, sizeField } = state;
  const {
    sessionFilterFields,
    sessionFilterConfigurations,
    sessionAppliedFilterConfigurations,
    addSessionFilterField,
    setAndApplySessionFilterConfiguration,
  } = useDataSourceSessionFilters();
  const recordUndoPoint = useRecordUndoPoint();

  // Names of virtual columns whose value is a URL.
  // Joined into a string first so the identity only changes when the set of
  // link columns actually changes — this value feeds the grid rebuild below,
  // and an unstable identity would redraw every chart on each render.
  const linkColumnsKey = useMemo(
    () =>
      (virtualColumns ?? [])
        .filter(vc => vc.link)
        .map(vc => vc.name)
        .sort()
        .join('\u0000'),
    [virtualColumns],
  );
  const linkColumns = useMemo(
    () => (linkColumnsKey ? linkColumnsKey.split('\u0000') : []),
    [linkColumnsKey],
  );

  // `handleTooltipFilterAction` is injected into every plot cell's options below, so a
  // new identity rebuilds the grid and makes Observable Plot redraw the SVG. Its inputs
  // change on every draft filter edit, so they are read through a ref to keep the
  // callbacks stable.
  const latest = useRef({ filterFields, filterConfigurations, queryResult });
  latest.current = { filterFields, filterConfigurations, queryResult };

  // Session fields change when a global filter is edited. Reading them through a ref
  // keeps this callback's identity stable, so the chart grid is not rebuilt.
  const sessionLatest = useRef({
    sessionFilterFields,
    sessionFilterConfigurations,
    sessionAppliedFilterConfigurations,
    addSessionFilterField,
    setAndApplySessionFilterConfiguration,
  });
  sessionLatest.current = {
    sessionFilterFields,
    sessionFilterConfigurations,
    sessionAppliedFilterConfigurations,
    addSessionFilterField,
    setAndApplySessionFilterConfiguration,
  };

  const applyDiscreteLegendFilterAction = useCallback(
    (field: Field | null, action: LegendFilterAction, values: any[], allDomainValues: any[]) => {
      if (!field) return;

      const { filterFields, filterConfigurations } = latest.current;
      applyCategoryFilterAction({
        sourceField: field,
        action,
        values,
        visibleValues: allDomainValues,
        filterFields,
        filterConfigurations,
        dispatch,
        beforeChange: () => recordUndoPoint(),
      });
    },
    [dispatch, recordUndoPoint],
  );

  // ── Legend → Filter bridge ───────────────────────────────────────────
  const handleLegendFilterAction = useCallback(
    (action: LegendFilterAction, values: any[], allDomainValues: any[]) => {
      applyDiscreteLegendFilterAction(colorField, action, values, allDomainValues);
    },
    [applyDiscreteLegendFilterAction, colorField],
  );

  // ── Shape Legend → Filter bridge ─────────────────────────────────────
  const handleShapeLegendFilterAction = useCallback(
    (action: LegendFilterAction, values: any[], allDomainValues: any[]) => {
      applyDiscreteLegendFilterAction(shapeField, action, values, allDomainValues);
    },
    [applyDiscreteLegendFilterAction, shapeField],
  );

  // ── Line Style Legend → Filter bridge ────────────────────────────────
  const handleLineStyleLegendFilterAction = useCallback(
    (action: LegendFilterAction, values: any[], allDomainValues: any[]) => {
      applyDiscreteLegendFilterAction(lineStyleField, action, values, allDomainValues);
    },
    [applyDiscreteLegendFilterAction, lineStyleField],
  );

  // ── Size Legend → Filter bridge ──────────────────────────────────────
  const handleSizeLegendFilterAction = useCallback(
    (action: LegendFilterAction, values: any[], allDomainValues: any[]) => {
      applyDiscreteLegendFilterAction(sizeField, action, values, allDomainValues);
    },
    [applyDiscreteLegendFilterAction, sizeField],
  );

  // ── Tooltip comparison → range filter ────────────────────────────────
  const applyTooltipRangeAction = useCallback(
    (action: TooltipRangeAction, sourceField: Field, value: number, scope: FilterScope) => {
      const { filterFields, filterConfigurations } = latest.current;
      const sheetMatch = findRangeFilterFor(sourceField, filterFields, filterConfigurations);

      if (scope === 'session') {
        const {
          sessionFilterFields: sessionFields,
          sessionFilterConfigurations: sessionConfigs,
          sessionAppliedFilterConfigurations: sessionApplied,
          addSessionFilterField: addSessionField,
          setAndApplySessionFilterConfiguration: applySessionConfig,
        } = sessionLatest.current;

        const sessionMatch = findRangeFilterFor(sourceField, sessionFields, sessionConfigs);
        const fieldId = sessionMatch?.id ?? uuidv4();
        recordUndoPoint(captureSessionFilterUndo(fieldId, sessionFields, sessionApplied, sessionConfigs));
        if (!sessionMatch) addSessionField({ ...sourceField, id: fieldId, flavour: 'continuous' });
        const existing = sessionMatch
          ? sessionConfigs[sessionMatch.id] as ContinuousFilterConfig | MeasureFilterConfig
          : undefined;
        applySessionConfig(fieldId, {
          ...buildRangeFilterConfig(fieldId, sourceField, action, value, existing),
          scope: 'session',
        });

        // The sheet's own range filter on the column would AND with the global one.
        // Removing it re-queries the sheet; otherwise nothing else would.
        if (sheetMatch) {
          dispatch({
            type: 'SET_FILTER_FIELDS',
            payload: filterFields.filter((candidate) => candidate.id !== sheetMatch.id),
          });
          dispatch({ type: 'REMOVE_FILTER_CONFIGURATION', payload: sheetMatch.id });
        } else {
          dispatch({ type: 'FORCE_QUERY_REFRESH' });
        }
        return;
      }

      recordUndoPoint();
      const fieldId = sheetMatch?.id ?? uuidv4();
      if (!sheetMatch) {
        dispatch({
          type: 'SET_FILTER_FIELDS',
          payload: [...filterFields, { ...sourceField, id: fieldId, flavour: 'continuous' }],
        });
      }
      const existing = sheetMatch
        ? filterConfigurations[sheetMatch.id] as ContinuousFilterConfig | MeasureFilterConfig
        : undefined;
      dispatch({
        type: 'SET_FILTER_CONFIGURATION',
        payload: { fieldId, config: buildRangeFilterConfig(fieldId, sourceField, action, value, existing) },
      });
      dispatch({ type: 'APPLY_FILTERS' });
    },
    [dispatch, recordUndoPoint],
  );

  // ── Tooltip → Filter bridge ──────────────────────────────────────────
  const handleTooltipFilterAction = useCallback(
    (action: TooltipFilterAction, field: TooltipField, scope: FilterScope = 'sheet') => {
      const sourceField = field.sourceField;
      if (!sourceField) return;
      if (action === 'lte' || action === 'eq' || action === 'gte') {
        if (typeof field.rawValue === 'number') {
          applyTooltipRangeAction(action, sourceField, field.rawValue, scope);
        }
        return;
      }
      // 'keep' and 'exclude' require a concrete rawValue; 'filter-visible' does not
      if (action !== 'filter-visible' && field.rawValue == null) return;

      const { filterFields, filterConfigurations, queryResult } = latest.current;

      /** The values to keep or exclude, as date parts if the filter compares those. */
      const resolveTooltipValues = (dateTimePart: DateTimePart | undefined) => {
        const normalise = (value: any): any =>
          dateTimePart ? toDatePartInteger(value, dateTimePart) : value;
        const visibleValues = distinctNormalised(queryResult?.rows, getResultColumnName(sourceField), normalise);
        return {
          filterAction: action === 'exclude' ? 'exclude' as const : 'keep' as const,
          values: action === 'filter-visible' ? visibleValues : [normalise(field.rawValue)],
          visibleValues,
        };
      };

      if (scope === 'session') {
        const {
          sessionFilterFields: sessionFields,
          sessionFilterConfigurations: sessionConfigs,
          sessionAppliedFilterConfigurations: sessionApplied,
          addSessionFilterField: addSessionField,
          setAndApplySessionFilterConfiguration: applySessionConfig,
        } = sessionLatest.current;

        // A session filter on this column wins. The sheet's own filter on the same
        // column and part is removed afterwards so the two do not AND.
        const sessionMatch = findDiscreteFilterFor(sourceField, sessionFields, sessionConfigs);
        const sheetMatch = findDiscreteFilterFor(sourceField, filterFields, filterConfigurations);
        const target: Field = sessionMatch ?? {
          ...sourceField,
          id: uuidv4(),
          flavour: 'discrete',
          dateTimeMode: sourceField.dateTimePart ? 'distinct' : sourceField.dateTimeMode,
        };
        const { filterAction, values, visibleValues } = resolveTooltipValues(target.dateTimePart);
        const config = buildCategoryFilterConfig(
          target.dateTimePart ? { ...target, dateTimeMode: 'distinct' } : target,
          filterAction,
          values,
          sessionMatch && (sessionConfigs[sessionMatch.id] as DiscreteFilterConfig),
          visibleValues,
        );
        if (!config) return;

        // Sheet snapshot plus the previous state of this one global filter.
        // Undo on this tile restores both; other global filters are left alone.
        recordUndoPoint(captureSessionFilterUndo(target.id, sessionFields, sessionApplied, sessionConfigs));
        if (!sessionMatch) addSessionField(target);
        applySessionConfig(target.id, { ...config, scope: 'session' });

        if (sheetMatch) {
          dispatch({
            type: 'SET_FILTER_FIELDS',
            payload: filterFields.filter((candidate) => candidate.id !== sheetMatch.id),
          });
          dispatch({ type: 'REMOVE_FILTER_CONFIGURATION', payload: sheetMatch.id });
        }
        return;
      }

      const dateTimePart = findDiscreteFilterFor(sourceField, filterFields, filterConfigurations)?.dateTimePart
        ?? sourceField.dateTimePart;
      const { filterAction, values, visibleValues } = resolveTooltipValues(dateTimePart);
      applyCategoryFilterAction({
        sourceField,
        action: filterAction,
        values,
        visibleValues,
        dateTimeMode: dateTimePart ? 'distinct' : undefined,
        filterFields,
        filterConfigurations,
        dispatch,
        beforeChange: () => recordUndoPoint(),
      });
    },
    [dispatch, recordUndoPoint, applyTooltipRangeAction],
  );

  // ── Inject tooltip filter callback + link columns into each cell ─────
  // For plot cells these live on `options.__customTooltip`; for pie cells they
  // live on the cell's `tooltipConfig`. Cells without a custom tooltip enabled
  // are returned unchanged so memoization downstream stays stable.
  const gridWithTooltipAction = useMemo<GridResultModel | null>(() => {
    if (!grid) return grid;
    let mutated = false;
    const cells = grid.cells.map((cell) => {
      if (cell.content.kind === 'plot') {
        const ct = (cell.content.options as any)?.__customTooltip;
        if (!ct?.enabled) return cell;
        mutated = true;
        return {
          ...cell,
          content: {
            ...cell.content,
            options: {
              ...cell.content.options,
              __customTooltip: { ...ct, onFilterAction: handleTooltipFilterAction, linkColumns },
            } as any,
          },
        };
      }
      if (cell.content.kind === 'pie') {
        const ct = cell.content.tooltipConfig;
        if (!ct?.enabled) return cell;
        mutated = true;
        return {
          ...cell,
          content: {
            ...cell.content,
            tooltipConfig: { ...ct, onFilterAction: handleTooltipFilterAction, linkColumns },
          },
        };
      }
      return cell;
    });
    return mutated ? { ...grid, cells } : grid;
  }, [grid, handleTooltipFilterAction, linkColumns]);

  return {
    handleLegendFilterAction,
    handleShapeLegendFilterAction,
    handleLineStyleLegendFilterAction,
    handleSizeLegendFilterAction,
    gridWithTooltipAction,
  };
}
