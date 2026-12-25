// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState } from 'react';
import { categoryGapAt, type CategoryBands } from '../utils/categoryBands';
import { swallowReleaseClick, trackMouseDrag } from '../utils/mouseDrag';

/** The chart scrolls while the pointer is this close to an edge of its visible part. */
const SCROLL_ZONE_PX = 40;
const SCROLL_PX_PER_SECOND = 720;

/** Where a drag would drop: before the category at this index, or behind the last one. */
export interface CategoryDragState {
  gap: number;
  clientX: number;
  clientY: number;
}

interface UseCategoryDragArgs {
  axis: 'x' | 'y';
  layerRef: React.RefObject<HTMLElement | null>;
  readBands: () => CategoryBands;
  onDrop: (gap: number) => void;
}

/** The nearest ancestor that scrolls along the axis. */
function scrollerOf(element: HTMLElement, axis: 'x' | 'y'): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node)[axis === 'x' ? 'overflowX' : 'overflowY'];
    const scrolls = axis === 'x' ? node.scrollWidth > node.clientWidth : node.scrollHeight > node.clientHeight;
    if (scrolls && (overflow === 'auto' || overflow === 'scroll')) return node;
  }
  return null;
}

/**
 * Drags categories along their scale with the mouse. Fingers don't drag: on
 * tablets they scroll, and the menu moves categories. Escape cancels.
 */
export function useCategoryDrag(args: UseCategoryDragArgs) {
  const latest = useRef(args);
  latest.current = args;
  const [drag, setDrag] = useState<CategoryDragState | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelRef.current?.(), []);

  /** For the press on a category; `onStart` runs once it has become a drag. */
  const startDrag = useCallback((press: React.PointerEvent, onStart: () => void) => {
    const { axis, layerRef } = latest.current;
    const layer = layerRef.current;
    if (!layer) return;
    const scroller = scrollerOf(layer, axis);
    let pointer: PointerEvent | null = null;
    let gap = 0;
    let frame = 0;
    let lastFrame = 0;

    const update = () => {
      if (!pointer) return;
      const rect = layer.getBoundingClientRect();
      const fraction = axis === 'x' ? (pointer.clientX - rect.left) / rect.width : (pointer.clientY - rect.top) / rect.height;
      gap = categoryGapAt(latest.current.readBands(), fraction);
      const { clientX, clientY } = pointer;
      setDrag((previous) =>
        previous?.gap === gap && previous.clientX === clientX && previous.clientY === clientY ? previous : { gap, clientX, clientY });
    };

    const scroll = (now: number) => {
      frame = requestAnimationFrame(scroll);
      // By time, as displays differ in their frames per second; without a jump after a pause.
      const distance = lastFrame === 0 ? 0 : (Math.min(now - lastFrame, 50) / 1000) * SCROLL_PX_PER_SECOND;
      lastFrame = now;
      if (!pointer || !scroller) return;
      const view = scroller.getBoundingClientRect();
      const scale = layer.getBoundingClientRect();
      const [at, viewStart, viewEnd, scaleStart, scaleEnd] = axis === 'x'
        ? [pointer.clientX, view.left, view.left + scroller.clientWidth, scale.left, scale.right]
        : [pointer.clientY, view.top, view.top + scroller.clientHeight, scale.top, scale.bottom];
      // Only as far as this scale goes, not on to the next facet.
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
          onStart();
          frame = requestAnimationFrame(scroll);
        }
        pointer = event;
        update();
      },
      onDrop: () => {
        finish();
        swallowReleaseClick();
        latest.current.onDrop(gap);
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
