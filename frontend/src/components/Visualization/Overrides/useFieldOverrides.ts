// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useMemo } from 'react';
import { Field, FieldOverrideState } from '../../../types';
import { useRecordUndoPoint } from '../../../hooks/useRecordUndoPoint';

interface UseFieldOverridesProps {
  xAxisFields: Field[];
  yAxisFields: Field[];
  filterFields: Field[];
  availableFields: Field[];
  colorField: Field | null;
  sizeField: Field | null;
  fieldOverrides: Record<string, FieldOverrideState>;
  colorScheme: string;
  colorBias: number;
  dispatch: (action: any) => void;
}

interface FieldOverrideHandlers {
  handleUpdateOverride: (fieldId: string, patch: Partial<FieldOverrideState>) => void;
  handleClearOverride: (fieldId: string) => void;
  clearColorOverridesForAllFields: () => void;
  clearSizeOverridesForAllFields: () => void;
  clearLabelOverridesForAllFields: () => void;
  clearChartTypeOverridesForAllFields: () => void;
  clearValueAxisStartOverridesForAllFields: () => void;
  fieldById: Record<string, Field>;
  resolveColorField: (override: FieldOverrideState) => Field | null;
  resolveSizeField: (override: FieldOverrideState) => Field | null;
}

type FieldOverrides = Record<string, FieldOverrideState>;

export const stripColorOverrides = (fieldOverrides: FieldOverrides): FieldOverrides => {
  const next: FieldOverrides = {};
  Object.entries(fieldOverrides || {}).forEach(([id, override]: any) => {
    const { colorFieldId, colorField, colorScheme, colorBias, colorReversed, manualColor, ...rest } = override || {};
    next[id] = rest;
  });
  return next;
};

export const stripSizeOverrides = (fieldOverrides: FieldOverrides): FieldOverrides => {
  const next: FieldOverrides = {};
  Object.entries(fieldOverrides || {}).forEach(([id, override]: any) => {
    const { sizeFieldId, sizeField, sizeRange, manualSize, ...rest } = override || {};
    next[id] = rest;
  });
  return next;
};

export const stripLabelOverrides = (fieldOverrides: FieldOverrides): FieldOverrides => {
  const next: FieldOverrides = {};
  Object.entries(fieldOverrides || {}).forEach(([id, override]: any) => {
    const { labelFields, ...rest } = override || {};
    next[id] = rest;
  });
  return next;
};

export const useFieldOverrides = (props: UseFieldOverridesProps): FieldOverrideHandlers => {
  const {
    xAxisFields,
    yAxisFields,
    filterFields,
    availableFields,
    colorField,
    sizeField,
    fieldOverrides,
    dispatch,
  } = props;

  const recordUndoPoint = useRecordUndoPoint();

  // Build a lookup of all known fields by id
  const fieldById = useMemo(() => {
    const all: Field[] = [
      ...xAxisFields,
      ...yAxisFields,
      ...filterFields,
      ...availableFields,
    ];
    // Include current color and size fields if they exist
    if (colorField) all.push(colorField);
    if (sizeField) all.push(sizeField);

    const map: Record<string, Field> = {};
    for (const f of all) {
      if (!map[f.id]) {
        map[f.id] = f;
      }
    }
    return map;
  }, [xAxisFields, yAxisFields, filterFields, availableFields, colorField, sizeField]);

  const handleUpdateOverride = (fieldId: string, patch: Partial<FieldOverrideState>) => {
    recordUndoPoint();
    dispatch({
      type: 'UPDATE_FIELD_OVERRIDE',
      payload: { fieldId, override: patch },
    });
  };

  const handleClearOverride = (fieldId: string) => {
    recordUndoPoint();
    dispatch({
      type: 'CLEAR_FIELD_OVERRIDE',
      payload: { fieldId },
    });
  };

  const clearColorOverridesForAllFields = () => {
    dispatch({ type: 'SET_FIELD_OVERRIDES', payload: stripColorOverrides(fieldOverrides) });
  };

  const clearSizeOverridesForAllFields = () => {
    dispatch({ type: 'SET_FIELD_OVERRIDES', payload: stripSizeOverrides(fieldOverrides) });
  };

  const clearLabelOverridesForAllFields = () => {
    dispatch({ type: 'SET_FIELD_OVERRIDES', payload: stripLabelOverrides(fieldOverrides) });
  };

  const clearChartTypeOverridesForAllFields = () => {
    const next: typeof fieldOverrides = {};
    Object.entries(fieldOverrides || {}).forEach(([id, override]: any) => {
      const { chartType, lineVariant, areaFillOpacity, ...rest } = override || {};
      next[id] = rest;
    });
    dispatch({ type: 'SET_FIELD_OVERRIDES', payload: next });
  };

  const clearValueAxisStartOverridesForAllFields = () => {
    const next: typeof fieldOverrides = {};
    Object.entries(fieldOverrides || {}).forEach(([id, override]) => {
      const { valueAxisStart, ...rest } = override || {};
      next[id] = rest;
    });
    dispatch({ type: 'SET_FIELD_OVERRIDES', payload: next });
  };

  const resolveColorField = (override: FieldOverrideState): Field | null => {
    return override.colorField || (override.colorFieldId ? fieldById[override.colorFieldId] || null : null);
  };

  const resolveSizeField = (override: FieldOverrideState): Field | null => {
    return override.sizeField || (override.sizeFieldId ? fieldById[override.sizeFieldId] || null : null);
  };

  return {
    handleUpdateOverride,
    handleClearOverride,
    clearColorOverridesForAllFields,
    clearSizeOverridesForAllFields,
    clearLabelOverridesForAllFields,
    clearChartTypeOverridesForAllFields,
    clearValueAxisStartOverridesForAllFields,
    fieldById,
    resolveColorField,
    resolveSizeField,
  };
};

