// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
// Central layout constants for chart grid and intrinsic sizing
import type { DistributionVariant, UserChartType } from '../types';
import { T } from '../theme/tokens';
import {
  SPLIT_LINE_ACTIVE_CSS,
  SPLIT_LINE_ACTIVE_THICKNESS_PX,
  SPLIT_LINE_DRAGGING_CSS,
} from '../components/Layout/layoutTokens';

export const MIN_GRID_COLUMN_PX = 120;
export const MIN_GRID_ROW_PX = 120;

// Fixed bar thickness step for categorical axis sizing in bar charts
export const BAR_STEP_PX = 40;

// Minimum bar thickness step when resizing down (allows shrinking bars)
// Minimum resize size = categories * MIN_BAR_STEP_PX
export const MIN_BAR_STEP_PX = 15;

// Default chart color used across all chart types
export const DEFAULT_CHART_COLOR = 'steelblue';
export const DEFAULT_AREA_FILL_OPACITY = 0.28;
export const MIN_AREA_FILL_OPACITY = 0.05;
export const MAX_AREA_FILL_OPACITY = 0.8;

// Default color scheme for categorical color encoding
// Using Paired for better support of many categories (12 distinct paired colors)
export const DEFAULT_COLOR_SCHEME = 'Paired' as const;

// Shared ratios and paddings for domains and band scales
export const DOMAIN_PAD_RATIO = 0.05;
export const BAND_PADDING = 0.1;

/** The length histograms should have at most along their bins, all facets together, so that their whole shape can be seen. */
const HISTOGRAM_LENGTH_PX = { x: 800, y: 500 } as const;
/** Bars of a histogram do not get narrower than a line of its labels. */
const MIN_HISTOGRAM_BAR_STEP_PX = 12;

/** Pixels per bin of a histogram: the usual ones, less with many bins along the axis. */
export function histogramBarStepPx(axis: 'x' | 'y', binCount: number): number {
  return Math.min(BAR_STEP_PX, Math.max(MIN_HISTOGRAM_BAR_STEP_PX, HISTOGRAM_LENGTH_PX[axis] / binCount));
}

// Minimum track multipliers and series panes
export const MIN_BAND_TRACKS = 1; // Minimum number of band steps to allocate
export const MIN_SERIES_PANES = 1; // Minimum panes when splitting series per facet

// Grid visual constants
/**
 * Every facet/cell divider, axis-gutter separator and the plot-bottom boundary.
 *
 * All ~18 call sites interpolate this into an inline style or `sx`, so pointing
 * it at a token themes the whole grid without touching any of them. The sage
 * green is preserved as its own token rather than folded into a generic border
 * colour — no rationale for the hue was recorded anywhere, so this keeps the
 * decision reversible instead of quietly changing it.
 */
export const GRID_DIVIDER_COLOR = T.chartGridDivider;
export const NAMES_BAND_LEFT_PX = 20;
export const VALUES_BAND_LEFT_PX = 20;
export const VALUES_BAND_TOP_PX = 20;
export const X_LABEL_ROW_PX = 20;

/**
 * Measure the platform's scrollbar thickness once (px). Returns 0 for overlay
 * scrollbars (e.g. macOS default) and when no DOM is available (SSR/jsdom).
 */
function measureScrollbarWidth(): number {
  if (typeof document === 'undefined' || !document.body) return 0;
  try {
    const outer = document.createElement('div');
    outer.style.position = 'absolute';
    outer.style.visibility = 'hidden';
    outer.style.overflow = 'scroll';
    outer.style.width = '100px';
    outer.style.height = '100px';
    document.body.appendChild(outer);
    const width = outer.offsetWidth - outer.clientWidth;
    document.body.removeChild(outer);
    return width > 0 ? width : 0;
  } catch {
    return 0;
  }
}

// Reserve space for the scrollbars in the three-layer scrolling grid. Use the
// measured platform scrollbar thickness, but never less than the historical
// defaults so layouts on overlay-scrollbar platforms (macOS) and in test
// environments (jsdom measures 0) stay unchanged, while classic-scrollbar
// platforms (Windows ~17px) no longer under-reserve and clip content.
const MEASURED_SCROLLBAR_PX = measureScrollbarWidth();
export const VERTICAL_SCROLLBAR_GUTTER_PX = Math.max(MEASURED_SCROLLBAR_PX, 14);
export const HORIZONTAL_SCROLLBAR_GUTTER_PX = Math.max(MEASURED_SCROLLBAR_PX, 16);

