// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type * as Plot from '@observablehq/plot';
import type { GridResultModel } from '../../../../observable-plot-generator/gridModel';
import {
  buildCategoryTickFormatter,
  CATEGORY_CHAR_WIDTH_EM,
} from '../../../../observable-plot-generator/utils/categoryTickFormatter';
import { DEFAULT_CATEGORY_FONT_PX, isCategoricalAxis } from './layoutUtils';

/** Space beside a label for the tick mark. */
const TICK_ALLOWANCE_PX = 8;
const MIN_LINE_WIDTH_EM = { x: 2, y: 3 } as const;

export interface CategoryTicks {
  /** Cuts the labels to what the gutter holds; undefined: Plot's own format. */
  tickFormat?: (value: unknown) => string;
  /** Options of the axis mark. */
  mark: { fontSize: number; textOverflow: 'ellipsis'; lineWidth: number };
}

/**
 * How the labels of a category axis are drawn in its gutter, or undefined for
 * other axes. Done in the axis strips, where the gutter size is known: feeding
 * it back into chart generation regenerated and redrew every band-axis chart a
 * second time.
 */
export function categoryTicksFor(
  options: Plot.PlotOptions | undefined,
  axis: 'x' | 'y',
  gutterPx: number,
  fontSize: number = DEFAULT_CATEGORY_FONT_PX,
): CategoryTicks | undefined {
  if (!isCategoricalAxis(options, axis)) return undefined;
  const { tickFormat, domain } = (options as any)[axis];
  const fit = buildCategoryTickFormatter(axis, undefined, gutterPx, fontSize);
  // Plot writes dates better than String does.
  const hasDates = Array.isArray(domain) && domain.some((value) => value instanceof Date);
  return {
    tickFormat: tickFormat ? (value) => fit(tickFormat(value)) : hasDates ? undefined : fit,
    mark: {
      fontSize,
      textOverflow: 'ellipsis',
      lineWidth: Math.max(
        MIN_LINE_WIDTH_EM[axis],
        Math.floor((gutterPx - TICK_ALLOWANCE_PX) / (CATEGORY_CHAR_WIDTH_EM * fontSize)),
      ),
    },
  };
}

/** Whether any scale of the grid along `axis` shows categories. */
export function gridHasCategories(grid: GridResultModel, axis: 'x' | 'y'): boolean {
  return grid.cells.some((cell) => cell.content.kind === 'plot' && isCategoricalAxis(cell.content.options, axis));
}
