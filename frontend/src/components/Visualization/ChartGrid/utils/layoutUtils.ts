// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  GridLayoutModel,
  GridResultModel,
  getPlotGridCellAtCol,
  getPlotGridCellAtRow,
  getXAxisLabelAtCol,
  getYAxisLabelAtRow,
  gridHasPieAxisLabels,
  usesOnlyAxislessRenderers,
} from '../../../../observable-plot-generator/gridModel';
import {
  MAX_FACET_LEFT_VALUE_AUTO_WIDTH_PX,
  MIN_GRID_COLUMN_PX,
  MIN_GRID_ROW_PX,
  X_LABEL_ROW_PX,
} from '../../../../config/chartLayoutConfig';
import {
  FacetHeaderLabelStyle,
  FacetLabelStyles,
  FacetLeftValuesLabelStyle,
  FacetTopValuesLabelStyle,
  XAxisLabelStyle,
  YAxisLabelStyle,
} from '../../../../contexts/VisualizationContext/types';
import { Field, UserChartType } from '../../../../types';
import { facetValueFormatOf } from './facetLabelUtils';
import { getUniformCellSizeConstraints } from './uniformCellSizing';
import { getCategoryAxes } from '../../../../observable-plot-generator/domains/categoryAxis';
import { formatBin } from '../../../../utils/binningUtils';
import { timelinePartOf } from '../../../../datetime/datetimeSemantics';
import { formatTimelineValue } from '../../../../datetime/datetimeDisplayFormat';
import { dateCategoryFormatOf } from '../../../../observable-plot-generator/utils/dateFormatUtils';
import { isContinuousNumericDomain, numericTickFormatFor } from '../../../../observable-plot-generator/utils/numericTickFormat';
import type { CSSProperties } from 'react';

// Fallback only: used when real text measurement (canvas) is unavailable, e.g.
// in jsdom/SSR or before a 2D context can be created. The primary path measures
// glyphs with `measureTextPx` (real font metrics); see `estimateTextPx`.
const TEXT_PX_PER_CHAR = 6; // conservative fallback for 12-14px font
const MIN_Y_AXIS_GUTTER_PX = 28;
// Beside a numeric tick label: the tick mark (6), its gap to the label (3) and
// the 2 px the axis plot keeps free at the gutter's edge (see YAxes).
const Y_AXIS_TICK_ALLOWANCE_PX = 11;
/** The distance Plot aims for between the ticks of a Y axis (its default `tickSpacing`). */
const Y_TICK_SPACING_PX = 35;
const Y_AXIS_BAND_LINE_WIDTH_EM = 12;
const X_AXIS_BAND_LINE_WIDTH_EM = 6.5;
const APPROX_AXIS_FONT_PX = 10;
/** Font size of category labels unless the sheet sets one; Plot's own size for axes. */
export const DEFAULT_CATEGORY_FONT_PX = APPROX_AXIS_FONT_PX;

// Font stack used for measurement: the one of the app (index.css), which axis and
// label text inherits. Measuring with the same family + size yields real glyph
// widths instead of a flat per-character estimate.
const MEASURE_FONT_FAMILY = 'Montserrat, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

// A single shared 2D canvas context is reused for all text measurement. Resolved
// lazily and cached: `null` means measurement is unavailable (jsdom/SSR) and
// callers fall back to the `TEXT_PX_PER_CHAR` heuristic.
let measureContext: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureContext !== undefined) return measureContext;
  try {
    if (typeof document === 'undefined') {
      measureContext = null;
    } else {
      measureContext = document.createElement('canvas').getContext('2d') ?? null;
    }
  } catch {
    measureContext = null;
  }
  return measureContext;
}

/**
 * Measure the rendered pixel width of `text` at `fontSizePx` using real font
 * metrics. Returns `null` when no canvas 2D context is available so callers can
 * fall back to the character-count estimate.
 */
function measureTextPx(text: string, fontSizePx: number): number | null {
  if (text.length === 0) return 0;
  const ctx = getMeasureContext();
  if (!ctx) return null;
  ctx.font = `${fontSizePx}px ${MEASURE_FONT_FAMILY}`;
  const width = ctx.measureText(text).width;
  // jsdom's stub returns 0 for any string; treat that as "unavailable" so we
  // fall back to the heuristic rather than collapsing every gutter to its min.
  if (!Number.isFinite(width) || width <= 0) return null;
  return Math.ceil(width);
}

function estimateLongestTickPx(domain: any[], fontSize: number): number {
  return domain.reduce((max: number, value: any) => {
    return Math.max(max, estimateTextPxForFont(String(value ?? ''), fontSize));
  }, 0);
}

