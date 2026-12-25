// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { AxisRange, Field, FieldOverrideState, ValueAxisStart } from '../../types';
import { isMeasureValuesField } from '../../utils/syntheticFields';

/**
 * Target describing a field that can receive per-field chart overrides.
 */
export interface FieldOverrideTarget {
  fieldId: string;
  axis: 'x' | 'y';
  field: Field;
  /**
   * The Measure Values field (settings for the whole group), one of the
   * measures behind it, or the same field placed again on the axis
   */
  role?: 'measureGroup' | 'member' | 'repeatedGroup';
}

/**
 * Compute the list of fields that are eligible for per-field overrides,
 * following the rules:
 *
 * 0. When MeasureValues is on an axis: that field, for the settings of the
 *    whole measure group, then its members, whose settings take precedence.
 *    Placed again, it has settings for the group only. Any other continuous
 *    field on that axis is a target as well.
 *
 * 1. When only one axis has 2 or more continuous fields: every continuous field
 *    on that axis gets an override.
 *
 * 2. When continuous fields exist on both axes AND more than 2 fields in total:
 *    all continuous fields on the axis with more continuous fields get overrides.
 *
 * 3. When both axes have the same number of continuous fields, take the fields
 *    from the X-axis for override possibility.
 * 
 * @param measureValuesSourceFields - Source measures contributing to MeasureValues (for synthetic field support)
 */
export function computeOverrideTargets(
  xFields: Field[],
  yFields: Field[],
  measureValuesSourceFields?: Field[]
): FieldOverrideTarget[] {
  const axis = yFields.some(isMeasureValuesField) ? 'y' : xFields.some(isMeasureValuesField) ? 'x' : null;
  if (axis && measureValuesSourceFields && measureValuesSourceFields.length > 0) {
    const axisFields = axis === 'y' ? yFields : xFields;
    const firstGroup = axisFields.find(isMeasureValuesField);
    return axisFields
      .filter((f) => f.flavour === 'continuous')
      .flatMap((f): FieldOverrideTarget[] => (isMeasureValuesField(f)
        ? f !== firstGroup ? [{ fieldId: f.id, axis, field: f, role: 'repeatedGroup' }] : [
            { fieldId: f.id, axis, field: f, role: 'measureGroup' },
            ...measureValuesSourceFields.map((member): FieldOverrideTarget => ({ fieldId: member.id, axis, field: member, role: 'member' })),
          ]
        : [{ fieldId: f.id, axis, field: f }]));
  }
  
  const isContinuous = (f: Field) =>
    f.flavour === 'continuous' && (f.type === 'dimension' || f.type === 'measure');

  const xContinuous = xFields.filter(isContinuous);
  const yContinuous = yFields.filter(isContinuous);

  const xCount = xContinuous.length;
  const yCount = yContinuous.length;
  const total = xCount + yCount;

  // No continuous fields → no overrides
  if (total === 0) {
    return [];
  }

  // Case 1: only one axis has 2+ continuous fields and the opposite has <2
  const xHasMulti = xCount >= 2 && yCount < 2;
  const yHasMulti = yCount >= 2 && xCount < 2;
  if (xHasMulti && !yHasMulti) {
    return xContinuous.map((f) => ({ fieldId: f.id, axis: 'x', field: f }));
  }
  if (yHasMulti && !xHasMulti) {
    return yContinuous.map((f) => ({ fieldId: f.id, axis: 'y', field: f }));
  }

  // Case 2/3: continuous on both axes.
  // If total > 2: pick axis with more continuous fields.
  // If counts are equal (including total === 2): prefer X-axis.
  if (xCount > 0 && yCount > 0) {
    // Same number on both axes → prefer X-axis (covers the common 1x1 continuous case).
    if (xCount === yCount) {
      return xContinuous.map((f) => ({ fieldId: f.id, axis: 'x', field: f }));
    }
    // Only apply "pick the larger axis" when we have more than 2 continuous fields in total.
    if (total > 2) {
    if (xCount > yCount) {
      return xContinuous.map((f) => ({ fieldId: f.id, axis: 'x', field: f }));
    }
    if (yCount > xCount) {
      return yContinuous.map((f) => ({ fieldId: f.id, axis: 'y', field: f }));
    }
    }
  }

  // Fallback: do not expose overrides if none of the above rules matched
  return [];
}



/** Where the value axis of a measure starts. */
export type ValueAxisStartLookup = (field: Field) => ValueAxisStart;

/**
 * Resolve where each measure's value axis starts: its own override first, then
 * the sheet setting. Domains and marks must both ask this lookup, otherwise
 * bars start somewhere else than their axis. Like every per-field override it
 * counts only for override targets, the fields the panel lists.
 */
export function createValueAxisStartLookup(settings: {
  valueAxisStart?: ValueAxisStart;
  fieldOverrides?: Record<string, FieldOverrideState>;
  fieldOverrideTargets?: FieldOverrideTarget[];
}): ValueAxisStartLookup {
  const { valueAxisStart = 'auto', fieldOverrides, fieldOverrideTargets } = settings;
  const targetIds = new Set((fieldOverrideTargets ?? []).map((target) => target.fieldId));
  return (field) =>
    (targetIds.has(field.id) ? fieldOverrides?.[field.id]?.valueAxisStart : undefined) ?? valueAxisStart;
}

/** The fixed range of a field's value axis; undefined when both ends are automatic. */
export type AxisRangeLookup = (field: Field) => AxisRange | undefined;

/**
 * Resolve the fixed range of each measure's value axis. It is set at the axis
 * itself, so it counts for every continuous measure drawn on one, also for
 * those that are no override targets (e.g. the only measure of a bar chart).
 */
export function createAxisRangeLookup(settings: {
  fieldOverrides?: Record<string, FieldOverrideState>;
}): AxisRangeLookup {
  return (field) => {
    if (field.type !== 'measure' || field.flavour !== 'continuous') return undefined;
    const range = settings.fieldOverrides?.[field.id]?.axisRange;
    return range?.min === undefined && range?.max === undefined ? undefined : range;
  };
}
