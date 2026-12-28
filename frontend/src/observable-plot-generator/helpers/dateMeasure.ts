// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { Field } from '../../types';
import { getAggregationSpec } from '../../aggregations';
import { resolveDateTime } from '../../datetime/datetimeSemantics';
import { SIZE_DEFAULTS_BY_CHART_TYPE } from '../../config/chartLayoutConfig';

/**
 * Whether an aggregate keeps the timestamps of its column: MIN of a datetime is
 * a date, COUNT of one is an integer. Extracted parts (hour 0-23) are integers, too.
 */
export function showsTimestamps(field: Field | null | undefined): boolean {
  if (!field || !resolveDateTime(field).isTemporalValue) return false;
  return getAggregationSpec(field.aggregation)?.preservesColumnType ?? true;
}

/**
 * A measure whose values are dates, such as the latest date per category. It is
 * always drawn as dots on an axis fitted to the dates: bars and areas would need
 * a zero, and a line would average dates.
 */
export function isDateMeasure(field: Field | null | undefined): boolean {
  return field?.type === 'measure' && !field.windowCalc && showsTimestamps(field);
}

/** Radius of the dots of a date measure where the size of the sheet is one of bars or lines. */
export const DATE_DOT_RADIUS = SIZE_DEFAULTS_BY_CHART_TYPE.scatter;