/**
 * For a category axis whose categories are dates: the label of a category by the
 * value its scale gives a tick. A period of a timeline is cut to its unit
 * ("2025-01" for a month); other dates are written alike, midnight with its time
 * if another category has one (`dateCategoryFormatOf`).
 * Undefined for other axes, and for a tick that is no date (NULL).
 */
export function dateCategoryLabelOf(
  options: any,
  axis: 'x' | 'y',
): ((value: unknown) => string | undefined) | undefined {
  const declared = getCategoryAxes(options)?.[axis];
  const part = timelinePartOf(declared?.field);
  if (!declared || !isCategoricalAxis(options, axis)) return undefined;
  if (!part && !declared.values.some((value: unknown) => value instanceof Date)) return undefined;
  const formatDate = dateCategoryFormatOf(declared.values, declared.field, declared.datesHaveTimes);
  const { type, domain } = options[axis];
  const keyOf = (value: unknown) => (value instanceof Date ? value.getTime() : value);
  // The domain of a band scale can hold text made from the dates.
  const periodByTick = type === 'band' && Array.isArray(domain) && domain.length === declared.values.length
    ? new Map(domain.map((entry: unknown, index: number) => [keyOf(entry), declared.values[index]]))
    : undefined;
  return (value) => {
    // The ticks of sized heatmap cells are positions.
    const period = type !== 'band'
      ? declared.values[Math.round(Number(value))]
      : periodByTick ? periodByTick.get(keyOf(value)) : value;
    if (part) return formatTimelineValue(period, part) ?? undefined;
    return period instanceof Date ? formatDate(period) : undefined;
  };
}

/**
 * The category labels of an axis before they are cut: its raw values, ranges
 * for bins, or the periods of a timeline. Undefined for other axes. Sized
 * heatmap cells have a numeric scale; their categories are declared.
 */
export function categoryLabelsOf(options: any, axis: 'x' | 'y'): any[] | undefined {
  if (!isCategoricalAxis(options, axis)) return undefined;
  const { type, domain } = options[axis];
  const declared = getCategoryAxes(options)?.[axis];
  const isBand = type === 'band' && Array.isArray(domain);
  const values = isBand ? domain : declared?.values;
  const dateLabel = dateCategoryLabelOf(options, axis);
  if (dateLabel) return values?.map((value: unknown, index: number) => dateLabel(isBand ? value : index) ?? value);
  const binWidth = declared?.field.binWidth;
  return binWidth === undefined ? values : values?.map((value) => formatBin(value, binWidth) ?? value);
}

/** Whether the ticks of an axis are categories, whatever its scale is (see `__discreteAxes` in heatmapChart). */
export function isCategoricalAxis(options: any, axis: 'x' | 'y'): boolean {
  return options?.[axis]?.type === 'band' || options?.__discreteAxes?.[axis] === true;
}

/**
 * Pixel width of axis-tick text. Primary path measures real glyph widths at the
 * approximate axis font size; falls back to a character-count estimate when no
 * canvas context is available (jsdom/SSR).
 */
export function estimateTextPx(text?: string): number {
  if (!text) return 0;
  const measured = measureTextPx(text, APPROX_AXIS_FONT_PX);
  if (measured !== null) return measured;
  return Math.ceil(text.length * TEXT_PX_PER_CHAR);
}

// Plot draws the numbers of an axis with equally wide digits (tabular-nums). A
// canvas measures the proportional ones, which are narrower in Montserrat.
const TABULAR_DIGIT_WIDTH_EM = 0.7;

/** Pixel width of a number or a date on a continuous axis. */
export function estimateAxisNumberPx(text: string): number {
  const digits = text.replace(/\D/g, '').length;
  return Math.ceil(digits * TABULAR_DIGIT_WIDTH_EM * APPROX_AXIS_FONT_PX) + estimateTextPx(text.replace(/\d/g, ''));
}

/** Pixel width of category text at a font size. */
export function estimateTextPxForFont(text: string, fontSize: number): number {
  if (!text) return 0;
  const measured = measureTextPx(text, fontSize);
  if (measured !== null) return measured;
  return Math.ceil(text.length * fontSize * 0.6);
}

// Zoom Facet reserves a wider left gutter for band (categorical) Y axes than the
// grid does: the dialog is large, so we can afford to show more of long labels
// before falling back to ellipsis.
const ZOOM_BAND_Y_FONT_PX = 14;
const ZOOM_BAND_Y_MIN_MARGIN_PX = 48;
const ZOOM_BAND_Y_MAX_MARGIN_PX = 220;
const ZOOM_BAND_Y_PADDING_PX = 12;

