// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type * as Plot from '@observablehq/plot';
import type { GridResultModel } from '../../../../observable-plot-generator/gridModel';
import {
  buildCategoryTickFormatter,
  CATEGORY_CHAR_WIDTH_EM,
} from '../../../../observable-plot-generator/utils/categoryTickFormatter';
import { getCategoryAxes } from '../../../../observable-plot-generator/domains/categoryAxis';
import { formatBin } from '../../../../utils/binningUtils';
import {
  categoryLabelsOf,
  DEFAULT_CATEGORY_FONT_PX,
  estimateTextPxForFont,
  isCategoricalAxis,
  dateCategoryLabelOf,
} from './layoutUtils';

/** Space beside a label for the tick mark. */
const TICK_ALLOWANCE_PX = 8;
/** What the gutters are at least wider than the longest label they are sized for. */
const GUTTER_PADDING_PX = 10;
/** What the gutters are larger than the longest label they are sized for (see layoutUtils). */
const LABEL_ALLOWANCE_PX = { x: 14, y: 10 } as const;
const MIN_LINE_WIDTH_EM = { x: 2, y: 3 } as const;

export interface CategoryTicks {
  /** Cuts the labels to what the gutter holds; undefined: Plot's own format. */
  tickFormat?: (value: unknown) => string;
  /** Options of the axis mark. */
  mark: { fontSize: number; textOverflow: 'ellipsis'; lineWidth: number };
}

/** Bins as ranges ("20–30") if the axis has room for all of them, otherwise as their starts. */
function binTickFormat(
  options: any,
  axis: 'x' | 'y',
  binWidth: number,
  gutterPx: number,
  fontSize: number,
  fit: (value: unknown) => string,
): (value: unknown) => string {
  const labels = categoryLabelsOf(options, axis) ?? [];
  const roomPx = gutterPx - GUTTER_PADDING_PX;
  if (labels.some((label) => estimateTextPxForFont(String(label ?? ''), fontSize) > roomPx)) return fit;
  // The ticks of sized heatmap cells are positions, which their own format turns into values.
  const { type, tickFormat } = options[axis];
  return (value) => {
    const bin = type !== 'band' && tickFormat ? tickFormat(value) : value;
    return formatBin(bin, binWidth) ?? fit(bin);
  };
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
  const cut = buildCategoryTickFormatter(axis, undefined, gutterPx, fontSize);
  const whole = buildCategoryTickFormatter(axis, Number.MAX_SAFE_INTEGER);
  // The gutter is sized by the width of its labels, so a label that fits by that is not cut: counted
  // by its characters, a date would be ("2025-0..."), as digits are narrower than the average.
  const fit = (value: unknown) => {
    const label = whole(value);
    return estimateTextPxForFont(label, fontSize) <= gutterPx - LABEL_ALLOWANCE_PX[axis] ? label : cut(value);
  };
  // Plot writes dates better than String does.
  const hasDates = Array.isArray(domain) && domain.some((value) => value instanceof Date);
  const binWidth = getCategoryAxes(options)?.[axis]?.field.binWidth;
  const dateLabel = dateCategoryLabelOf(options, axis);
  return {
    tickFormat: binWidth !== undefined
      ? binTickFormat(options, axis, binWidth, gutterPx, fontSize, fit)
      : dateLabel ? (value) => fit(dateLabel(value) ?? (tickFormat ? tickFormat(value) : value))
      : tickFormat ? (value) => fit(tickFormat(value)) : hasDates ? undefined : fit,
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
