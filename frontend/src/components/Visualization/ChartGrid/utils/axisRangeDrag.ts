// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/** Dragging an end of a value scale: what the axis shows for a position of the pointer. */
import { getValueAxes, resolveAxisRange } from '../../../../observable-plot-generator/domains/axisRange';
import type { AxisRange } from '../../../../types';

export type AxisEnd = 'min' | 'max';

/** An end being dragged. All scales of the measure follow it before the chart is redrawn. */
export interface AxisRangePreview {
  fieldId: string;
  end: AxisEnd;
  value: number;
}

/** Values snap to round steps, of which at most this many fit on the axis. */
const SNAP_STEPS = 50;
/** How close to the other end the pointer can get: limits one drag to about 20 times the span. */
const MIN_DISTANCE = 0.05;

/** The smallest of 1, 2, 5, 10, 20, 50, ... (or 0.5, 0.2, ...) that is at least `size`. */
export function roundStep(size: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(size));
  return magnitude * ([1, 2, 5].find((m) => m * magnitude >= size) ?? 10);
}

/**
 * The new value of the dragged end. The number that was grabbed follows the
 * pointer, the other end stays in place, and the scale stretches between them.
 * Positions are fractions of the axis, from 0 at its minimum to 1 at its maximum.
 */
export function draggedEndValue(domain: [number, number], end: AxisEnd, grabbedAt: number, pointerAt: number): number {
  const [other, direction] = end === 'max' ? [domain[0], 1] : [domain[1], -1];
  const distance = (at: number) => Math.max(MIN_DISTANCE, end === 'max' ? at : 1 - at);
  const span = (domain[1] - domain[0]) * (distance(grabbedAt) / distance(pointerAt));
  const step = roundStep(span / SNAP_STEPS);
  // The rounding hides e.g. 3 * 0.1 = 0.30000000000000004.
  return Number((Math.round((other + direction * span) / step) * step).toPrecision(12));
}

/** The range with its dragged end set. The other one is dropped if it would leave nothing between them. */
export function withDraggedEnd(range: AxisRange | undefined, end: AxisEnd, value: number): AxisRange {
  const next = { ...range, [end]: value };
  if (next.min === undefined || next.max === undefined || next.min < next.max) return next;
  return { [end]: value };
}

/** The domain a scale shows while an end of its measure's axis is dragged, here or on another scale. */
export function previewDomain(domain: any, options: any, axis: 'x' | 'y', preview: AxisRangePreview | null): any {
  const info = getValueAxes(options)?.[axis];
  if (!preview || info?.fieldId !== preview.fieldId || typeof domain?.[0] !== 'number') return domain;
  return resolveAxisRange(domain, { [preview.end]: preview.value }, info.keepsZero);
}