/**
 * Size the left margin (and Observable Plot `lineWidth`, in ems) for a band Y
 * axis in the Zoom Facet dialog. The margin fits the longest raw category label
 * at `fontSizePx`, clamped to a sensible min/max; `lineWidthEm` matches the
 * reserved text width so Plot ellipses overflow with "…" instead of hard-clipping.
 */
export function computeZoomBandYAxis(
  labels: unknown[] | undefined,
  fontSizePx: number = ZOOM_BAND_Y_FONT_PX,
): { marginPx: number; lineWidthEm: number } {
  const longest = Array.isArray(labels)
    ? labels.reduce<number>(
        (max, value) => Math.max(max, estimateTextPxForFont(String(value ?? ''), fontSizePx)),
        0,
      )
    : 0;
  const marginPx = Math.min(
    ZOOM_BAND_Y_MAX_MARGIN_PX,
    Math.max(ZOOM_BAND_Y_MIN_MARGIN_PX, longest + ZOOM_BAND_Y_PADDING_PX),
  );
  const lineWidthEm = Math.max(3, (marginPx - ZOOM_BAND_Y_PADDING_PX) / fontSizePx);
  return { marginPx, lineWidthEm };
}

// Zoom Facet band-X (vertical charts): horizontal single-line ellipsis.
// Multi-line wrapping was abandoned (Plot textOverflow/lineWidth is unreliable
// for wrap). lineWidth is sized from an assumed dialog width / category count.
const ZOOM_BAND_X_FONT_PX = 14;
const ZOOM_BAND_X_MARGIN_BOTTOM_PX = 50;
const ZOOM_BAND_X_ASSUMED_PLOT_WIDTH_PX = 900;
const ZOOM_BAND_X_SIDE_GUTTER_PX = 100;
const ZOOM_BAND_X_MIN_LINE_WIDTH_EM = 3;

/**
 * Bottom margin + Plot lineWidth (ems) for horizontal band-X tick ellipsis in Zoom.
 */
export function computeZoomBandXAxis(
  categoryCount: number = 1,
  fontSizePx: number = ZOOM_BAND_X_FONT_PX,
  plotWidthPx: number = ZOOM_BAND_X_ASSUMED_PLOT_WIDTH_PX,
): {
  marginBottomPx: number;
  lineWidthEm: number;
} {
  const count = Math.max(1, categoryCount);
  const usablePx = Math.max(120, plotWidthPx - ZOOM_BAND_X_SIDE_GUTTER_PX);
  const bandWidthPx = Math.max(24, usablePx / count);
  const lineWidthEm = Math.max(ZOOM_BAND_X_MIN_LINE_WIDTH_EM, bandWidthPx / fontSizePx);
  return { marginBottomPx: ZOOM_BAND_X_MARGIN_BOTTOM_PX, lineWidthEm };
}

const ZOOM_ROTATED_FONT_PX = 10;

/** Axis options for upright labels in Zoom if they do not fit next to each other, otherwise undefined. */
export function computeZoomRotatedLabels(
  labels: unknown[] = [],
): { tickRotate: number; fontSize: number; marginBottom: number; lineWidth: number } | undefined {
  const longestPx = (fontSize: number) =>
    Math.max(0, ...labels.map((label) => estimateTextPxForFont(String(label ?? ''), fontSize)));
  const bandWidthPx = (ZOOM_BAND_X_ASSUMED_PLOT_WIDTH_PX - ZOOM_BAND_X_SIDE_GUTTER_PX) / Math.max(1, labels.length);
  if (longestPx(ZOOM_BAND_X_FONT_PX) <= bandWidthPx) return undefined;
  const lengthPx = longestPx(ZOOM_ROTATED_FONT_PX);
  return {
    tickRotate: -90,
    fontSize: ZOOM_ROTATED_FONT_PX,
    // Below the labels there is the name of the axis.
    marginBottom: lengthPx + 40,
    lineWidth: Math.ceil(lengthPx / ZOOM_ROTATED_FONT_PX) + 1,
  };
}

function shouldUseTableHorizontalFacetValues(style: FacetLeftValuesLabelStyle): boolean {
  return style.orientation === 'vertical' && (style.orientationByDepth?.length ?? 0) === 0;
}

export function getEffectiveFacetLabelStyles(
  facetLabelStyles: FacetLabelStyles | undefined,
  globalChartType: UserChartType | null | undefined,
): FacetLabelStyles | undefined {
  if (!facetLabelStyles || globalChartType !== 'table-refactor') {
    return facetLabelStyles;
  }

  if (!shouldUseTableHorizontalFacetValues(facetLabelStyles.leftValues)) {
    return facetLabelStyles;
  }

  return {
    ...facetLabelStyles,
    leftValues: {
      ...facetLabelStyles.leftValues,
      orientation: 'horizontal',
    },
  };
}

