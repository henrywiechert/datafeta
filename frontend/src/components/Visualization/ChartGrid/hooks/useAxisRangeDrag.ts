// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState } from 'react';
import { draggedEndValue, type AxisEnd } from '../utils/axisRangeDrag';

/** Pointer travel before a press becomes a drag; below it stays a click. */
const DRAG_THRESHOLD_PX = 4;

interface UseAxisRangeDragArgs {
  axis: 'x' | 'y';
  domain: [number, number];
  reverse: boolean;
  /** Called when the value changes; null once nothing is dragged any more. */
  onPreview: (drag: { end: AxisEnd; value: number } | null) => void;
  onCommit: (end: AxisEnd, value: number) => void;
}

export interface AxisRangeDragState {
  end: AxisEnd;
  value: number;
  clientX: number;
  clientY: number;
}

/**
 * Drags an end of a value scale with the mouse. Fingers and pens don't drag:
 * on tablets the resize handles cover most of the scale. Escape cancels.
 */
export function useAxisRangeDrag(args: UseAxisRangeDragArgs) {
  const latest = useRef(args);
  latest.current = args;
  const [drag, setDrag] = useState<AxisRangeDragState | null>(null);
  const movedRef = useRef(false);
  const cancelRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelRef.current?.(), []);

  /** For the pointerdown on the part of the scale that drags `end`; `scale` is the whole of it. */
  const startDrag = useCallback((e: React.PointerEvent, end: AxisEnd, scale: Element) => {
    movedRef.current = false;
    if (e.button !== 0 || e.pointerType !== 'mouse') return;

    const { axis, domain, reverse } = latest.current;
    const rect = scale.getBoundingClientRect();
    const start = axis === 'x' ? e.clientX : e.clientY;
    const positionOf = (client: number) => {
      const at = axis === 'x' ? (client - rect.left) / rect.width : 1 - (client - rect.top) / rect.height;
      return reverse ? 1 - at : at;
    };
    let value: number | null = null;

    const onMove = (move: PointerEvent) => {
      const client = axis === 'x' ? move.clientX : move.clientY;
      if (!movedRef.current && Math.abs(client - start) < DRAG_THRESHOLD_PX) return;
      movedRef.current = true;
      const next = draggedEndValue(domain, end, positionOf(start), positionOf(client));
      if (next !== value) latest.current.onPreview({ end, value: next });
      value = next;
      setDrag({ end, value: next, clientX: move.clientX, clientY: move.clientY });
    };
    const stop = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', onKeyDown, true);
      cancelRef.current = null;
      setDrag(null);
    };
    const cancel = () => {
      stop();
      latest.current.onPreview(null);
    };
    const onUp = () => {
      if (value === null) return cancel();
      stop();
      latest.current.onCommit(end, value);
    };
    const onKeyDown = (key: KeyboardEvent) => {
      if (key.key !== 'Escape') return;
      key.preventDefault();
      key.stopPropagation();
      cancel();
    };
    cancelRef.current?.();
    cancelRef.current = cancel;
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', onKeyDown, true);
  }, []);

  /** Whether a click only ends a drag (also a cancelled one). Asking takes it back. */
  const takeDragClick = useCallback(() => {
    const moved = movedRef.current;
    movedRef.current = false;
    return moved;
  }, []);

  return { drag, startDrag, takeDragClick };
}
