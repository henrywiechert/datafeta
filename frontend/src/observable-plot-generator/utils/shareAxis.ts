// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * 100% charts: each value as its share of the total at its position.
 *
 * Shares are measured against the sum of all sizes, so negative values count
 * too: 60, 20 and -20 become 60%, 20% and -20%.
 */
import * as Plot from '@observablehq/plot';
import type { Field } from '../../types';
import type { TooltipField } from '../../types/tooltip';
import { categoryIdentity } from './categoryOrder';

/** Column with a row's share (0..1, negative for negative values). */
export const SHARE_COLUMN = '__share';

/** Adds the shares to the rows of one position. */
export function withShares(rows: any[], valueColumn: string): any[] {
  const size = rows.reduce((sum, row) => sum + (Number.isFinite(row[valueColumn]) ? Math.abs(row[valueColumn]) : 0), 0);
  return rows.map((row) => ({
    ...row,
    [SHARE_COLUMN]: !Number.isFinite(row[valueColumn]) ? null : size === 0 ? 0 : row[valueColumn] / size,
  }));
}

/** `withShares` for the rows of a discrete axis; without a category all rows are one position. */
export function withCategoryShares(rows: any[], valueColumn: string, categoryColumn: string | undefined): any[] {
  if (!categoryColumn) return withShares(rows, valueColumn);
  const byCategory = new Map<any, any[]>();
  for (const row of rows) {
    const key = categoryIdentity(row[categoryColumn]);
    const own = byCategory.get(key);
    if (own) own.push(row);
    else byCategory.set(key, [row]);
  }
  return Array.from(byCategory.values()).flatMap((own) => withShares(own, valueColumn));
}

/** The value axis: 0 to 100%, or as far below zero as the negative shares reach. */
export function shareDomain(rowsWithShares: any[], positionColumn: string | undefined): [number, number] {
  const stacks = new Map<any, { above: number; below: number }>();
  for (const row of rowsWithShares) {
    const key = positionColumn ? categoryIdentity(row[positionColumn]) : null;
    const stack = stacks.get(key) ?? { above: 0, below: 0 };
    if (row[SHARE_COLUMN] > 0) stack.above += row[SHARE_COLUMN];
    else stack.below += row[SHARE_COLUMN] ?? 0;
    stacks.set(key, stack);
  }
  let [min, max] = [0, 0];
  stacks.forEach(({ above, below }) => {
    min = Math.min(min, below);
    max = Math.max(max, above);
  });
  // Shares add up to 1 except for rounding.
  const round = (value: number) => Math.round(value * 1e9) / 1e9;
  return min === 0 && max === 0 ? [0, 1] : [round(min), round(max)];
}

export const formatShare = (share: number): string => `${Math.round(share * 1000) / 10}%`;

/** Labels the value axis in percent and adds the share to the tooltip, next to the value. */
export function describeShares(options: Plot.PlotOptions, axis: 'x' | 'y', measureLabel: string, measureField?: Field): void {
  const target = options as any;
  target[axis] = { ...target[axis], label: `${measureLabel} (% of total)`, tickFormat: formatShare };
  const tooltip = target.__customTooltip;
  const { getFields } = tooltip;
  target.__customTooltip = {
    ...tooltip,
    getFields: (row: any): TooltipField[] => {
      const fields: TooltipField[] = getFields(row);
      const share = row?.[SHARE_COLUMN];
      if (typeof share !== 'number') return fields;
      const measureAt = fields.findIndex(({ sourceField }) => measureField !== undefined && sourceField === measureField);
      // Without a source field: a share can't be filtered on.
      const field: TooltipField = { label: 'Share', value: share, formattedValue: formatShare(share) };
      const at = measureAt < 0 ? fields.length : measureAt + 1;
      return [...fields.slice(0, at), field, ...fields.slice(at)];
    },
  };
}
