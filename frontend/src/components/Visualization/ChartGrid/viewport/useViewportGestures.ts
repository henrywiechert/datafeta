// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Mouse pan/zoom on one plot cell:
 * - A map without facets also zooms on the plain wheel and on a trackpad
 *   pinch, as map apps do (see plainWheelZoomCell). In a faceted map the grid
 *   has to stay scrollable, so it takes the modifier, with a one-time hint.
 * - Alt/Option + wheel (Cmd + wheel on Mac) zooms around the pointer; a
 *   horizontal wheel delta with the modifier pans x. Ctrl+wheel and trackpad pinch are left to the
 *   browser's page zoom, so the gesture never means two things depending on
 *   what has focus or sits under the pointer (e.g. a loading dialog).
 * - The same wheel over an external axis gutter zooms that axis alone
 *   (useAxisGutterZoom).
 * - Plain left-button drag pans (after a small threshold, so clicks still
 *   pin tooltips and dismiss measurements).
 * - Double-click resets the cell's columns to their natural domain.
 *
 * Only axes the chart declared via `declareViewportAxis` are affected. All
 * updates go through the ViewportController (live value, committed on idle).
 */
import { useEffect, useRef, type RefObject } from 'react';
import type * as Plot from '@observablehq/plot';
import {
  getViewportAxes,
  type ViewportRange,
} from '../../../../observable-plot-generator/viewport/chartViewport';
import type { CellViewportAxis, ViewportController, ViewportPatch } from './viewportController';
import { lockedZoomFactor, minSpanFor, panBy, panLocked, zoomAt, zoomLocked } from './viewportMath';
import { previewHostOf } from './previewLayer';
import { lockedAxisMessage, showLockedAxisHint } from './lockedAxisHint';
import { isSingleMapViewportKey } from '../../../../utils/mapUtils';
import { IS_MAC } from '../../../../utils/platform';

/** Pointer travel before a plain drag becomes a pan (px). */
const PAN_THRESHOLD_PX = 5;
/** Zoom factor per wheel pixel: exp(deltaY * k). ~100px notch → ~1.22x. */
const WHEEL_ZOOM_SPEED = 0.002;
/** Zoom factor per pixel of a trackpad pinch, whose events carry small deltas. */
const PINCH_ZOOM_SPEED = 0.01;
/** Below this a ctrl+wheel delta is a pinch, not a mouse-wheel notch. */
const PINCH_MAX_DELTA_PX = 30;
/** Elements (e.g. measurement grips) that own their own drag. */
export const NO_PAN_ATTRIBUTE = 'data-viewport-no-pan';

/**
 * Pan/zoom wheel gesture: Alt/Option + wheel (also Cmd + wheel on Mac). Any
 * Ctrl+wheel, including a trackpad pinch (which browsers report as
 * ctrl+wheel), stays browser page zoom: a pinch can't be told apart from a
 * Ctrl+mouse-wheel notch reliably, since browsers scale wheel deltas by the
 * page zoom and so make notches fractional too.
 */
export function isViewportZoomWheel(e: WheelEvent): boolean {
  return e.altKey || (IS_MAC && e.metaKey);
}

/**
 * Alt+wheel zoom needs a non-passive wheel listener to claim the event. Any
 * blocking wheel listener, even on document or window, makes Chrome record a
 * wheel hit-test rect for every element painted under it and merge them all
 * whenever it re-layerizes: with a dense scatter each frame of a drag-pan
 * preview paid 200–340ms of layerization (one on an element: every hover
 * frame too). So cells share one document-level listener, routed to the
 * hovered cell, and it is attached only while a cell is hovered AND the zoom
 * modifier is held; hover, drag-pan and scrolling run without it.
 *
 * The modifier state comes from key events and from the pointer and wheel
 * events over the cell, which carry it even when the page has no keyboard
 * focus. A zoom wheel that still arrives unclaimed (modifier pressed while
 * elsewhere, pointer not moved since) only attaches the listener for the
 * notches that follow.
 */
