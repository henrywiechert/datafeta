// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { CategoryOrders } from '../../types';
import { getResultColumnName } from '../../utils/fieldUtils';
import { DOMAIN_PAD_RATIO } from '../../config/chartLayoutConfig';
import { parseDateTimeText } from '../../datetime/datetimeDisplayFormat';
import { resolveDateTime } from '../../datetime/datetimeSemantics';
import { categoryOrderOf, sortedUniqueValues } from '../utils/categoryOrder';

function parseNumericValue(value: any): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseDateValue(value: any): number | null {
  if (value instanceof Date) {
    const ts = value.getTime();
    return Number.isFinite(ts) ? ts : null;
  }
  if (typeof value === 'string') return parseDateTimeText(value)?.getTime() ?? null;
  if (typeof value === 'number') {
    const ts = new Date(value).getTime();
    return Number.isFinite(ts) ? ts : null;
  }
  return null;
}

/**
 * Compute shared numeric domains (min..max with 0 baseline when applicable) for
 * both measures and continuous dimensions across provided candidates.
 * Keys are column names actually used in plotting:
 *  - For measures: result/alias column name
 *  - For dimensions: original columnName
 */
export function computeSharedNumericDomains(
  data: any[],
  xCandidates: any[],
  yCandidates: any[]
): Record<string, [number, number] | [Date, Date]> {
  const labels: string[] = [];
  const fieldMap: Record<string, any> = {}; // label -> field

  const maybeAdd = (field: any) => {
    if (!field) return;
    let name;
    if (field.type === 'measure') {
      name = getResultColumnName({ ...field, aggregation: field.aggregation || 'sum' } as any);
    } else if (field.type === 'dimension' && field.flavour === 'continuous') {
      name = getResultColumnName(field);
    }
    if (name && !labels.includes(name)) {
      labels.push(name);
      fieldMap[name] = field;
    }
  };

  xCandidates?.forEach(maybeAdd);
  yCandidates?.forEach(maybeAdd);

  const domains: Record<string, [number, number] | [Date, Date]> = {};
  for (const label of labels) {
    const field = fieldMap[label];
    // Mode-only by rule: a freshly dropped "Full DateTime" field has no explicit
    // mode yet but its values are still timestamps. Reading the raw mode here
    // dropped the x domain, and the shared axis fell back to [0, 1] -> 1970.
    const isTimeline = resolveDateTime(field).isTemporalValue;
    const minSummaryLabel = `${label}__min`;
    const maxSummaryLabel = `${label}__max`;
    if (isTimeline) {
      // IMPORTANT: avoid Math.min(...hugeArray) / Math.max(...hugeArray) which can stack overflow.
      let minTs = Infinity;
      let maxTs = -Infinity;
      for (const row of data) {
        const candidateValues = [row[label], row[minSummaryLabel], row[maxSummaryLabel]];
        for (const candidate of candidateValues) {
          const ts = parseDateValue(candidate);
          if (ts == null) continue;
          if (ts < minTs) minTs = ts;
          if (ts > maxTs) maxTs = ts;
        }
      }
      if (minTs === Infinity || maxTs === -Infinity) continue;
      const rangeMs = maxTs - minTs;
      const padMs = rangeMs * DOMAIN_PAD_RATIO;
      const minDate = new Date(minTs - padMs);
      const maxDate = new Date(maxTs + padMs);
      domains[label] = [minDate, maxDate];
    } else {
      // IMPORTANT: avoid Math.min(...hugeArray) / Math.max(...hugeArray) which can stack overflow.
      let min = Infinity;
      let max = -Infinity;
      for (const row of data) {
        const candidateValues = [row[label], row[minSummaryLabel], row[maxSummaryLabel]];
        for (const candidate of candidateValues) {
          const v = parseNumericValue(candidate);
          if (v == null) continue;
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
      if (min === Infinity || max === -Infinity) continue;
      const span = max - min;
      const pad = span * DOMAIN_PAD_RATIO;
      const lower = min - pad;
      const upper = max + pad;
      domains[label] = [lower, upper];
    }
  }

  return domains;
}

/**
 * Build shared categorical domains for discrete dimensions by their column names.
 * Ensures consistent band domains across plots/facets even when some categories are missing locally.
 */
export function computeSharedCategoricalDomains(
  data: any[],
  fields: any[],
  orders?: CategoryOrders,
): Record<string, any[]> {
  const domains: Record<string, any[]> = {};
  const dims = fields.filter((f) => f && f.type === 'dimension' && f.flavour === 'discrete');
  for (const f of dims) {
    // Use getResultColumnName to handle DateTime parts correctly (e.g., fieldname_part_mode)
    const col = getResultColumnName(f);
    if (domains[col]) continue;
    
    domains[col] = sortedUniqueValues(data, col, categoryOrderOf(orders, f));
  }
  return domains;
}


