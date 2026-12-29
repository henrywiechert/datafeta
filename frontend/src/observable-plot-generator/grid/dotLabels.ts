// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type * as Plot from '@observablehq/plot';
import { DEFAULT_CHART_COLOR } from '../../config/chartLayoutConfig';
import type { Field } from '../../types';
import type { LabelConfig } from '../types';
import { ColorScaleInfo, getContrastTextColor, resolveColorForRow } from '../utils/colorSchemeUtils';
import { createLabelMark, formatValue, labelStringBuilder, prepareLabelData } from '../utils/labelUtils';

const CHAR_WIDTH_EM = 0.55;
const DIGIT_HEIGHT_EM = 0.7;
const LINE_HEIGHT_EM = 1.1;
const GAP_PX = 3;
/** Offset where the dots have different sizes (a size field). */
const DEFAULT_OFFSET_PX = 12;
/** From here on, decimals may be left out to fit a label into its dot (at most 0.5% off). */
const MIN_ROUNDED_VALUE = 100;

/** Whether the text fits into a circle, estimated from its number of characters. */
export function fitsInDot(text: string, radius: number, fontSize: number): boolean {
  const lines = text.split('\n');
  const width = Math.max(...lines.map((line) => line.length)) * CHAR_WIDTH_EM * fontSize;
  const height = (DIGIT_HEIGHT_EM + (lines.length - 1) * LINE_HEIGHT_EM) * fontSize;
  return Math.hypot(width, height) / 2 <= radius;
}

/**
 * Labels of Measure Values drawn as dots: the value (or the label fields),
 * inside the dots if every label fits, otherwise all of them above. Large
 * values lose their decimals if that makes them fit.
 */
export function dotLabelMark(params: {
  rows: any[];
  labels?: LabelConfig;
  valueColumn: string;
  valueAxis: 'x' | 'y';
  /** Position on the other axis: a column, or the only band. */
  other: string | (() => any);
  /** Undefined when a field sets the size. */
  radius?: number;
  /** Outlined symbols have no fill to write on. */
  hollow?: boolean;
  colorScale?: ColorScaleInfo | null;
  colorField?: Field | null;
  manualColor?: string;
}): Plot.Markish | null {
  const { rows, labels, valueColumn, valueAxis, other, radius, hollow, colorScale, colorField, manualColor } = params;
  if (!labels) return null;
  const { shouldRender, data } = prepareLabelData({ ...labels, data: rows.filter((row) => row[valueColumn] != null) });
  if (!shouldRender) return null;

  const percent = labels.percentColumns?.includes(valueColumn) ?? false;
  const fieldText = labelStringBuilder(rows, labels.labelFields, valueColumn, labels.percentColumns);
  const fullText = (row: any) => fieldText(row) || formatValue(row[valueColumn], percent);
  const roundedText = (row: any) => formatValue(Math.round(row[valueColumn]));
  const canRound = labels.labelFields.length === 0 && !percent
    && data.every((row) => typeof row[valueColumn] === 'number' && Math.abs(row[valueColumn]) >= MIN_ROUNDED_VALUE);

  const fittingText = radius === undefined || hollow
    ? undefined
    : [fullText, ...(canRound ? [roundedText] : [])]
        .find((text) => data.every((row) => fitsInDot(text(row), radius, labels.fontSize)));
  const getText = fittingText ?? fullText;

  return createLabelMark({
    data,
    getText,
    x: valueAxis === 'x' ? valueColumn : other,
    y: valueAxis === 'y' ? valueColumn : other,
    fontSize: labels.fontSize,
    ...(fittingText
      ? {
          withHalo: false,
          fill: (row: any) => getContrastTextColor(
            resolveColorForRow(row, colorScale ?? null, colorField ?? undefined, manualColor || DEFAULT_CHART_COLOR),
          ),
        }
      : { lineAnchor: 'bottom' as const, dy: -((radius ?? DEFAULT_OFFSET_PX - GAP_PX) + GAP_PX) }),
  });
}