let wheelCell: {
  wrapper: Element;
  onWheel: (e: WheelEvent) => void;
  /** The cell zooms on the plain wheel (a map without facets): claimed on hover, no modifier needed. */
  plain: () => boolean;
  /** A faceted map: a plain wheel scrolls, once per hover it says how to zoom. */
  hintsModifier: () => boolean;
} | null = null;
let zoomModifierHeld = false;
let claimingWheel = false;
/** Alt was used for a zoom wheel, so its release must not reach the browser menu bar. */
let suppressNextAltKeyUpGlobal = false;

const dispatchWheel = (e: WheelEvent) => {
  if (wheelCell && e.target instanceof Node && wheelCell.wrapper.contains(e.target)) wheelCell.onWheel(e);
};

function syncWheelClaim(): void {
  const claim = wheelCell !== null && (zoomModifierHeld || wheelCell.plain());
  if (claim === claimingWheel) return;
  claimingWheel = claim;
  // Capture phase, so claiming the event still stops it before any listener inside the cell.
  if (claim) document.addEventListener('wheel', dispatchWheel, { passive: false, capture: true });
  else document.removeEventListener('wheel', dispatchWheel, { capture: true });
}

const trackZoomModifier = (e: KeyboardEvent | MouseEvent) => {
  zoomModifierHeld = e.altKey || (IS_MAC && e.metaKey);
  syncWheelClaim();
};

let hintShownThisHover = false;
const ZOOM_MODIFIER_HINT = `Hold ${IS_MAC ? '⌘ or ⌥' : 'Alt'} and scroll to zoom this map.`;

/** Passive: a plain wheel over a faceted map still scrolls the page; the cell only says how to zoom. */
const hintZoomModifier = (e: WheelEvent) => {
  if (hintShownThisHover || e.altKey || e.ctrlKey || e.metaKey || !wheelCell?.hintsModifier()) return;
  if (!(e.target instanceof Node) || !wheelCell.wrapper.contains(e.target)) return;
  hintShownThisHover = true;
  showLockedAxisHint(e.clientX, e.clientY, ZOOM_MODIFIER_HINT);
};

const releaseZoomModifier = () => {
  zoomModifierHeld = false;
  syncWheelClaim();
};

function setWheelCell(cell: typeof wheelCell): void {
  // Passive listeners only: these never make the browser wait on the main thread.
  if (cell && !wheelCell) {
    window.addEventListener('keydown', trackZoomModifier, { capture: true });
    window.addEventListener('keyup', trackZoomModifier, { capture: true });
    window.addEventListener('blur', releaseZoomModifier);
    document.addEventListener('pointermove', trackZoomModifier, { capture: true, passive: true });
    document.addEventListener('wheel', trackZoomModifier, { capture: true, passive: true });
    document.addEventListener('wheel', hintZoomModifier, { capture: true, passive: true });
  }
  if (!cell && wheelCell) {
    window.removeEventListener('keydown', trackZoomModifier, { capture: true });
    window.removeEventListener('keyup', trackZoomModifier, { capture: true });
    window.removeEventListener('blur', releaseZoomModifier);
    document.removeEventListener('pointermove', trackZoomModifier, { capture: true });
    document.removeEventListener('wheel', trackZoomModifier, { capture: true });
    document.removeEventListener('wheel', hintZoomModifier, { capture: true });
    zoomModifierHeld = false;
  }
  wheelCell = cell;
  syncWheelClaim();
}

/** Pointerdown events re-dispatched after a click-without-drag; the pan handler must ignore them. */
const replayedEvents = new WeakSet<Event>();

/** Mark a synthetic pointerdown so the pan handler lets it through to the plot untouched. */
export function bypassViewportPan(event: Event): void {
  replayedEvents.add(event);
}

export interface IndependentAxes {
  x?: boolean;
  y?: boolean;
}