// Cross-axis extent of a single line of header text: the line box plus the
// ~4px padding the header bands render with (`padding: '2px 6px'` on the top
// band, `'4px 2px'` on the left one). 1.3em covers the browser's `normal`
// line-height across the fallback font stack with a little slack; at the
// default 12px it yields exactly the 20px bands the grid used before header
// sizing became font-aware, so existing charts do not shift.
export const FACET_HEADER_LINE_HEIGHT_EM = 1.3;
const FACET_HEADER_PADDING_PX = 4;

// Auto-sized header bands are capped so a long "Dim A | Dim B | Dim C" title
// cannot claim an unbounded slice of the chart area. Mirrors
// MAX_FACET_LEFT_VALUE_AUTO_WIDTH_PX for value tracks; the text clips with a
// title tooltip for the full string.
const MAX_FACET_HEADER_AUTO_PX = 200;

function facetHeaderLinePx(fontSize: number): number {
  return Math.ceil(fontSize * FACET_HEADER_LINE_HEIGHT_EM) + FACET_HEADER_PADDING_PX;
}

function estimateHeaderWidthPx(text: string, style: FacetHeaderLabelStyle): number {
  const fontSize = style.fontSize;
  if (style.orientation === 'vertical') {
    // Vertical text runs down the band, so its width is one line box.
    return facetHeaderLinePx(fontSize);
  }
  return Math.min(estimateTextPxForFont(text, fontSize) + 12, MAX_FACET_HEADER_AUTO_PX);
}

/**
 * Height of the top header band for one title. Mirrors `estimateHeaderWidthPx`
 * with the axes swapped: horizontal text is one line box tall, vertical text is
 * as tall as the string is long.
 */
function estimateHeaderTrackHeightPx(text: string, style: FacetHeaderLabelStyle): number {
  const fontSize = style.fontSize;
  if (style.orientation === 'vertical') {
    return Math.min(
      Math.max(facetHeaderLinePx(fontSize), estimateTextPxForFont(text, fontSize) + 8),
      MAX_FACET_HEADER_AUTO_PX,
    );
  }
  return facetHeaderLinePx(fontSize);
}

function estimateTopTrackHeightPx(
  text: string,
  fontSize: number,
  orientation: 'horizontal' | 'vertical' | 'angled',
): number {
  if (orientation === 'vertical') {
    return Math.max(Math.ceil(fontSize * 1.8 + 8), estimateTextPxForFont(text, fontSize) + 8);
  }
  if (orientation === 'angled') {
    return Math.max(Math.ceil(fontSize * 1.8 + 8), Math.ceil(estimateTextPxForFont(text, fontSize) * 0.75) + 8);
  }
  return Math.ceil(fontSize * 1.8 + 8);
}

function estimateLeftTrackWidthPx(
  text: string,
  fontSize: number,
  orientation: 'horizontal' | 'vertical',
): number {
  if (orientation === 'vertical') {
    return Math.ceil(fontSize * 1.8 + 8);
  }
  return Math.min(estimateTextPxForFont(text, fontSize) + 12, MAX_FACET_LEFT_VALUE_AUTO_WIDTH_PX);
}

export function computeAutoFacetLeftHeaderWidth(
  fieldLabels: string[],
  style: FacetHeaderLabelStyle,
  fallbackSize: number,
): number {
  if (fieldLabels.length === 0) return fallbackSize;
  return fieldLabels.reduce((maxWidth, label) => {
    return Math.max(maxWidth, estimateHeaderWidthPx(label, style));
  }, fallbackSize);
}

export function computeAutoFacetTopHeaderHeight(
  fieldLabels: string[],
  style: FacetHeaderLabelStyle,
  fallbackSize: number,
): number {
  if (fieldLabels.length === 0) return fallbackSize;
  return fieldLabels.reduce((maxHeight, label) => {
    return Math.max(maxHeight, estimateHeaderTrackHeightPx(label, style));
  }, fallbackSize);
}

export function computeAutoFacetTopValueHeights(
  levels: Array<{ values: any[]; field?: Field }>,
  style: FacetTopValuesLabelStyle,
  fallbackSize: number,
): number[] {
  return levels.map((level, depthIndex) => {
    const orientation = style.orientationByDepth?.[depthIndex] ?? style.orientation;
    const format = facetValueFormatOf(level.values, level.field);
    const longest = level.values.reduce((maxHeight, value) => {
      const label = format(value);
      return Math.max(maxHeight, estimateTopTrackHeightPx(label, style.fontSize, orientation));
    }, 0);
    return Math.max(fallbackSize, longest || 0);
  });
}

