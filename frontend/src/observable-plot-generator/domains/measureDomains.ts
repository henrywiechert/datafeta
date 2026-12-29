// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { getResultColumnName } from '../../utils/fieldUtils';
import { DOMAIN_PAD_RATIO } from '../../config/chartLayoutConfig';
import { categoryIdentity } from '../utils/categoryOrder';
import { isDateMeasure } from '../helpers/dateMeasure';
import { computeSharedNumericDomains } from './numericDomains';

/** Domain of a value axis: numbers, or dates for a date measure. */
export type ValueDomain = [number, number] | [Date, Date];

/**
 * The domain of a value axis fitted to its data (not started at zero): the
 * extent with `padRatio` headroom on both sides. The headroom does not carry
 * the axis across zero, and a domain that would reach zero anyway keeps it.
 */
export function fitValueDomain(min: number, max: number, padRatio: number = DOMAIN_PAD_RATIO): [number, number] {
  if (min === 0 && max === 0) return [0, 1];
  const span = max - min;
  const pad = (span === 0 ? Math.abs(min) : span) * padRatio;
  return [
    min >= 0 ? Math.max(0, min - pad) : min - pad,
    max <= 0 ? Math.min(0, max + pad) : max + pad,
  ];
}

/**
 * Compute shared numeric domains for all measures used across a grid.
 * Preserves negative ranges and adds DOMAIN_PAD_RATIO headroom to both sides.
 * 
 * For stacked charts, computes the domain based on stacked totals (per category when
 * given), separating positive and negative stacks so mixed-sign data keeps the correct
 * extent. Charts stack by default when there is a color field; bar marks also stack
 * rows that share a category without one (e.g. a tooltip dimension), so they pass
 * `stacked` explicitly.
 * With several category fields the domain fits the stacks over each of them (a
 * measure drawn against more than one field shares one axis).
 * When faceting is present, totals are computed per facet to avoid inflating the
 * domain with data from other facets.
 *
 * `fitsData` tells which measures get a one-signed domain fitted to the values
 * instead of starting at zero (`fitValueDomain`). Fields showing the same measure
 * share its domain, so it is fitted only when it is for all of them. Marks that really stack (two rows in one stack) keep
 * zero: cut off, their segments would no longer compare.
 *
 * A date measure gets the extent of its dates.
 */
export function computeSharedMeasureDomains(
  data: any[],
  xCandidates: any[],
  yCandidates: any[],
  colorField?: any,
  categoryField?: any | any[],
  facetFields?: any[],
  stacked: boolean = !!colorField,
  fitsData: (field: any) => boolean = () => false
): Record<string, ValueDomain> {
  const measures: string[] = [];
  const keepsZero = new Set<string>();

  const addMeasure = (field: any) => {
    if (field?.type === 'measure') {
      const name = getResultColumnName({ ...field, aggregation: field.aggregation || 'sum' } as any);
      if (!measures.includes(name)) measures.push(name);
      if (!fitsData(field)) keepsZero.add(name);
    }
  };

  xCandidates.forEach(addMeasure);
  yCandidates.forEach(addMeasure);

  const dateDomains = computeSharedNumericDomains(data, [...xCandidates, ...yCandidates].filter(isDateMeasure), []);
  const domains: Record<string, ValueDomain> = {};
  measures.forEach((measureName) => {
    if (dateDomains[measureName]) {
      domains[measureName] = dateDomains[measureName];
      return;
    }

    let minVal = Infinity;
    let maxVal = -Infinity;
    let rowsStack = false;

    const updateRange = (value: number) => {
      if (typeof value !== 'number' || Number.isNaN(value)) return;
      if (value < minVal) minVal = value;
      if (value > maxVal) maxVal = value;
    };
    
    if (stacked) {
      const facetColumnNames = facetFields?.map((f: any) => getResultColumnName(f)) ?? [];

      const addStacks = (categoryColumnName: string | undefined) => {
        const stackTotals = new Map<string, { pos: number; neg: number; rows: number }>();

        for (const row of data) {
          const value = row[measureName];
          if (typeof value !== 'number' || Number.isNaN(value)) continue;

          const facetKey = facetColumnNames.length > 0
            ? facetColumnNames.map((col: string) => row[col]).join('|')
            : '__global__';
          const key = categoryColumnName ? `${facetKey}::${categoryIdentity(row[categoryColumnName])}` : facetKey;
          const entry = stackTotals.get(key) ?? { pos: 0, neg: 0, rows: 0 };
          entry.rows += 1;
          if (value >= 0) {
            entry.pos += value;
          } else {
            entry.neg += value;
          }
          stackTotals.set(key, entry);
        }

        stackTotals.forEach(({ pos, neg, rows }) => {
          if (pos !== 0) updateRange(pos);
          if (neg !== 0) updateRange(neg);
          if (rows > 1) rowsStack = true;
        });
      };

      const categoryFields = [categoryField].flat().filter(Boolean);
      if (categoryFields.length === 0) addStacks(undefined);
      else categoryFields.forEach((field: any) => addStacks(getResultColumnName(field)));
    } else {
      for (const row of data) {
        updateRange(row[measureName]);
      }
    }

    if (minVal === Infinity || maxVal === -Infinity) {
      domains[measureName] = [0, 1];
      return;
    }

    if (minVal === 0 && maxVal === 0) {
      domains[measureName] = [0, 1];
      return;
    }

    if (!keepsZero.has(measureName) && !rowsStack) {
      domains[measureName] = fitValueDomain(minVal, maxVal);
      return;
    }

    if (maxVal <= 0) {
      const padBase = Math.max(Math.abs(minVal), Math.abs(maxVal));
      const pad = padBase === 0 ? 1 : padBase * DOMAIN_PAD_RATIO;
      domains[measureName] = [minVal - pad, 0];
      return;
    }

    if (minVal >= 0) {
      const upper = maxVal * (1 + DOMAIN_PAD_RATIO);
      domains[measureName] = [0, upper === 0 ? 1 : upper];
      return;
    }

    const span = maxVal - minVal;
    const pad = span * DOMAIN_PAD_RATIO;
    domains[measureName] = [minVal - pad, maxVal + pad];
  });

  return domains;
}


