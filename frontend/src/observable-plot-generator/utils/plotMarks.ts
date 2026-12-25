// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/** Helpers for the marks of a finished chart, whichever builder made them. */
import type * as Plot from '@observablehq/plot';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Far beyond any chart: the clip rectangle does not cut the axis that is left free. */
const UNBOUNDED_PX = 1e5;

let nextClipId = 0;

/** The single marks of a plot; `Plot.Markish` allows nested arrays and gaps. */
export const flatMarks = (options: Plot.PlotOptions): any[] =>
  (options.marks ?? [] as any[]).flat(Infinity).filter((mark: any) => mark != null);

/** The mark with some properties replaced; the original stays as it is. */
export const withProperties = (mark: any, properties: Record<string, unknown>): any =>
  Object.assign(Object.create(mark), properties);

/**
 * The marks, cut at the frame along one axis. Plot's own `clip` cuts along both,
 * which also removes what may stick out on the other axis (dots at the edge,
 * labels at the end of a line). Marks with a clip of their own keep it, and
 * render functions draw inside the frame anyway.
 */
export function clipMarks(marks: any[], axis: 'x' | 'y'): any[] {
  return marks.map((mark) => {
    if (typeof mark.render !== 'function' || mark.clip) return mark;
    return withProperties(mark, {
      render(this: any, ...args: any[]) {
        const node = mark.render.apply(this, args);
        const [, , , { width, height, marginTop, marginRight, marginBottom, marginLeft }, context] = args;
        if (!node) return node;

        const id = `axis-clip-${++nextClipId}`;
        const rect = document.createElementNS(SVG_NS, 'rect');
        const attributes = axis === 'x'
          ? { x: marginLeft, width: width - marginLeft - marginRight, y: -UNBOUNDED_PX, height: 2 * UNBOUNDED_PX }
          : { x: -UNBOUNDED_PX, width: 2 * UNBOUNDED_PX, y: marginTop, height: height - marginTop - marginBottom };
        Object.entries(attributes).forEach(([name, value]) => rect.setAttribute(name, String(value)));
        const clipPath = document.createElementNS(SVG_NS, 'clipPath');
        clipPath.id = id;
        // Its rectangle is not one of the chart's marks.
        clipPath.setAttribute('class', 'overlay-no-tooltip');
        clipPath.appendChild(rect);
        context.ownerSVGElement.appendChild(clipPath);

        // A group around the mark's own one, which may be moved by a transform.
        const group = document.createElementNS(SVG_NS, 'g');
        group.setAttribute('clip-path', `url(#${id})`);
        group.appendChild(node);
        return group;
      },
    });
  });
}