export function computeAutoFacetLeftValueWidths(
  levels: Array<{ values: any[]; field?: Field }>,
  style: FacetLeftValuesLabelStyle,
  fallbackSize: number,
): number[] {
  return levels.map((level, depthIndex) => {
    const orientation = style.orientationByDepth?.[depthIndex] ?? style.orientation;
    const format = facetValueFormatOf(level.values, level.field);
    const longest = level.values.reduce((maxWidth, value) => {
      const label = format(value);
      return Math.max(maxWidth, estimateLeftTrackWidthPx(label, style.fontSize, orientation));
    }, 0);
    return Math.max(fallbackSize, longest || 0);
  });
}

/** The distance Plot aims for between two ticks, in units of the domain, on a Y axis of this height. */
function roughYTickStep(a: number, b: number, heightPx: number): number {
  return (Math.abs(b - a) * Y_TICK_SPACING_PX) / Math.max(1, heightPx);
}

/**
 * Pixel width of the labels of a date axis. They put the time and the date on
 * separate lines (formatDateAxisTick, and Plot's own format), so the widest line
 * is a full date, or a time with milliseconds once the ticks are that close.
 */
function estimateDateTickPx([a, b]: any[], heightPx: number): number {
  const step = roughYTickStep(new Date(a).getTime(), new Date(b).getTime(), heightPx);
  return estimateAxisNumberPx(step < 1000 ? '00:00:00.000' : '0000-00-00');
}

