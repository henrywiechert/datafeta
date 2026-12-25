// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useTableRowsFilterActions – handles context-menu filter actions from TableViewRows.
 *
 * Supports:
 *  • "Keep only" – a discrete filter with only the selected value(s)
 *  • "Exclude"   – a discrete filter without the selected value(s)
 *
 * Reuses the shared filterActions utilities so that filters appear in the
 * filter bar and participate in undo/redo like any other filter.
 */

import { useCallback, useMemo } from 'react';
import { useVisualizationContext } from '../../../../contexts/VisualizationContext';
import { useRecordUndoPoint } from '../../../../hooks/useRecordUndoPoint';
import { applyCategoryFilterAction } from '../../../../utils/filterActions';
import { getResultColumnName } from '../../../../utils/fieldUtils';
import type { Field } from '../../../../types';
import type { TableCellFilterAction } from '../../Table/TableViewRows';

export function useTableRowsFilterActions() {
  const { state, dispatch } = useVisualizationContext();
  const recordUndoPoint = useRecordUndoPoint();
  const { xAxisFields, yAxisFields, colorField, sizeField, labelFields, tooltipFields, filterFields, filterConfigurations } = state;
  // Collect all encoding-channel fields (mirrors collectAllFields in useTableRowsQuery)
  const allFields = useMemo(() => {
    const seen = new Set<string>();
    const result: Field[] = [];
    const add = (f: Field) => {
      const key = getResultColumnName(f);
      if (!seen.has(key)) {
        seen.add(key);
        result.push(f);
      }
    };
    xAxisFields.forEach(add);
    yAxisFields.forEach(add);
    if (colorField) add(colorField);
    if (sizeField) add(sizeField);
    labelFields.forEach(add);
    tooltipFields.forEach(add);
    return result;
  }, [xAxisFields, yAxisFields, colorField, sizeField, labelFields, tooltipFields]);

  const handleTableCellFilterAction = useCallback(
    ({ action, columnName, values }: TableCellFilterAction) => {
      // Resolve the source Field for this column
      const sourceField = allFields.find((f) => getResultColumnName(f) === columnName);
      if (!sourceField) return;

      // The table is paged, so the values a pattern filter lets through are not known here.
      applyCategoryFilterAction({
        sourceField,
        action,
        values,
        filterFields,
        filterConfigurations,
        dispatch,
        beforeChange: () => recordUndoPoint(),
      });
    },
    [allFields, filterFields, filterConfigurations, dispatch, recordUndoPoint],
  );

  return { handleTableCellFilterAction };
}
