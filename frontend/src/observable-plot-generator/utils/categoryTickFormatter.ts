// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { DEFAULT_CATEGORY_FONT_PX } from '../../components/Visualization/ChartGrid/utils/layoutUtils';

/** Approximate width of a character, relative to the font size. */
export const CATEGORY_CHAR_WIDTH_EM = 0.6;

const MAX_CATEGORY_TICK_CHARS = {
  x: 18,
  y: 32,
} as const;

function normalizeCategoryTickValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value).replace(/\s+/g, ' ').trim();
}

function truncateCategoryTick(label: string, maxChars: number): string {
  if (label.length <= maxChars) {
    return label;
  }

  if (maxChars <= 3) {
    return '.'.repeat(Math.max(1, maxChars));
  }

  return `${label.slice(0, maxChars - 3).trimEnd()}...`;
}

export function buildCategoryTickFormatter(
  axis: 'x' | 'y', 
  maxChars?: number, 
  availablePx?: number | null,
  fontSizePx: number = DEFAULT_CATEGORY_FONT_PX,
) {
  let finalMaxChars = maxChars ?? MAX_CATEGORY_TICK_CHARS[axis];
  if (availablePx) {
    // subtract some padding from availablePx before dividing
    finalMaxChars = Math.max(3, Math.floor((availablePx - 10) / (CATEGORY_CHAR_WIDTH_EM * fontSizePx)));
  }
  return (value: unknown): string => truncateCategoryTick(normalizeCategoryTickValue(value), finalMaxChars);
}
