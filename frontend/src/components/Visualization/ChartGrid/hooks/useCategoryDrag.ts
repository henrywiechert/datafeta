// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CategoryAxisInfo } from '../../../../observable-plot-generator/domains/categoryAxis';
import type { CategoryAxisActions } from '../../../../utils/categoryAxisActions';
import type { CategorySelection, CategorySelectionStore } from '../categorySelection';
import { swallowReleaseClick, trackMouseDrag } from '../utils/mouseDrag';

/** The chart scrolls while the pointer is this close to an edge of its visible part. */
const SCROLL_ZONE_PX = 40;
const SCROLL_PX_PER_SECOND = 720;

/** The categories one can be dragged between: those of a scale, or facet headers side by side. */
export interface CategoryDragScale {
  info: CategoryAxisInfo;
  /** The space they take up, in viewport pixels. */
  rect: DOMRect;
  /** The gap next to a place in the viewport: before the category at this index, or behind the last one. */
  gapAt: (client: number) => number;
}

export interface CategoryDragState {
  /** The dragged categories. */
  values: any[];
  /** The gap they would move to; null where the order would not change. */
  dropsAt: number | null;
  group: string;
  clientX: number;
  clientY: number;
}

interface UseCategoryDragArgs {
  axis: 'x' | 'y';
  store: CategorySelectionStore;
  actions: CategoryAxisActions;
  /** As it is now: a new chart can arrive during a drag. Null if the group is gone. */
  scaleOf: (group: string) => CategoryDragScale | null;
}

/** The nearest ancestor that scrolls along the axis. */
function scrollerOf(element: Element, axis: 'x' | 'y'): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node)[axis === 'x' ? 'overflowX' : 'overflowY'];
    const scrolls = axis === 'x' ? node.scrollWidth > node.clientWidth : node.scrollHeight > node.clientHeight;
    if (scrolls && (overflow === 'auto' || overflow === 'scroll')) return node;
  }
  return null;
}

/**
 * Drags categories along their scale, or facet headers within their group, with
 * the mouse. Fingers don't drag: on tablets they scroll. Escape cancels.
 */
export function useCategoryDrag(args: UseCategoryDragArgs) {
  const latest = useRef(args);
  latest.current = args;
  const [drag, setDrag] = useState<CategoryDragState | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelRef.current?.(), []);

  /**
   * For the press on a category. `dragged` becomes the selection once the press
   * is a drag. It is not read from the store again, as a new chart clears that.
   */
  const startDrag = useCallback((press: React.PointerEvent, dragged: CategorySelection, group: string = '') => {
    if (press.button !== 0 || press.pointerType !== 'mouse') return;
    if (press.shiftKey || press.ctrlKey || press.metaKey) return;
    const { axis, store } = latest.current;
    const { values } = dragged;
    const pressed = latest.current.scaleOf(group);
    const canMove = (info: CategoryAxisInfo, to: number) => latest.current.actions.canMove(info, values, to);
    if (!pressed || (!canMove(pressed.info, 0) && !canMove(pressed.info, pressed.info.values.length))) return;

    const scroller = scrollerOf(press.currentTarget, axis);
    let pointer: PointerEvent | null = null;
    let gap: number | null = null;
    let dropsAt: number | null = null;
    let frame = 0;
    let lastFrame = 0;

    const update = () => {
      const scale = latest.current.scaleOf(group);
      if (!pointer || !scale) return;
      const next = scale.gapAt(axis === 'x' ? pointer.clientX : pointer.clientY);
      // Not with every movement of the pointer: it sorts the categories of the result.
      if (next !== gap) dropsAt = canMove(scale.info, next) ? next : null;
      gap = next;
      setDrag({ values, dropsAt, group, clientX: pointer.clientX, clientY: pointer.clientY });
    };

    const scroll = (now: number) => {
      frame = requestAnimationFrame(scroll);
      // By time, as displays differ in their frames per second; without a jump after a pause.
      const distance = lastFrame === 0 ? 0 : (Math.min(now - lastFrame, 50) / 1000) * SCROLL_PX_PER_SECOND;
      lastFrame = now;
      const scale = latest.current.scaleOf(group)?.rect;
      if (!pointer || !scroller || !scale) return;
      const view = scroller.getBoundingClientRect();
      const [at, viewStart, viewEnd, scaleStart, scaleEnd] = axis === 'x'
        ? [pointer.clientX, view.left, view.left + scroller.clientWidth, scale.left, scale.right]
        : [pointer.clientY, view.top, view.top + scroller.clientHeight, scale.top, scale.bottom];
      // Only as far as these categories go, not on to the next facet.
      const step = at < viewStart + SCROLL_ZONE_PX && scaleStart < viewStart
        ? -distance
        : at > viewEnd - SCROLL_ZONE_PX && scaleEnd > viewEnd ? distance : 0;
      if (step === 0) return;
      if (axis === 'x') scroller.scrollLeft += step;
      else scroller.scrollTop += step;
      update();
    };

    const finish = () => {
      cancelAnimationFrame(frame);
      cancelRef.current = null;
      setDrag(null);
    };

    cancelRef.current?.();
    cancelRef.current = trackMouseDrag(press, axis, {
      onMove: (event) => {
        if (!pointer) {
          store.set(dragged);
          frame = requestAnimationFrame(scroll);
        }
        pointer = event;
        update();
      },
      onDrop: () => {
        finish();
        swallowReleaseClick();
        const info = latest.current.scaleOf(group)?.info;
        if (!info || gap === null || !canMove(info, gap)) return;
        store.set(dragged);
        store.keepForNextChart();
        latest.current.actions.onMove(info, values, gap);
      },
      onCancel: () => {
        finish();
        // The button is still down after Escape; its release is no click either.
        if (pointer) document.addEventListener('pointerup', swallowReleaseClick, { once: true });
      },
    });
  }, []);

  return { drag, startDrag };
}