/** The round numbers inside a domain that Plot puts ticks at, on a Y axis of this height. */
function yTickValues([a, b]: [number, number], heightPx: number): number[] {
  const rough = roughYTickStep(a, b, heightPx);
  if (!(rough > 0)) return [];
  // The nearest round step, as in d3's `ticks`. It can be finer than the rough one.
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const size = rough / magnitude;
  const step = magnitude * (size < Math.sqrt(2) ? 1 : size < Math.sqrt(10) ? 2 : size < Math.sqrt(50) ? 5 : 10);
  const first = Math.ceil(Math.min(a, b) / step);
  const last = Math.floor(Math.max(a, b) / step);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

/**
 * Calculate dynamic Y-axis gutter width based on label content. `rowHeights` are
 * those the axes are drawn with: a taller axis has more ticks, with longer labels.
 */
export function computeDynamicYAxisGutterPx(
  grid: GridResultModel | null,
  rows: number,
  overrideWidthPx: number | null,
  categoryFontSize: number = DEFAULT_CATEGORY_FONT_PX,
  rowHeights: number[] = [],
): number {
  if (usesOnlyAxislessRenderers(grid)) return 0;
  if (overrideWidthPx !== null) return Math.max(MIN_Y_AXIS_GUTTER_PX, overrideWidthPx);

  let maxWidth = MIN_Y_AXIS_GUTTER_PX;
  for (let r = 0; r < rows; r++) {
    const sample = getPlotGridCellAtRow(grid, r);
    const yOpts: any = sample?.content.options?.y || {};
    const yDomain = yOpts?.domain as any;
    const categories = categoryLabelsOf(sample?.content.options, 'y');
    let tickWidth = 0;
    if (categories) {
      // Categorical axis: size from raw domain values (not tickFormat). tickFormat is
      // derived from the measured gutter, so using it here would shrink the gutter each
      // render until labels disappear.
      const longest = Math.min(estimateLongestTickPx(categories, categoryFontSize), Y_AXIS_BAND_LINE_WIDTH_EM * categoryFontSize);
      tickWidth = longest + 10; // padding
    } else if (Array.isArray(yDomain) && yDomain.length === 2 && (yOpts.type === 'utc' || yDomain[0] instanceof Date)) {
      tickWidth = estimateDateTickPx(yDomain, rowHeights[r] ?? MIN_GRID_ROW_PX) + Y_AXIS_TICK_ALLOWANCE_PX;
    } else if (Array.isArray(yDomain) && yDomain.length === 2) {
      // Numeric axis: the endpoints, and the ticks between them
      // (ObservablePlot generates them). Numbers are sized with the same compact
      // formatter the axis renders with, so the gutter matches the actual
      // "2M"-style labels rather than the raw "2000000". An axis with its own
      // format (percent) uses that.
      const [a, b] = yDomain;
      const formatTick = typeof yOpts.tickFormat === 'function' ? yOpts.tickFormat : numericTickFormatFor(yDomain);
      const labelOf = (v: any): string =>
        typeof v === 'number' && Number.isFinite(v) ? formatTick(v) : String(v);
      // The labels between the ends can be longer than theirs: "0" and "6K", but "5.5K".
      let ticks: number[] = [];
      if (isContinuousNumericDomain(yDomain)) {
        // A rank axis brings its own ticks.
        ticks = typeof yOpts.ticks?.range === 'function'
          ? yOpts.ticks.range(a, b)
          : yTickValues([a, b], rowHeights[r] ?? MIN_GRID_ROW_PX);
      }
      tickWidth = Math.max(...[a, b, ...ticks].map((v) => estimateAxisNumberPx(labelOf(v)))) + Y_AXIS_TICK_ALLOWANCE_PX;
    }
    const rowWidth = Math.max(MIN_Y_AXIS_GUTTER_PX, tickWidth);
    if (rowWidth > maxWidth) maxWidth = rowWidth;
  }
  return maxWidth;
}

/** Room for the text of a rotated category label, at most. */
const maxXCategoryLabelPx = (fontSize: number) => X_AXIS_BAND_LINE_WIDTH_EM * fontSize;
/** Tick mark and padding below it, in the X gutter. */
const X_CATEGORY_TICK_ALLOWANCE_PX = 14;

/**
 * The length category labels of an X axis are cut to. A rotated label runs down
 * the gutter; a horizontal one does not, so its length has nothing to do with
 * the gutter's height.
 */
export function xCategoryLabelRoomPx(
  gutterPx: number,
  fontSize: number = DEFAULT_CATEGORY_FONT_PX,
  orientation: XAxisLabelStyle['categoryOrientation'] = 'vertical',
): number {
  return orientation === 'horizontal'
    ? Math.max(gutterPx, X_CATEGORY_TICK_ALLOWANCE_PX + maxXCategoryLabelPx(fontSize))
    : gutterPx;
}

/**
 * Calculate dynamic X-axis gutter height based on label content
 */
export function computeDynamicXAxisGutterPx(
  grid: GridResultModel | null,
  columns: number,
  overrideHeightPx: number | null,
  categoryFontSize: number = DEFAULT_CATEGORY_FONT_PX,
  categoryOrientation: XAxisLabelStyle['categoryOrientation'] = 'vertical',
): number {
  if (usesOnlyAxislessRenderers(grid)) return 0;
  if (overrideHeightPx !== null) return Math.max(24, overrideHeightPx);

  let maxHeight = 24; // baseline
  for (let c = 0; c < columns; c++) {
    const sample = getPlotGridCellAtCol(grid, c);
    const xOpts: any = sample?.content.options?.x || {};
    const xType = xOpts?.type;
    const categories = categoryLabelsOf(sample?.content.options, 'x');
    let height = 24;
    if (categories) {
      const oneLinePx = Math.max(30, Math.ceil(12 + categoryFontSize * 1.3));
      height = categoryOrientation === 'horizontal'
        ? oneLinePx
        : Math.max(oneLinePx, X_CATEGORY_TICK_ALLOWANCE_PX + Math.min(
            estimateLongestTickPx(categories, categoryFontSize),
            maxXCategoryLabelPx(categoryFontSize),
          ));
    } else if (xType === 'utc') {
      // time ticks may carry the date on a second line (formatDateAxisTick)
      height = 38;
    } else {
      // numeric, modest ticks
      height = 30;
    }
    if (height > maxHeight) maxHeight = height;
  }
  return maxHeight;
}

/** Default Y-axis label style for backwards compatibility */
const DEFAULT_Y_AXIS_LABEL_STYLE: YAxisLabelStyle = {
  fontSize: 10,
  orientation: 'vertical',
  widthPx: null,
};

const DEFAULT_X_AXIS_LABEL_STYLE: XAxisLabelStyle = {
  fontSize: 10,
  orientation: 'horizontal',
  categoryOrientation: 'vertical',
  heightPx: null,
};

/** Minimum width for Y-axis label column */
export const MIN_Y_LABEL_COL_PX = 16;
const MAX_X_LABEL_ROW_AUTO_PX = 200;

/**
 * Calculate dynamic Y-label column width based on label length and available row height.
 * Supports configurable orientation and manual width override.
 */
export function computeDynamicYLabelColPx(
  grid: GridResultModel | null,
  rowHeightPx: number,
  labelStyle?: YAxisLabelStyle
): number {
  // Axis-less charts (e.g. pie) normally need no Y-label column, but a pie with
  // its measure on the Y axis still wants the shared left-side label header.
  if (usesOnlyAxislessRenderers(grid) && !gridHasPieAxisLabels(grid, 'y')) return 0;
  const style = labelStyle || DEFAULT_Y_AXIS_LABEL_STYLE;

  // If manual width override is set, use it directly
  if (style.widthPx !== null) {
    return style.widthPx;
  }

  const rows = grid?.layout.rows || 1;
  let maxLabelWidth = MIN_Y_LABEL_COL_PX;

  const fontSize = style.fontSize;
  const LINE_HEIGHT = 1.2;
  const CHAR_WIDTH_RATIO = 0.6; // Approximate character width relative to font size

  for (let r = 0; r < rows; r++) {
    const yLabel = getYAxisLabelAtRow(grid, r);

    if (yLabel && yLabel.length > 0) {
      let requiredWidth: number;

      if (style.orientation === 'horizontal') {
        const charWidth = fontSize * CHAR_WIDTH_RATIO;
        requiredWidth = yLabel.length * charWidth + 8; // Add padding
      } else {
        if (rowHeightPx > 0) {
          const charHeight = fontSize;
          const charsPerColumn = Math.max(1, Math.floor(rowHeightPx / charHeight));
          const requiredColumns = Math.ceil(yLabel.length / charsPerColumn);
          requiredWidth = requiredColumns * fontSize * LINE_HEIGHT;
        } else {
          requiredWidth = fontSize * LINE_HEIGHT;
        }
      }

      if (requiredWidth > maxLabelWidth) {
        maxLabelWidth = requiredWidth;
      }
    }
  }

  return Math.ceil(maxLabelWidth);
}

/**
 * Height of the bottom X field-name row. Manual `heightPx` wins; otherwise
 * size from the longest field name and the chosen orientation (horizontal is
 * a single line; vertical/angled grow with the label).
 */
export function computeDynamicXLabelRowPx(
  grid: GridResultModel | null,
  labelStyle?: XAxisLabelStyle,
): number {
  if (usesOnlyAxislessRenderers(grid) && !gridHasPieAxisLabels(grid, 'x')) return 0;
  const style = labelStyle || DEFAULT_X_AXIS_LABEL_STYLE;

  if (style.heightPx != null) {
    return Math.max(X_LABEL_ROW_PX, style.heightPx);
  }

  const columns = grid?.layout.columns || 1;
  let maxHeight = X_LABEL_ROW_PX;
  for (let c = 0; c < columns; c++) {
    const xLabel = getXAxisLabelAtCol(grid, c);
    if (!xLabel) continue;
    maxHeight = Math.max(
      maxHeight,
      estimateTopTrackHeightPx(xLabel, style.fontSize, style.orientation),
    );
  }
  return Math.min(MAX_X_LABEL_ROW_AUTO_PX, Math.ceil(maxHeight));
}

/**
 * Calculate row height based on available space and number of rows
 */
export function calculateRowHeight(available: number, rowsForSizing: number): number {
  const r = Math.max(1, rowsForSizing);
  if (available > 0) {
    return Math.max(MIN_GRID_ROW_PX, Math.floor(available / r));
  }
  return MIN_GRID_ROW_PX;
}

/**
 * Smallest size of a flexible ('fr') track. Heatmaps fill their space down to
 * the per-category floor they emit instead of the generic facet floor.
 */
export function getFillTrackFloors(
  layout: GridLayoutModel | undefined,
  globalChartType?: UserChartType | null,
): { minColumnPx: number; minRowPx: number } {
  if (globalChartType !== 'heatmap') {
    return { minColumnPx: MIN_GRID_COLUMN_PX, minRowPx: MIN_GRID_ROW_PX };
  }
  const { minWidth, minHeight } = getUniformCellSizeConstraints(layout);
  return { minColumnPx: minWidth, minRowPx: minHeight };
}

/**
 * Calculate total content width based on column configuration
 */
export function computeTotalContentWidth(
  columns: number,
  columnSizes: Array<number | 'fr'> | undefined,
  userCellWidth: number | null,
  minColumnPx: number
): number {
  if (userCellWidth !== null) {
    return columns * userCellWidth;
  }

  if (!columnSizes || columnSizes.length === 0) {
    return columns * minColumnPx;
  }

  let sum = 0;
  for (let i = 0; i < Math.min(columns, columnSizes.length); i++) {
    const c = columnSizes[i];
    sum += typeof c === 'number' ? c : minColumnPx;
  }
  return sum;
}

/**
 * Generate CSS grid template columns string
 */
export function generateColumnTemplate(
  layoutType: string,
  columns: number,
  columnSizes: Array<number | 'fr'> | undefined,
  userCellWidth: number | null,
  minColumnPx: number
): string {
  if (userCellWidth !== null) {
    return `repeat(${columns}, ${userCellWidth}px)`;
  }

  if (layoutType === 'vertical') {
    return `minmax(${minColumnPx}px, 1fr)`;
  }

  if (columnSizes && columnSizes.length > 0) {
    return columnSizes
      .slice(0, columns)
      .map((c) => (typeof c === 'number' ? `${c}px` : `minmax(${minColumnPx}px, 1fr)`))
      .join(' ');
  }

  return `repeat(${columns}, minmax(${minColumnPx}px, 1fr))`;
}

/**
 * Infer row sizes from grid cells or use calculated height
 */
export function inferRowSizes(
  grid: GridResultModel | null,
  rows: number,
  rowSizes: Array<number | 'fr'> | undefined,
  userCellHeight: number | null,
  calculatedRowHeightPx: number
): Array<number | 'fr'> {
  if (userCellHeight !== null) {
    return Array(rows).fill(userCellHeight);
  }

  const sizes: Array<number | 'fr'> = [];
  for (let r = 0; r < rows; r++) {
    const sample = getPlotGridCellAtRow(grid, r);
    const h = (sample?.content.options as any)?.height;
    sizes.push(
      typeof h === 'number'
        ? h
        : rowSizes && typeof rowSizes[r] === 'number'
          ? (rowSizes[r] as number)
          : calculatedRowHeightPx
    );
  }
  return sizes;
}

/**
 * Convert row sizes to CSS grid template rows string
 */
export function generateRowTemplate(
  rowSizes: Array<number | 'fr'>,
  calculatedRowHeightPx: number
): string {
  return rowSizes
    .map((h) => (typeof h === 'number' ? `${h}px` : `${calculatedRowHeightPx}px`))
    .join(' ');
}

/**
 * Convert row sizes to actual pixel heights
 */
export function getActualRowHeights(
  rowSizes: Array<number | 'fr'>,
  calculatedRowHeightPx: number
): number[] {
  return rowSizes.map((h) => (typeof h === 'number' ? h : calculatedRowHeightPx));
}

function resolveFacetTrackSize(
  depthOverride: number | null | undefined,
  sharedOverride: number | null,
  fallbackSize: number,
): number {
  return depthOverride ?? sharedOverride ?? fallbackSize;
}

function getFallbackTrackSize(
  fallbackSize: number | number[],
  depthIndex: number,
): number {
  return Array.isArray(fallbackSize) ? fallbackSize[depthIndex] ?? 0 : fallbackSize;
}

export function resolveFacetTopValueHeights(
  depthCount: number,
  style: FacetTopValuesLabelStyle | undefined,
  fallbackSize: number | number[],
): number[] {
  return Array.from({ length: depthCount }, (_, depthIndex) =>
    resolveFacetTrackSize(
      style?.heightPxByDepth?.[depthIndex],
      style?.heightPx ?? null,
      getFallbackTrackSize(fallbackSize, depthIndex),
    )
  );
}

export function resolveFacetLeftValueWidths(
  depthCount: number,
  style: FacetLeftValuesLabelStyle | undefined,
  fallbackSize: number | number[],
): number[] {
  return Array.from({ length: depthCount }, (_, depthIndex) =>
    resolveFacetTrackSize(
      style?.widthPxByDepth?.[depthIndex],
      style?.widthPx ?? null,
      getFallbackTrackSize(fallbackSize, depthIndex),
    )
  );
}

export function sumTrackSizes(trackSizes: number[]): number {
  return trackSizes.reduce((sum, size) => sum + size, 0);
}

export interface PlotGridSizingStyleConfig {
  plotTemplateColumns: string;
  plotRowsSpec: string;
  totalContentWidthPx: number;
  columnSizes: Array<number | 'fr'> | undefined;
}

/**
 * Shared CSS Grid sizing for the visible plot grid and its hidden sizing mirror.
 * Keeping this centralized prevents resize measurement drift between the two.
 */
export function buildPlotGridSizingStyle(config: PlotGridSizingStyleConfig): CSSProperties {
  const hasFlexibleColumns = !config.columnSizes || config.columnSizes.some((c) => typeof c !== 'number');

  return {
    display: 'grid',
    gridTemplateColumns: config.plotTemplateColumns,
    gridTemplateRows: config.plotRowsSpec,
    minWidth: `${config.totalContentWidthPx}px`,
    width: hasFlexibleColumns ? '100%' : `${config.totalContentWidthPx}px`,
  };
}
