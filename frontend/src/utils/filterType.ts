// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { Field, FilterConfig } from '../types';

/** The filter compares the number of a date part, such as 1 for every January. */
export const filtersDatePart = (field: Partial<Pick<Field, 'dateTimePart' | 'dateTimeMode'>>): boolean =>
  Boolean(field.dateTimePart) && field.dateTimeMode === 'distinct';

/** The filter compares dates: whole ones, or the start of a period on a timeline (January 2025). */
export const filtersDates = (field: Partial<Pick<Field, 'dataType' | 'dateTimePart' | 'dateTimeMode'>>): boolean =>
  field.dataType === 'datetime' && !filtersDatePart(field);

/** The kind of filter a field gets, and with it its control and its metadata. */
export function resolveFilterType(field: Field, config: FilterConfig | undefined): FilterConfig['type'] {
  // An aggregated measure filters its aggregate (HAVING).
  if (field.type === 'measure' && field.aggregation) return 'measure';
  if (field.dataType === 'datetime') {
    // Parts of a date are a list, unless they are bins of a timeline.
    if (field.dateTimePart && (field.dateTimeMode === 'distinct' || field.flavour === 'discrete')) return 'discrete';
    // Whole dates get a range, but "Keep only" and "Exclude" in the chart make a list of them.
    if (!field.dateTimePart && field.flavour === 'discrete' && config?.type === 'discrete') return 'discrete';
    return 'datetime';
  }
  return field.flavour === 'discrete' ? 'discrete' : 'continuous';
}