/** Size of the rendered plot in SVG units, or null before it has one. */
export function plotSvgSize(plotElement: Element | undefined): { width: number; height: number } | null {
  if (!plotElement) return null;
  const svg = plotElement instanceof SVGSVGElement ? plotElement : plotElement.querySelector('svg');
  const width = Number(svg?.getAttribute('width'));
  const height = Number(svg?.getAttribute('height'));
  return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * Pannable axes of a cell; axes with independent per-facet domains are
 * excluded, except map axes, which pan per cell anyway. A map's natural
 * (home) range depends on the frame, so it needs the plot's `frame` size.
 */
export function resolveCellViewportAxes(
  options: Plot.PlotOptions | undefined,
  independentDomains: IndependentAxes | undefined,
  frame?: { width: number; height: number } | null,
): CellViewportAxis[] {
  const axes = getViewportAxes(options);
  if (!axes) return [];
  const out: CellViewportAxis[] = [];
  for (const axis of ['x', 'y'] as const) {
    const info = axes[axis];
    if (!info?.bounds || (independentDomains?.[axis] && !info.geo)) continue;
    out.push({
      axis,
      column: info.column,
      bounds: info.bounds,
      temporal: !!info.temporal,
      natural: info.geo && frame ? info.geo.home(frame.width, frame.height) : (info.natural ?? info.bounds),
      lockAspect: !!info.geo,
    });
  }
  return out;
}

/** Zoomable axes of a cell that are excluded because their domains are independent per facet. */
export function lockedViewportAxes(
  options: Plot.PlotOptions | undefined,
  independentDomains: IndependentAxes | undefined,
): Array<'x' | 'y'> {
  const axes = getViewportAxes(options);
  if (!axes) return [];
  return (['x', 'y'] as const).filter((axis) => axes[axis]?.bounds && !axes[axis]?.geo && independentDomains?.[axis]);
}

/** Zoom factor shared by a cell's aspect-locked axes (see lockedZoomFactor). */
export function lockedAxesZoomFactor(
  controller: ViewportController,
  axes: CellViewportAxis[],
  factor: number,
): number {
  return lockedZoomFactor(
    axes
      .filter((axis) => axis.lockAspect)
      .map((axis) => ({
        range: currentRange(controller, axis),
        bounds: axis.bounds,
        minSpan: minSpanFor(axis.bounds, axis.temporal),
      })),
    factor,
  );
}

/** Live viewport of the axis; without one the axis shows its natural domain. */
export function currentRange(controller: ViewportController, axis: CellViewportAxis): ViewportRange {
  return controller.get(axis.column) ?? axis.natural;
}

/**
 * Maps client coordinates onto an axis of the rendered plot, using the scale
 * range in SVG units and the SVG's on-screen size.
 */
export interface AxisFrame {
  /** Where the axis's minimum and maximum are, in SVG units (y runs bottom → top, unless reversed). */
  r0: number;
  r1: number;
  /** Client position → SVG units along this axis. */
  toSvg(clientX: number, clientY: number): number;
  /** Client distance → SVG units along this axis. */
  scale: number;
}

export function axisFrame(
  plotElement: Element | undefined,
  axis: 'x' | 'y',
  options?: Plot.PlotOptions,
): AxisFrame | null {
  if (!plotElement) return null;
  const svg = plotElement instanceof SVGSVGElement ? plotElement : plotElement.querySelector('svg');
  if (!svg) return null;
  // A projected map has no x/y scale; it fills its frame (y runs bottom → top).
  const range = (plotElement as any).scale?.(axis)?.range
    ?? (getViewportAxes(options)?.[axis]?.geo
      ? (axis === 'x' ? [0, Number(svg.getAttribute('width'))] : [Number(svg.getAttribute('height')), 0])
      : undefined);
  if (!Array.isArray(range) || range.length !== 2 || range[0] === range[1]) return null;
  // Geometry must ignore the live preview's CSS transform (useViewportPreview):
  // getBoundingClientRect() of the svg or its layer would return the
  // transformed box. The svg sits at the top-left of its (untransformed)
  // host, and clientWidth/Height are layout sizes.
  const rect = previewHostOf(svg).getBoundingClientRect();
  const attr = Number(svg.getAttribute(axis === 'x' ? 'width' : 'height'));
  const size = (axis === 'x' ? svg.clientWidth : svg.clientHeight) || attr;
  const scale = size > 0 && attr > 0 ? attr / size : 1;
  // Plot reverses the domain of a reversed scale, not its range.
  const domain = (plotElement as any).scale?.(axis)?.domain;
  const reversed = Array.isArray(domain) && Number(domain[0]) > Number(domain[domain.length - 1]);
  return {
    r0: range[reversed ? 1 : 0],
    r1: range[reversed ? 0 : 1],
    scale,
    toSvg: (clientX, clientY) => (axis === 'x' ? clientX - rect.left : clientY - rect.top) * scale,
  };
}

/**
 * The part of a map axis between two client positions, in map space, or null
 * for an axis that isn't one. Reads the live view, which a pan or zoom changes
 * before the map is drawn again.
 */
export function mapRangeBetween(
  plotElement: Element | undefined,
  options: Plot.PlotOptions | undefined,
  axis: 'x' | 'y',
  [from, to]: [number, number],
  controller?: ViewportController,
): ViewportRange | null {
  const axes = getViewportAxes(options);
  const geo = axes?.[axis]?.geo;
  const frame = axisFrame(plotElement, axis, options);
  const size = plotSvgSize(plotElement);
  if (!geo || !frame || !size) return null;
  const viewOf = (column: string | undefined) => (column === undefined ? undefined : controller?.get(column));
  const shown = geo.fit?.(size.width, size.height, viewOf(axes?.x?.column), viewOf(axes?.y?.column))
    ?? geo.drawn(size.width, size.height);
  const values = [from, to].map((client) => valueAt(frame, frame.toSvg(client, client), shown));
  return { min: Math.min(...values), max: Math.max(...values) };
}

function valueAt(frame: AxisFrame, svgPx: number, range: ViewportRange): number {
  const t = (svgPx - frame.r0) / (frame.r1 - frame.r0);
  return range.min + t * (range.max - range.min);
}

/** Data delta that keeps the content under the pointer while it moves by `svgDelta`. */
function panDelta(frame: AxisFrame, svgDelta: number, range: ViewportRange): number {
  return -(svgDelta / (frame.r1 - frame.r0)) * (range.max - range.min);
}

/** Wheel pixels → zoom factor (Alt/Cmd+wheel); shared by the cell and the axis gutters. */
function wheelDeltaPx(e: WheelEvent): number {
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  let dy = e.deltaY * unit;
  // macOS reports a modifier-held mouse wheel on the x axis.
  if (IS_MAC && dy === 0 && e.deltaX !== 0) dy = e.deltaX * unit;
  return dy;
}

interface UseAxisGutterZoomArgs {
  gutterRef: RefObject<HTMLElement>;
  options: Plot.PlotOptions | undefined;
  axis: 'x' | 'y';
  controller: ViewportController | undefined;
  /** The axis has independent per-facet domains, so it cannot zoom. */
  independent?: boolean;
}

/**
 * Zoom one axis alone: the zoom wheel gesture (see isViewportZoomWheel) over
 * its external gutter. The gutter's full length shows the live viewport (x
 * left→right, y bottom→top, a reversed axis the other way), so the pointer's fraction along it locates the
 * anchor. Shares the cells' document-level wheel claim, so no blocking
 * listener sits on the gutter.
 */
export function useAxisGutterZoom({ gutterRef, options, axis, controller, independent }: UseAxisGutterZoomArgs): void {
  const latest = useRef({ options, controller, independent });
  latest.current = { options, controller, independent };
  const active = !!controller;

  useEffect(() => {
    const gutter = gutterRef.current;
    if (!gutter || !active) return;

    const onWheel = (e: WheelEvent) => {
      if (!isViewportZoomWheel(e)) return;
      const { options: opts, controller: ctrl, independent: locked } = latest.current;
      if (!ctrl) return;
      const info = resolveCellViewportAxes(opts, locked ? { [axis]: true } : undefined).find((a) => a.axis === axis);
      if (!info && !locked) return;
      // Claim the gesture: no browser page zoom, no grid scroll.
      e.preventDefault();
      e.stopPropagation();
      if (e.altKey) suppressNextAltKeyUpGlobal = true;
      if (!info) {
        if (e.deltaY !== 0 || e.deltaX !== 0) showLockedAxisHint(e.clientX, e.clientY, lockedAxisMessage([axis], false));
        return;
      }
      const dy = wheelDeltaPx(e);
      const rect = gutter.getBoundingClientRect();
      const length = axis === 'x' ? rect.width : rect.height;
      if (dy === 0 || !(length > 0)) return;
      const fromStart = axis === 'x' ? (e.clientX - rect.left) / length : 1 - (e.clientY - rect.top) / length;
      const fraction = (opts as any)?.[axis]?.reverse ? 1 - fromStart : fromStart;
      const range = currentRange(ctrl, info);
      const anchor = range.min + Math.min(1, Math.max(0, fraction)) * (range.max - range.min);
      const next = zoomAt(range, anchor, Math.exp(dy * WHEEL_ZOOM_SPEED), info.bounds, minSpanFor(info.bounds, info.temporal));
      ctrl.set({ [info.column]: next });
    };

    const onPointerEnter = (e: PointerEvent) => {
      setWheelCell({ wrapper: gutter, onWheel, plain: () => false, hintsModifier: () => false });
      trackZoomModifier(e);
    };
    const onPointerLeave = () => {
      if (wheelCell?.wrapper === gutter) setWheelCell(null);
    };
    gutter.addEventListener('pointerenter', onPointerEnter);
    gutter.addEventListener('pointerleave', onPointerLeave);
    return () => {
      gutter.removeEventListener('pointerenter', onPointerEnter);
      gutter.removeEventListener('pointerleave', onPointerLeave);
      onPointerLeave();
    };
  }, [gutterRef, axis, active]);
}

interface PanSession {
  pointerId: number;
  startX: number;
  startY: number;
  started: boolean;
  target: EventTarget | null;
  init: PointerEventInit;
  axes: Array<{ axis: CellViewportAxis; frame: AxisFrame; start: ViewportRange }>;
}

interface UseViewportGesturesArgs {
  wrapperRef: RefObject<HTMLElement>;
  options: Plot.PlotOptions | undefined;
  getPlotElement: () => Element | undefined;
  controller: ViewportController | undefined;
  independentDomains?: IndependentAxes;
}

/** The cell's own geo axes: those of a map (the chart type declares them via `geo`). */
function mapAxisKeys(options: Plot.PlotOptions | undefined): string[] {
  const axes = getViewportAxes(options);
  return (['x', 'y'] as const).flatMap((axis) => (axes?.[axis]?.geo ? [axes[axis]!.column] : []));
}

/**
 * A map without facets is the whole view, like in a map app, so its plain
 * wheel zooms. Other charts, and faceted maps (cells in a grid that scrolls),
 * keep the modifier.
 */
export function plainWheelZoomCell(options: Plot.PlotOptions | undefined): boolean {
  const keys = mapAxisKeys(options);
  return keys.length > 0 && keys.every(isSingleMapViewportKey);
}

function facetedMapCell(options: Plot.PlotOptions | undefined): boolean {
  const keys = mapAxisKeys(options);
  return keys.length > 0 && !keys.every(isSingleMapViewportKey);
}

export function useViewportGestures({
  wrapperRef,
  options,
  getPlotElement,
  controller,
  independentDomains,
}: UseViewportGesturesArgs): void {
  // Handlers read the latest props through a ref so listeners attach once.
  const latest = useRef({ options, getPlotElement, controller, independentDomains });
  latest.current = { options, getPlotElement, controller, independentDomains };

  // A cell with only locked axes still listens, to explain why a zoom does nothing.
  const hasAxes =
    !!controller &&
    (resolveCellViewportAxes(options, independentDomains).length > 0 ||
      lockedViewportAxes(options, independentDomains).length > 0);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || !hasAxes) return;

    const resolveAxes = () => resolveCellViewportAxes(
      latest.current.options,
      latest.current.independentDomains,
      plotSvgSize(latest.current.getPlotElement()),
    );
    const target = { resolveAxes };

    const onWheel = (e: WheelEvent) => {
      const plain = !isViewportZoomWheel(e) && plainWheelZoomCell(latest.current.options);
      if (!plain && !isViewportZoomWheel(e)) return;
      const ctrl = latest.current.controller;
      const plotElement = latest.current.getPlotElement();
      const axes = resolveAxes();
      const locked = lockedViewportAxes(latest.current.options, latest.current.independentDomains);
      if (!ctrl || !plotElement || (axes.length === 0 && locked.length === 0)) return;
      // Claim the gesture: no browser page zoom, no grid scroll.
      e.preventDefault();
      e.stopPropagation();
      if (e.altKey) suppressNextAltKeyUpGlobal = true;
      if (locked.length > 0 && (e.deltaY !== 0 || e.deltaX !== 0)) {
        showLockedAxisHint(e.clientX, e.clientY, lockedAxisMessage(locked, axes.length > 0));
      }
      if (axes.length === 0) return;

      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      let dy = e.deltaY * unit;
      let dx = e.deltaX * unit;
      // macOS reports a modifier-held mouse wheel on the x axis; a purely horizontal delta zooms there.
      // A plain wheel's horizontal delta (a trackpad swipe) pans instead.
      if (IS_MAC && !plain && dy === 0 && dx !== 0) {
        dy = dx;
        dx = 0;
      }
      const patch: ViewportPatch = {};
      // A trackpad pinch (ctrl+wheel with small, fractional deltas) moves a few px
      // per event; a ctrl+mouse-wheel notch is ~100 px and keeps the wheel speed.
      const pinch = plain && e.ctrlKey && Math.abs(dy) < PINCH_MAX_DELTA_PX;
      const factor = Math.exp(dy * (pinch ? PINCH_ZOOM_SPEED : WHEEL_ZOOM_SPEED));
      const lockedFactor = lockedAxesZoomFactor(ctrl, axes, factor);
      for (const axis of axes) {
        const frame = axisFrame(plotElement, axis.axis, latest.current.options);
        if (!frame) continue;
        let range: ViewportRange | null = currentRange(ctrl, axis);
        if (dy !== 0) {
          const anchor = valueAt(frame, frame.toSvg(e.clientX, e.clientY), range);
          range = axis.lockAspect
            ? zoomLocked(range, anchor, lockedFactor, axis.bounds)
            : zoomAt(range, anchor, factor, axis.bounds, minSpanFor(axis.bounds, axis.temporal));
        }
        if (dx !== 0 && axis.axis === 'x') {
          const base = range ?? axis.bounds;
          const delta = -panDelta(frame, dx * frame.scale, base);
          range = axis.lockAspect ? panLocked(base, delta, axis.bounds) : panBy(base, delta, axis.bounds);
        }
        patch[axis.column] = range;
      }
      if (Object.keys(patch).length > 0) ctrl.set(patch);
    };

    let session: PanSession | null = null;
    // Covers the cell while a pan runs: shows the grabbing cursor and keeps
    // marks from hovering/tooltipping under the pointer. Not `pointer-events:
    // none` on the plot: that inherited change restyles and repaints every
    // mark (~50k dots: ~1s across both ends of a pan), one element costs nothing.
    let panShield: HTMLDivElement | null = null;
    // Keeps a pan from selecting text. Not `user-select` on <body>: an
    // inherited style change there restyles the whole page (hundreds of ms
    // with a dense chart) at both ends of every pan.
    const preventSelection = (ev: Event) => ev.preventDefault();

    // Releasing Alt after Alt+wheel must not activate the browser menu bar
    // (Firefox on Windows/Linux toggles it on a bare Alt keyup).
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== 'Alt' || !suppressNextAltKeyUpGlobal) return;
      suppressNextAltKeyUpGlobal = false;
      e.preventDefault();
    };

    const endSession = () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerUp);
      document.removeEventListener('selectstart', preventSelection);
      panShield?.remove();
      panShield = null;
      session = null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const s = session;
      const ctrl = latest.current.controller;
      if (!s || e.pointerId !== s.pointerId || !ctrl) return;
      if (!s.started) {
        if (Math.hypot(e.clientX - s.startX, e.clientY - s.startY) < PAN_THRESHOLD_PX) return;
        s.started = true;
        panShield = document.createElement('div');
        panShield.style.cssText = 'position: absolute; inset: 0; z-index: 1; cursor: grabbing;';
        wrapper.appendChild(panShield);
        window.getSelection()?.removeAllRanges();
      }
      const patch: ViewportPatch = {};
      for (const { axis, frame, start } of s.axes) {
        const clientDelta = axis.axis === 'x' ? e.clientX - s.startX : e.clientY - s.startY;
        const delta = panDelta(frame, clientDelta * frame.scale, start);
        patch[axis.column] = axis.lockAspect ? panLocked(start, delta, axis.bounds) : panBy(start, delta, axis.bounds);
      }
      // Committed on release (flush below), however long the drag pauses.
      ctrl.set(patch, { holdCommit: true });
    };

    const onPointerUp = (e: PointerEvent) => {
      const s = session;
      if (!s || e.pointerId !== s.pointerId) return;
      endSession();
      if (s.started) {
        latest.current.controller?.flush();
        // The click that ends a pan must not pin a tooltip or dismiss a measurement.
        const swallow = (ev: MouseEvent) => {
          ev.stopPropagation();
          ev.preventDefault();
        };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
      } else if (s.target) {
        // A click without drag: hand the withheld pointerdown to the plot
        // (e.g. Plot's crosshair pointer toggles its sticky state on it).
        const replay = new PointerEvent('pointerdown', s.init);
        replayedEvents.add(replay);
        s.target.dispatchEvent(replay);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (replayedEvents.has(e)) return;
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return; // brush / measure gestures
      if ((e.target as Element | null)?.closest?.(`[${NO_PAN_ATTRIBUTE}]`)) return;
      const ctrl = latest.current.controller;
      const plotElement = latest.current.getPlotElement();
      if (!ctrl || !plotElement) return;
      const axes = resolveAxes()
        .map((axis) => ({
          axis,
          frame: axisFrame(plotElement, axis.axis, latest.current.options),
          start: currentRange(ctrl, axis),
        }))
        .filter((a): a is PanSession['axes'][number] => a.frame !== null);
      if (axes.length === 0) return;

      // Withhold the pointerdown from the plot until we know it's a click
      // (replayed on pointerup); otherwise a pan would also toggle Plot's
      // sticky crosshair. Click events are unaffected.
      e.stopPropagation();
      session = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        started: false,
        target: e.target,
        init: {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          isPrimary: e.isPrimary,
          button: e.button,
          buttons: e.buttons,
          clientX: e.clientX,
          clientY: e.clientY,
          screenX: e.screenX,
          screenY: e.screenY,
        },
        axes,
      };
      document.addEventListener('pointermove', onPointerMove);
      document.addEventListener('pointerup', onPointerUp);
      document.addEventListener('pointercancel', onPointerUp);
      document.addEventListener('selectstart', preventSelection);
    };

    const onDoubleClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.(`[${NO_PAN_ATTRIBUTE}]`)) return;
      const ctrl = latest.current.controller;
      const columns = resolveAxes().map((a) => a.column);
      if (!ctrl || columns.length === 0) return;
      ctrl.clear(columns);
    };

    const onPointerEnter = (e?: PointerEvent) => {
      latest.current.controller?.setHoveredCell(target);
      hintShownThisHover = false;
      setWheelCell({
        wrapper,
        onWheel,
        plain: () => plainWheelZoomCell(latest.current.options),
        hintsModifier: () => facetedMapCell(latest.current.options),
      });
      if (e) trackZoomModifier(e);
    };
    const onPointerLeave = () => {
      const ctrl = latest.current.controller;
      if (ctrl?.getHoveredCell() === target) ctrl.setHoveredCell(null);
      if (wheelCell?.wrapper === wrapper) setWheelCell(null);
    };

    window.addEventListener('keyup', onKeyUp, { capture: true });
    wrapper.addEventListener('pointerdown', onPointerDown, { capture: true });
    wrapper.addEventListener('dblclick', onDoubleClick);
    wrapper.addEventListener('pointerenter', onPointerEnter);
    wrapper.addEventListener('pointerleave', onPointerLeave);
    // Mounted (or re-enabled) under a resting pointer: no pointerenter will fire.
    try {
      if (wrapper.matches(':hover')) onPointerEnter();
    } catch {
      // ':hover' unsupported (e.g. test DOM)
    }
    return () => {
      // A pan torn down mid-drag still owes its held commit.
      const heldPan = session?.started;
      endSession();
      if (heldPan) latest.current.controller?.flush();
      onPointerLeave();
      window.removeEventListener('keyup', onKeyUp, { capture: true });
      wrapper.removeEventListener('pointerdown', onPointerDown, { capture: true });
      wrapper.removeEventListener('dblclick', onDoubleClick);
      wrapper.removeEventListener('pointerenter', onPointerEnter);
      wrapper.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [wrapperRef, hasAxes]);
}
