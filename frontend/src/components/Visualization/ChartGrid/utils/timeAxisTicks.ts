// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { estimateAxisNumberPx } from './layoutUtils';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The distance Plot aims for between the ticks of an X axis (its default `tickSpacing`). */
const X_TICK_SPACING_PX = 80;
/** Room kept free between two labels next to each other. */
const LABEL_GAP_PX = 8;

interface TickStep {
  /** Its length, a month as 30 days and a year as 365. */
  ms: number;
  /** Named for Plot from a second on; shorter steps are counted in milliseconds. */
  interval?: Plot.LiteralTimeInterval;
  /** Not a step of d3: only used where d3's own step has no room. */
  added?: boolean;
}

const named = (ms: number, interval: Plot.LiteralTimeInterval, added?: boolean): TickStep => ({ ms, interval, added });

/**
 * The steps between the ticks of a time axis, from fine to coarse: the ones d3
 * uses, and two more where its steps are over three times apart.
 */
const STEPS: TickStep[] = [
  ...[1, 2, 5, 10, 20, 50, 100, 200, 500].map((ms) => ({ ms })),
  named(SECOND, 'second'), named(5 * SECOND, '5 seconds'), named(15 * SECOND, '15 seconds'), named(30 * SECOND, '30 seconds'),
  named(MINUTE, 'minute'), named(5 * MINUTE, '5 minutes'), named(15 * MINUTE, '15 minutes'), named(30 * MINUTE, '30 minutes'),
  named(HOUR, 'hour'), named(3 * HOUR, '3 hours'), named(6 * HOUR, '6 hours'), named(12 * HOUR, '12 hours'),
  named(DAY, 'day'), named(2 * DAY, '2 days'), named(7 * DAY, 'week'), named(14 * DAY, '2 weeks', true),
  named(30 * DAY, 'month'), named(90 * DAY, '3 months'), named(180 * DAY, '6 months', true),
  ...[1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].map((years) => named(years * 365 * DAY, `${years} years`)),
];
const D3_STEPS = STEPS.map((_, index) => index).filter((index) => !STEPS[index].added);

/** The step d3 gives an axis whose ticks should be `targetMs` apart: the nearest one, as a ratio. */
function d3StepIndex(targetMs: number): number {
  const above = D3_STEPS.findIndex((index) => STEPS[index].ms > targetMs);
  if (above === -1) return D3_STEPS[D3_STEPS.length - 1];
  if (above === 0) return D3_STEPS[0];
  const [finer, coarser] = [D3_STEPS[above - 1], D3_STEPS[above]];
  return targetMs / STEPS[finer].ms < STEPS[coarser].ms / targetMs ? finer : coarser;
}

function ticksOf({ ms, interval }: TickStep, start: number, stop: number): Date[] {
  if (interval) return Plot.utcInterval(interval).range(new Date(start), new Date(stop + 1));
  const ticks: Date[] = [];
  for (let time = Math.ceil(start / ms) * ms; time <= stop; time += ms) ticks.push(new Date(time));
  return ticks;
}

/** Whether no label reaches into the one before it. Labels are centred on their ticks and can have several lines. */
function labelsFit(
  ticks: Date[],
  positionOf: (tick: Date) => number,
  format: (value: Date, index: number, ticks: Date[]) => unknown,
): boolean {
  const lineEnds: number[] = [];
  return ticks.every((tick, index) => {
    const center = positionOf(tick);
    return String(format(tick, index, ticks) ?? '').split('\n').every((line, row) => {
      if (!line) return true;
      const half = estimateAxisNumberPx(line) / 2;
      const fits = lineEnds[row] === undefined || center - half >= lineEnds[row] + LABEL_GAP_PX;
      lineEnds[row] = center + half;
      return fits;
    });
  });
}

/**
 * The ticks of a continuous time axis on X that is `widthPx` wide: the ones
 * d3 would choose, or the next coarser ones whose labels do not overlap. d3
 * takes the step nearest to the wanted distance, which can put ticks at less
 * than half of it, closer than a date is wide.
 *
 * Undefined for any other axis, and for one that sets its ticks or leaves its
 * labels to Plot.
 */
export function fittingTimeTicks(scale: any, widthPx: number): Date[] | undefined {
  if (!scale || scale.ticks !== undefined || typeof scale.tickFormat !== 'function') return undefined;
  if (scale.type !== undefined && scale.type !== 'utc') return undefined;
  const domain = scale.domain;
  if (!Array.isArray(domain) || domain.length !== 2 || !domain.every((end) => end instanceof Date)) return undefined;
  const start = Math.min(+domain[0], +domain[1]);
  const stop = Math.max(+domain[0], +domain[1]);
  if (!(stop > start) || !(widthPx > 0)) return undefined;

  const positionOf = (tick: Date) => ((+tick - start) / (stop - start)) * widthPx;
  let ticks: Date[] = [];
  for (let index = d3StepIndex(((stop - start) * X_TICK_SPACING_PX) / widthPx); index < STEPS.length; index++) {
    const coarser = ticksOf(STEPS[index], start, stop);
    // No tick of this step lies in the range: one label is all there is room for.
    if (coarser.length === 0) return ticks.slice(0, 1);
    ticks = coarser;
    if (labelsFit(ticks, positionOf, scale.tickFormat)) break;
  }
  return ticks;
}
