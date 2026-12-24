// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Overlay Orchestrator
 *
 * Pure function that post-processes PlotOptions by appending statistical
 * overlay marks.  Never mutates the input — returns a new PlotOptions with
 * the extra marks appended.
 *
 * Integration: call `applyOverlays()` in coreGridGenerator / facetGenerator
 * right after `generatePairChartOptions()` returns.
 */

import * as Plot from '@observablehq/plot';
import { UserChartType } from '../../types';
import { CrosshairSpec, OverlayConfig, OverlayType, OverlayParams, OVERLAY_META, WORKS_ON_STACKED_SERIES } from './types';
import { buildLinearRegression } from './linearRegression';
import { buildMovingAverage } from './movingAverage';
import { buildDensity } from './density';
import { buildReferenceLines } from './referenceLines';
import { buildMarginalRug } from './marginalRug';
import { buildHexbin, HEXBIN_OPACITY_SCALE } from './hexbin';
import { buildCrosshair } from './crosshair';

// --- Builder registry -------------------------------------------------------

type OverlayBuilder = (
  data: any[],
  xCol: string,
  yCol: string,
  params: OverlayParams,
  orientation: 'x' | 'y',
  colorColumn?: string,
) => Plot.Markish;

const BUILDERS: Record<OverlayType, OverlayBuilder> = {
  linearRegression: buildLinearRegression,
  movingAverage: buildMovingAverage,
  density: buildDensity,
  referenceLines: buildReferenceLines,
  marginalRug: buildMarginalRug,
  hexbin: buildHexbin,
  crosshair: buildCrosshair,
};

/**
 * Plot-level scale options an overlay's marks rely on. Applied only when the
 * chart has not configured that scale itself.
 */
const SCALE_DEFAULTS: Partial<Record<OverlayType, Partial<Plot.PlotOptions>>> = {
  hexbin: { opacity: HEXBIN_OPACITY_SCALE as Plot.ScaleOptions },
};

/**
 * Overlays that decorate the plotted points rather than summarise the data.
 * They get the rows the chart actually renders (sampled, with normalised
 * values) instead of the raw cell data, so they match the points exactly and
 * their element indices resolve against the same array as the chart's marks
 * during highlight stamping.
 */
const USES_RENDERED_ROWS: ReadonlySet<OverlayType> = new Set<OverlayType>(['marginalRug', 'hexbin', 'crosshair']);

/** The rows the chart's marks bind — the same lookup `stampColorCategories` uses. */
function renderedRows(options: Plot.PlotOptions): any[] | undefined {
  const opts = options as any;
  return opts.__seriesHighlightData || opts.__customTooltip?.data;
}

// Build applicability lookup from OVERLAY_META
const APPLICABILITY: Record<OverlayType, ReadonlySet<UserChartType>> =
  Object.fromEntries(OVERLAY_META.map(m => [m.type, m.applicableTo])) as any;

// --- Public API -------------------------------------------------------------

export interface OverlayMeta {
  data: any[];
  xColumn: string;
  yColumn: string;
  chartType: UserChartType;
  /** Which axis carries the dependent (value) variable */
  orientation: 'x' | 'y';
  /** Column name of the active discrete color field (enables per-group regression) */
  colorColumn?: string;
  /**
   * The value-axis column of the marks when several series are stacked. Overlays
   * computed from the series' own values would be drawn in the wrong place.
   */
  stackedColumns?: { xColumn: string; yColumn: string };
}

/**
 * Append active overlay marks to existing PlotOptions.
 * Returns the original object unchanged when no overlays apply.
 */
export function applyOverlays(
  options: Plot.PlotOptions,
  overlays: OverlayConfig[],
  meta: OverlayMeta,
): Plot.PlotOptions {
  const active = overlays.filter(o => o.enabled);
  if (active.length === 0) return options;

  const { xColumn, yColumn } = meta.stackedColumns ?? meta;
  const extraMarks: Plot.Markish[] = [];
  let crosshair: CrosshairSpec | undefined;

  // Pre-sort data by the independent axis so the moving average
  // transform produces a smooth left-to-right line.
  const sortCol = meta.orientation === 'y' ? meta.xColumn : meta.yColumn;
  const sorted = [...meta.data].sort((a, b) => {
    const va = a[sortCol], vb = b[sortCol];
    // valueOf keeps a PreciseDate's µs, so same-millisecond points stay in order.
    if (va instanceof Date && vb instanceof Date) return va.valueOf() - vb.valueOf();
    if (va < vb) return -1;
    if (va > vb) return 1;
    return 0;
  });

  const scaleDefaults: Partial<Plot.PlotOptions> = {};
  // Suppress primary marks when an overlay that applies here requests it (an
  // enabled hexbin must not hide the bars of a bar chart it does not apply to).
  let shouldHideSource = false;

  for (const overlay of active) {
    const applicable = APPLICABILITY[overlay.type];
    if (!applicable?.has(meta.chartType)) continue;
    if (meta.stackedColumns && !WORKS_ON_STACKED_SERIES.has(overlay.type)) continue;

    const builder = BUILDERS[overlay.type];
    if (!builder) continue;

    if (overlay.hideSourceData) shouldHideSource = true;
    if (overlay.type === 'crosshair') {
      crosshair = {
        xColumn,
        yColumn,
        axes: overlay.params.crosshairAxes ?? 'both',
      };
    }
    for (const [key, value] of Object.entries(SCALE_DEFAULTS[overlay.type] ?? {})) {
      if ((options as any)[key] == null) (scaleDefaults as any)[key] = value;
    }

    // Stacked areas also bind zeros for gaps; their dots are the rows with data.
    const rendered = meta.stackedColumns ? (options as any).__customTooltip?.data : renderedRows(options);
    const rows = USES_RENDERED_ROWS.has(overlay.type) ? (rendered ?? meta.data) : sorted;
    extraMarks.push(
      builder(rows, xColumn, yColumn, overlay.params, meta.orientation, meta.colorColumn),
    );
  }

  if (extraMarks.length === 0) return options;

  const baseMasks = shouldHideSource ? [] : (options.marks || []);

  return {
    ...options,
    ...scaleDefaults,
    ...(crosshair && { __crosshair: crosshair }),
    marks: [...baseMasks, ...extraMarks],
  };
}
