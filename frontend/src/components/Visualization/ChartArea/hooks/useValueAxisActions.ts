// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useMemo, useRef } from 'react';
import { useVisualizationContext } from '../../../../contexts/VisualizationContext';
import { useRecordUndoPoint } from '../../../../hooks/useRecordUndoPoint';
import type { Field, FieldOverrideState } from '../../../../types';
import { getResultColumnName } from '../../../../utils/fieldUtils';
import { isMeasureValuesField } from '../../../../utils/syntheticFields';
import type { ValueAxisActions } from '../../../../utils/valueAxisActions';

/** The field and its copies: a measure placed twice has one domain, so both have to start in the same way. */
function idsWithSameMeasure(fieldId: string, axisFields: Field[]): string[] {
  const nameOf = (field: Field) => getResultColumnName({ ...field, aggregation: field.aggregation || 'sum' });
  const measures = axisFields.filter((field) => field.type === 'measure' && !isMeasureValuesField(field));
  const own = measures.find(({ id }) => id === fieldId);
  return own ? measures.filter((field) => nameOf(field) === nameOf(own)).map(({ id }) => id) : [fieldId];
}

/** Edits the value axes of the sheet from their scales. Each change is one undo step. */
export function useValueAxisActions(): ValueAxisActions {
  const { state, dispatch } = useVisualizationContext();
  const recordUndoPoint = useRecordUndoPoint();
  // Read through a ref: a new identity of the actions would re-render every scale.
  const latest = useRef(state);
  latest.current = state;

  return useMemo<ValueAxisActions>(() => {
    const update = (fieldId: string, override: Partial<FieldOverrideState>) =>
      dispatch({ type: 'UPDATE_FIELD_OVERRIDE', payload: { fieldId, override } });

    return {
      onRangeChange: (fieldId, axisRange) => {
        recordUndoPoint();
        update(fieldId, { axisRange });
      },
      onStartChange: (fieldId, valueAxisStart) => {
        const { xAxisFields, yAxisFields } = latest.current;
        recordUndoPoint();
        idsWithSameMeasure(fieldId, [...xAxisFields, ...yAxisFields]).forEach((id) => update(id, { valueAxisStart }));
      },
      onStartChangeForAll: (start) => {
        recordUndoPoint();
        dispatch({
          type: 'SET_FIELD_OVERRIDES',
          payload: Object.fromEntries(Object.entries(latest.current.fieldOverrides).map(
            ([id, { valueAxisStart, ...override }]) => [id, override],
          )),
        });
        dispatch({ type: 'SET_VALUE_AXIS_START', payload: start });
      },
      onSharesChange: (shares) => {
        recordUndoPoint();
        dispatch({ type: 'SET_STACK_PERCENT', payload: shares });
      },
    };
  }, [dispatch, recordUndoPoint]);
}