// Table-refactor (table chart type) layout constants.
// Compact bands and short rows so a table with many discrete tuples is
// readable at a glance — closer to a Tableau text-table than to a chart.
export const MIN_NON_PLOT_GRID_ROW_PX = 28;
// Table-refactor resize floor. Tables (especially in symbol mode) benefit from
// very dense cells, so they can shrink far below the generic facet cell floor
// (`MIN_CELL_WIDTH_PX` / `MIN_CELL_HEIGHT_PX`). The default row height stays at
// `MIN_NON_PLOT_GRID_ROW_PX`; these only bound interactive shrink-resize.
export const TABLE_MIN_CELL_WIDTH_PX = 5;
export const TABLE_MIN_CELL_HEIGHT_PX = 5;
// Default width of a table column: as wide as its content and its header
// value need, between these two. A table does not stretch to fill the area;
// longer text is cut with an ellipsis, and the column can be dragged wider.
export const TABLE_DEFAULT_CELL_WIDTH_PX = 64;
export const TABLE_MAX_AUTO_CELL_WIDTH_PX = 240;
export const TABLE_NAMES_BAND_LEFT_PX = 88;
export const TABLE_VALUES_BAND_LEFT_PX = 96;
// Max auto-computed width for horizontal left-value columns. Prevents very long
// category names from pushing the label area off screen; text is clipped with
// a title tooltip for the full value.
export const MAX_FACET_LEFT_VALUE_AUTO_WIDTH_PX = 200;
export const TABLE_VALUES_BAND_TOP_PX = 18;
// Minimum height of the table grid's top facet-header band (the "Dim A | Dim B"
// strip). Header bands are auto-sized from their font, and one 12px line only
// needs ~20px; tables kept the roomier 30px the old value-track formula gave
// them, so it is pinned here as a floor rather than left to drift.
export const TABLE_FACET_TOP_HEADER_PX = 30;
// Axis-measure value bands (Tableau "Measure Values"): a Y-measure renders as a
// value column of this width; an X-measure renders as a value row of this height.
export const TABLE_MEASURE_BAND_COL_PX = 88;
export const TABLE_MEASURE_BAND_ROW_PX = 28;

// Heatmap layout constants.
// Heatmaps fill their space with no upper bound. Per category, this is the
// floor both for that fill (below it the grid scrolls) and for manual resize.
export const HEATMAP_MIN_CELL_SIZE_PX = 4;

// Map chart minimum track sizes when using flexible (fr) grid sizing
export const MAP_MIN_WIDTH_PX = 200;
export const MAP_MIN_HEIGHT_PX = 120;

// Gridline resize handles. These draw themselves with raw inline styles (they
// sit on absolutely positioned gridlines), so they take var() strings rather
// than sx palette keys. Colors come from layoutTokens so a gridline handle
// reads as the same affordance as a panel split — they used to be a one-off
// green.
export const RESIZE_HANDLE_WIDTH = SPLIT_LINE_ACTIVE_THICKNESS_PX;
export const RESIZE_HANDLE_COLOR = SPLIT_LINE_ACTIVE_CSS;
export const RESIZE_HANDLE_HOVER_COLOR = SPLIT_LINE_DRAGGING_CSS;

// Min sizes for cell resize. Upper bound is intentionally unbounded: facet
// cells in practice never come close to a hard cap, and heatmaps (whose
// "cell" is the entire chart) benefit from being able to grow arbitrarily
// large when the user has many categories. Re-add an upper bound only if
// a concrete browser/rendering limit is observed.
export const MIN_CELL_WIDTH_PX = 50;
export const MIN_CELL_HEIGHT_PX = 50;
export const MIN_FACET_WIDTH_PX = 16;
export const MAX_FACET_WIDTH_PX = 800;
export const MIN_FACET_HEIGHT_PX = 16;
export const MAX_FACET_HEIGHT_PX = 400;

// Gantt chart constants
// Base pixels per data unit for intrinsic width calculation
// Future zoom will multiply this value (zoomLevel * GANTT_UNIT_PX)
export const GANTT_UNIT_PX = 10;
export const MIN_GANTT_WIDTH_PX = 200;
export const MAX_GANTT_WIDTH_PX = 10000;
// Minimum rendered bar length along the timeline, so short events stay visible when zoomed out
export const MIN_GANTT_BAR_PX = 2;

// Chart-specific default sizes for manualSize (1-50 range)
// These values represent "reasonable" defaults for each chart type.
// Keyed by the full `UserChartType` union so adding a new chart type forces a
// deliberate default here (compile error) rather than silently falling back.
export const SIZE_DEFAULTS_BY_CHART_TYPE: Record<UserChartType, number> = {
  scatter: 5,   // 5px dot radius
  line: 2,      // 2px stroke width
  bar: 40,      // Low band padding (thick bars)
  tick: 40,     // Low band padding (thick marks)
  gantt: 40,    // Low band padding (thick task bars)
  pie: 40,      // Large default radius within each cell
  cdf: 2,
  density: 2,
  heatmap: 40,  // Cells fill their band; size is not user-tweaked.
  map: 5,       // Dot radius on projected map
  'table-refactor': 8, // Symbol radius (px); ~π·8² ≈ 200 area, matching legacy default mark.
};

// Default for auto-detected or unknown chart types
export const SIZE_DEFAULT_FALLBACK = 10;

/** Dots of a beeswarm while there is enough space; they shrink to fit their band. */
export const BEESWARM_DOT_RADIUS = 3;

/** The default of manualSize: a radius for a beeswarm, a thickness for the other distribution charts. */
export function defaultManualSize(
  chartType: UserChartType | null | undefined,
  distributionVariant: DistributionVariant,
): number {
  if (chartType === 'tick' && distributionVariant === 'beeswarm') return BEESWARM_DOT_RADIUS;
  return (chartType && SIZE_DEFAULTS_BY_CHART_TYPE[chartType]) ?? SIZE_DEFAULT_FALLBACK;
}

/** Opacity of a Background field's colours: pale, as a tint behind the marks of a facet pane. */
export const DEFAULT_BACKGROUND_OPACITY = 0.12;
/** Where a measure on Background starts (table cells): a gradient this pale would hardly show. */
export const MEASURE_BACKGROUND_OPACITY = 0.6;
