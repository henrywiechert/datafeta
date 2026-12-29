// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * The pass works on rendered SVG, so these tests build what Observable Plot
 * draws for an axis: a group of `<text>`, with a `<tspan>` per line if a label
 * has several. jsdom lays out nothing, so every element is given the box it
 * would have on screen.
 */
import { keepXTickLabelsInside, keepYTickLabelsInside } from './keepTickLabelsInside';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Where the plot starts on the page: boxes are measured from the viewport. */
const PLOT_LEFT = 300;
const PLOT_TOP = 100;

/** From the start of the plot, along the axis. */
type Box = [start: number, end: number];

function place(element: Element, [left, right]: Box, [top, bottom]: Box = [0, 30]): void {
  element.getBoundingClientRect = () => ({
    left: PLOT_LEFT + left,
    right: PLOT_LEFT + right,
    width: right - left,
    top: PLOT_TOP + top,
    bottom: PLOT_TOP + bottom,
    height: bottom - top,
  }) as DOMRect;
}

/** An axis of `width`; each label is the boxes of its lines, measured from the left end of the plot. */
function buildAxis(width: number, labels: Box[][]): Element[][] {
  const svg = document.createElementNS(SVG_NS, 'svg');
  place(svg, [0, width]);
  const group = document.createElementNS(SVG_NS, 'g');
  group.setAttribute('aria-label', 'x-axis tick label');
  svg.appendChild(group);
  const lines = labels.map((boxes) => {
    const text = document.createElementNS(SVG_NS, 'text');
    group.appendChild(text);
    if (boxes.length === 1) {
      place(text, boxes[0]);
      return [text];
    }
    return boxes.map((box) => {
      const line = document.createElementNS(SVG_NS, 'tspan');
      place(line, box);
      text.appendChild(line);
      return line;
    });
  });
  keepXTickLabelsInside(svg as SVGSVGElement);
  return lines;
}

const changes = (lines: Element[][]) =>
  lines.map((label) => label.map((line) => line.getAttribute('visibility') ?? line.getAttribute('dx')));

/** A Y axis of `height` with 30 px wide labels at these heights, and Plot's arrow at its top left. */
function buildYAxis(height: number, labels: Box[], arrow: Box = [0, 12]) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  place(svg, [0, 40], [0, height]);
  const group = document.createElementNS(SVG_NS, 'g');
  group.setAttribute('aria-label', 'y-axis tick label');
  const arrowGroup = document.createElementNS(SVG_NS, 'g');
  arrowGroup.setAttribute('aria-label', 'y-axis label');
  place(arrowGroup, [0, 9], arrow);
  svg.append(group, arrowGroup);
  const texts = labels.map((box, index) => {
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('transform', `translate(30,${index})`);
    // Like the browser, the box follows a transform added later.
    const moved = () => Number(/ translate\(0,(.+)\)$/.exec(text.getAttribute('transform') ?? '')?.[1] ?? 0);
    text.getBoundingClientRect = () => ({
      left: PLOT_LEFT + 5, right: PLOT_LEFT + 35, top: PLOT_TOP + box[0] + moved(), bottom: PLOT_TOP + box[1] + moved(),
    }) as DOMRect;
    group.appendChild(text);
    return text;
  });
  keepYTickLabelsInside(svg as SVGSVGElement);
  return {
    changes: texts.map((text, index) => text.getAttribute('visibility') ?? text.getAttribute('transform')!.replace(`translate(30,${index})`, '').trim()),
    arrow: arrowGroup.getAttribute('visibility') ?? 'shown',
  };
}

describe('keepXTickLabelsInside', () => {
  it('leaves labels inside the plot alone', () => {
    expect(changes(buildAxis(400, [[[0, 64]], [[150, 214]], [[336, 400]]]))).toEqual([[null], [null], [null]]);
  });

  it('moves the first and the last label in as far as they stick out', () => {
    expect(changes(buildAxis(400, [[[-3, 61]], [[150, 214]], [[341.5, 405.5]]]))).toEqual([['3'], [null], ['-5.5']]);
  });

  it('leaves a label out that would come too close to the next one', () => {
    // Moved in, the first one would end at 64, 2 px before the second; the last one keeps 4 px.
    expect(changes(buildAxis(400, [[[-20, 44]], [[66, 130]], [[268, 332]], [[350, 414]]])))
      .toEqual([['hidden'], [null], [null], ['-14']]);
  });

  it('moves each line of a label by itself', () => {
    // A time with its date below at both ends; the dates are wider.
    const lines = buildAxis(400, [[[-5, 26], [-22, 42]], [[100, 131]], [[380, 411], [364, 428]]]);
    expect(changes(lines)).toEqual([['5', '22'], [null], ['-11', '-28']]);
  });

  it('counts a date below only against the next date', () => {
    // The first date reaches under the second time, which has no date.
    expect(changes(buildAxis(400, [[[-5, 26], [-22, 42]], [[40, 71]], [[90, 121], [74, 138]]]))).toEqual([['5', '22'], [null], [null, null]]);
  });

  it('moves a single label and leaves one alone that is wider than the plot', () => {
    expect(changes(buildAxis(100, [[[-10, 54]]]))).toEqual([['10']]);
    expect(changes(buildAxis(50, [[[-10, 54]]]))).toEqual([[null]]);
  });

  it('does nothing in a plot without size', () => {
    expect(changes(buildAxis(0, [[[-3, 61]]]))).toEqual([[null]]);
  });
});

describe('keepYTickLabelsInside', () => {
  it('leaves labels inside the plot alone, and the arrow of the axis', () => {
    expect(buildYAxis(300, [[288, 300], [144, 156], [14, 26]])).toEqual({ changes: ['', '', ''], arrow: 'shown' });
  });

  it('moves the top and the bottom label in, each as a whole', () => {
    // Seen in the app: "0" and "210" of a bar chart, 12 px high, centred on the ends of the axis.
    const { changes } = buildYAxis(584, [[578, 590], [550, 562], [21.5, 33.5], [-6.5, 5.5]]);
    expect(changes).toEqual(['translate(0,-6)', '', '', 'translate(0,6.5)']);
  });

  it('hides the arrow of the axis under a label moved onto it', () => {
    expect(buildYAxis(300, [[150, 162], [-6, 6]]).arrow).toBe('hidden');
    expect(buildYAxis(300, [[150, 162], [-6, 6]], [20, 32]).arrow).toBe('shown');
  });

  it('leaves a label out that would come too close to the next one', () => {
    expect(buildYAxis(300, [[294, 306], [280, 292], [150, 162]]).changes).toEqual(['hidden', '', '']);
  });
});
