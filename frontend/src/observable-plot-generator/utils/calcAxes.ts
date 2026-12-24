// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/** Value axes of table calculations: percentages, and ranks with 1 at the top. */
import { fillsToZero } from '../../types/field';
import { formatPercent } from '../../utils/valueFormat';
import { getWindowCalcSpec } from '../../utils/windowCalcUtils';
import { detectDefaultUserChartType } from '../helpers/chartTypeResolver';
import { ChartGenerationContext, PlotResult } from '../types';
import { resolveContextColorChannel } from './colorSchemeUtils';

const MAX_RANK_TICKS = 10;

/**
 * Ticks of a rank axis: whole numbers, and 1 whenever it is in view. An
 * interval rather than a list, so a zoomed axis gets ticks for its own range.
 */
export const RANK_TICKS = {
  floor: (value: number) => Math.floor(value),
  offset: (value: number, step = 1) => value + Math.floor(step),
  /** The ticks from `start` up to but not including `stop`. */
  range: (start: number, stop: number): number[] => {
    const rough = (stop - start) / MAX_RANK_TICKS;
    const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, rough)));
    const step = rough <= 1 ? 1 : [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= rough)!;
    const ticks: number[] = [];
    for (let tick = Math.max(1, Math.ceil(start / step) * step); tick < stop; tick = (Math.floor(tick / step) + 1) * step) {
      ticks.push(tick);
    }
    return ticks;
  },
};

/**
 * Lines and points can stand on a flipped axis. Bars, areas and filled lines
 * can't: they grow from zero, so they would hang from the top.
 */
function drawsFromZero(fieldId: string, context: ChartGenerationContext): boolean {
  const override = context.fieldOverrides?.[fieldId];
  const chartType = override?.chartType ?? context.globalChartType
    ?? detectDefaultUserChartType(context.xFields, context.yFields, resolveContextColorChannel(context).field);
  if (chartType === 'scatter') return false;
  return chartType !== 'line' || fillsToZero(override?.lineVariant ?? context.lineVariant);
}

/** Adjusts the generated plots in place, before a viewport is applied to them. */
export function styleCalcAxes(plots: PlotResult['plots'], context: ChartGenerationContext): void {
  for (const plot of plots) {
    for (const axis of ['x', 'y'] as const) {
      const axisFields = axis === 'x' ? context.xFields : context.yFields;
      const field = [plot.xField, plot.yField].find((f) => f && axisFields.some(({ id }) => id === f.id));
      const current = (plot.options as any)?.[axis];
      // A band axis lists categories; an axis with a format of its own shows e.g. shares.
      if (!field || field.type !== 'measure' || !current || current.type === 'band' || current.tickFormat) continue;

      const changes: Record<string, unknown> = {};
      if (field.valueFormat === 'percent') changes.tickFormat = formatPercent;
      if (getWindowCalcSpec(field.windowCalc)?.isRank) {
        changes.ticks = RANK_TICKS;
        if (axis === 'y' && !drawsFromZero(field.id, context)) changes.reverse = true;
      }
      if (Object.keys(changes).length > 0) plot.options = { ...plot.options, [axis]: { ...current, ...changes } };
    }
  }
}
