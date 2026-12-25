// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState } from 'react';
import { draggedEndValue, type AxisEnd } from '../utils/axisRangeDrag';
import { trackMouseDrag } from '../utils/mouseDrag';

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

    const onCancel = () => {
      cancelRef.current = null;
      setDrag(null);
      latest.current.onPreview(null);
    };
    cancelRef.current?.();
    cancelRef.current = trackMouseDrag(e, axis, {
      onMove: (move) => {
        movedRef.current = true;
        const next = draggedEndValue(domain, end, positionOf(start), positionOf(axis === 'x' ? move.clientX : move.clientY));
        if (next !== value) latest.current.onPreview({ end, value: next });
        value = next;
        setDrag({ end, value: next, clientX: move.clientX, clientY: move.clientY });
      },
      onDrop: () => {
        if (value === null) return onCancel();
        cancelRef.current = null;
        setDrag(null);
        latest.current.onCommit(end, value);
      },
      onCancel,
    });
  }, []);

  /** Whether a click only ends a drag (also a cancelled one). Asking takes it back. */
  const takeDragClick = useCallback(() => {
    const moved = movedRef.current;
    movedRef.current = false;
    return moved;
  }, []);

  return { drag, startDrag, takeDragClick };
}
