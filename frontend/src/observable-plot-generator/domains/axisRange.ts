// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Fixed range of a value axis (`FieldOverrideState.axisRange`).
 *
 * Domains come from several places (shared domains, layers, lines harmonized
 * across facets), so the range is not built into them. Chart builders declare
 * their value axes with `declareValueAxis`; `applyAxisRanges` sets the ranges
 * once the whole grid exists, before a viewport is applied to it.
 */
import type * as Plot from '@observablehq/plot';
import { AxisRange, ValueAxisStart } from '../../types';
import { axisBreakMark } from '../utils/axisBreak';
import { flatMarks } from '../utils/plotMarks';
import { getViewportAxes } from '../viewport/chartViewport';

export interface ValueAxisInfo {
  /** The measure on this axis, or the Measure Values field: whose range it is. */
  fieldId: string;
  /** Absent while both ends are automatic. */
  range?: AxisRange;
  /** Where the axis starts without a range; `auto` when unset. */
  start?: ValueAxisStart;
  /** The axis can't have a range, as it does not show the measure's own values (indexed lines). */
  noRange?: boolean;
  /**
   * The marks stack or fill to zero, so the axis always includes it. After
   * `applyAxisRanges` this counts for the measure's axis in every cell.
   */
  keepsZero?: boolean;
  /** Bars are drawn: without zero in the range, a mark shows that the axis is cut. */
  drawsBars?: boolean;
  /**
   * The marks stack: whether the axis shows the shares of their parts (100%)
   * instead of their values. After `applyAxisRanges` it is absent if the chart
   * has no parts whose shares it could show.
   */
  shares?: boolean;
  /** Set by `applyAxisRanges` for an axis with a range: marks of this cell reach beyond it. */
  overflows?: boolean;
  /** Set by `applyAxisRanges`: the range leaves nothing to show, so it is not applied. */
  ignored?: boolean;
  /** Set by `applyAxisRanges`: the range is applied, but all values of all cells are outside. */
  showsNothing?: boolean;
  /** Set by `applyAxisRanges`: there are axes of other fields, too. */
  oneOfSeveral?: boolean;
}

export type ValueAxes = Partial<Record<'x' | 'y', ValueAxisInfo>>;

const VALUE_AXES_KEY = '__valueAxes';

export function declareValueAxis(options: Plot.PlotOptions, axis: 'x' | 'y', info: ValueAxisInfo): void {
  const target = options as any;
  const axes: ValueAxes = target[VALUE_AXES_KEY] ?? (target[VALUE_AXES_KEY] = {});
  axes[axis] = info;
}

/** The axis of a 100% chart. It does not show the measure's own values, so it has no range. */
export const shareAxis = (fieldId: string): ValueAxisInfo => ({ fieldId, noRange: true, keepsZero: true, shares: true });

export function getValueAxes(options: Plot.PlotOptions | undefined | null): ValueAxes | undefined {
  return (options as any)?.[VALUE_AXES_KEY];
}

/**
 * The domain with its fixed ends replaced. A range that leaves nothing to show
 * (a maximum below the automatic minimum) is not applied: the same `domain`
 * object comes back. Applying the same range again changes nothing.
 */
export function resolveAxisRange(
  domain: [number, number],
  range: AxisRange | undefined,
  keepsZero: boolean = false,
): [number, number] {
  if (!range) return domain;
  let min = range.min ?? domain[0];
  let max = range.max ?? domain[1];
  if (keepsZero) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  return min < max ? [min, max] : domain;
}

/** The numeric domain of an axis. Its ends are equal if there is only one value to show. */
function numericDomain(domain: unknown): [number, number] | null {
  if (!Array.isArray(domain) || domain.length !== 2 || !domain.every(Number.isFinite)) return null;
  return domain[0] <= domain[1] ? [domain[0], domain[1]] : null;
}

/**
 * From the lowest to the highest value drawn on an axis, as Plot draws it: with
 * stacks added up and bars starting at zero. Marks that clip themselves
 * (reference lines) don't count. Null if there is nothing to draw.
 */
function drawnExtent(options: Plot.PlotOptions, axis: 'x' | 'y'): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const mark of flatMarks(options)) {
    if (typeof mark.initialize !== 'function' || mark.clip) continue;
    const channels: any[] = Object.values(mark.initialize(undefined, undefined, options).channels);
    for (const { scale, value } of channels) {
      if (scale !== axis) continue;
      for (const v of Array.from(value ?? [])) {
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
    }
  }
  return min <= max ? [min, max] : null;
}

/**
 * Whether marks can reach beyond the end of the axis, so that whoever draws the
 * cell has to cut them there. True for every axis that can be panned; with a
 * fixed range only if this cell needs it, as a dot right at the end of the axis
 * would be cut in half.
 */
export function clipsAxis(options: Plot.PlotOptions | undefined | null, axis: 'x' | 'y'): boolean {
  return Boolean(getViewportAxes(options)?.[axis] || getValueAxes(options)?.[axis]?.overflows);
}

/**
 * Set the fixed ranges on the declared axes. An axis keeps zero in every cell
 * if the marks of any cell need it, so the cells stay comparable. Mutates the
 * plot options in place (they are fresh per generation), like
 * `applyChartViewport`, which runs next: it takes the domain set here as the
 * home view.
 *
 * `stacksShares` says whether the chart has parts to stack (`canShowShares`).
 */
export function applyAxisRanges(plots: Array<{ options: Plot.PlotOptions }>, stacksShares: boolean = false): void {
  const fieldIds = new Set<string>();
  const keepsZero = new Set<string>();
  for (const { options } of plots) {
    for (const info of Object.values(getValueAxes(options) ?? {})) {
      if (info) fieldIds.add(info.fieldId);
      if (info?.keepsZero) keepsZero.add(info.fieldId);
    }
  }

  // Whether something of a measure is drawn inside its range, in any cell.
  const inView = new Map<string, boolean>();
  for (const { options } of plots) {
    const axes = getValueAxes(options);
    if (!axes) continue;
    for (const axis of ['x', 'y'] as const) {
      const info = axes[axis];
      if (info && keepsZero.has(info.fieldId)) info.keepsZero = true;
      const scale = (options as any)[axis];
      const current = numericDomain(scale?.domain);
      if (!info?.range || !current) continue;

      const domain = resolveAxisRange(current, info.range, info.keepsZero);
      info.ignored = domain === current;
      const drawn = drawnExtent(options, axis);
      info.overflows = drawn !== null && (drawn[0] < domain[0] || drawn[1] > domain[1]);
      if (drawn) inView.set(info.fieldId, inView.get(info.fieldId) || (drawn[0] <= domain[1] && drawn[1] >= domain[0]));
      scale.domain = domain;
      scale.nice = false;
      if (info.drawsBars && (domain[0] > 0 || domain[1] < 0)) {
        options.marks = [...(options.marks ?? []), axisBreakMark(axis, domain[1] < 0)];
      }

      // The viewport is limited to the extent of the data; let it show the whole range.
      const viewportAxis = getViewportAxes(options)?.[axis];
      if (viewportAxis?.extent) {
        const [min, max] = viewportAxis.extent;
        viewportAxis.extent = [Math.min(min, domain[0]), Math.max(max, domain[1])];
      }
    }
  }

  for (const { options } of plots) {
    for (const info of Object.values(getValueAxes(options) ?? {})) {
      if (info) info.oneOfSeveral = fieldIds.size > 1;
      if (info && !stacksShares) delete info.shares;
      if (info?.range) info.showsNothing = inView.get(info.fieldId) === false;
    }
  }
}
