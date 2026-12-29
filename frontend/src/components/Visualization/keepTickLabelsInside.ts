// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Keep the first and the last tick label of an axis inside the plot, after
 * Observable Plot has rendered it.
 *
 * Plot centres a label on its tick. One whose tick is closer to an end of the
 * axis than half the label's size reaches beyond the plot, where the axis
 * strips and the Zoom facet dialog cut it: a date on X loses its first
 * characters ("025-03-02"), the top and the bottom number on Y half their
 * height. Such a label is moved inwards as far as it sticks out; its tick
 * stays. If that brings it too close to the next label, it is left out instead.
 *
 * This needs the rendered text: Plot's `dx`, `dy` and `textAnchor` are options
 * of the whole axis, not of a tick.
 */

/** What a moved label keeps free to the next one. */
const MIN_GAP_PX = 4;

/** A label, or one line of it, along its axis: from the start of the plot. */
interface Extent {
  element: Element;
  start: number;
  end: number;
}

function keepInside(extents: Extent[], length: number, move: (element: Element, shift: number) => void): void {
  if (extents.length === 0) return;
  const sorted = [...extents].sort((a, b) => a.start - b.start);
  const last = sorted[sorted.length - 1];
  const ends: Array<[Extent, Extent | undefined, number]> = [
    [sorted[0], sorted[1], Math.max(0, -sorted[0].start)],
    [last, sorted[sorted.length - 2], Math.min(0, length - last.end)],
  ];
  for (const [extent, neighbour, shift] of ends) {
    // Larger than the plot: there is no place for it.
    if (shift === 0 || extent.start + shift < 0 || extent.end + shift > length) continue;
    const gap = !neighbour
      ? Infinity
      : shift > 0 ? neighbour.start - (extent.end + shift) : extent.start + shift - neighbour.end;
    if (gap < MIN_GAP_PX) extent.element.setAttribute('visibility', 'hidden');
    else move(extent.element, shift);
  }
}

function forEachAxis(
  plot: SVGSVGElement | HTMLElement,
  axis: 'x' | 'y',
  keep: (texts: SVGTextElement[], frame: DOMRect, svg: SVGSVGElement) => void,
): void {
  plot.querySelectorAll<SVGGElement>(`[aria-label="${axis}-axis tick label"]`).forEach((group) => {
    const svg = group.ownerSVGElement;
    const frame = svg?.getBoundingClientRect();
    if (svg && frame && frame.width > 0 && frame.height > 0) keep(Array.from(group.querySelectorAll('text')), frame, svg);
  });
}

function overlap(a: DOMRect, b: DOMRect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/**
 * For an X axis. The lines of a label (a time with its date below) are moved
 * one by one, as they differ in width.
 */
export function keepXTickLabelsInside(plot: SVGSVGElement | HTMLElement): void {
  forEachAxis(plot, 'x', (texts, frame) => {
    const rows: Extent[][] = [];
    texts.forEach((text) => {
      const lines = text.querySelectorAll('tspan');
      (lines.length > 0 ? Array.from<Element>(lines) : [text]).forEach((element, index) => {
        const { left, right } = element.getBoundingClientRect();
        if (right > left) (rows[index] ??= []).push({ element, start: left - frame.left, end: right - frame.left });
      });
    });
    rows.forEach((row) => keepInside(row, frame.width, (element, shift) => element.setAttribute('dx', String(shift))));
  });
}

/**
 * For a Y axis. A label is moved as a whole, by its transform: its lines have
 * their own `y`. Plot's arrow at the end of the axis gives way to a label that
 * then lies on it.
 */
export function keepYTickLabelsInside(plot: SVGSVGElement | HTMLElement): void {
  forEachAxis(plot, 'y', (texts, frame, svg) => {
    const extents = texts.flatMap((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return bottom > top ? [{ element, start: top - frame.top, end: bottom - frame.top }] : [];
    });
    keepInside(extents, frame.height, (element, shift) => {
      element.setAttribute('transform', `${element.getAttribute('transform') ?? ''} translate(0,${shift})`.trim());
      const arrow = svg.querySelector('[aria-label="y-axis label"]');
      if (arrow && overlap(arrow.getBoundingClientRect(), element.getBoundingClientRect())) arrow.setAttribute('visibility', 'hidden');
    });
  });
}
