// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only

/** Pointer travel before a press becomes a drag; below it stays a click. */
const DRAG_THRESHOLD_PX = 4;

interface MouseDragHandlers {
  /** From the moment the press has become a drag. */
  onMove: (event: PointerEvent) => void;
  /** Released after a drag. */
  onDrop: () => void;
  /** Released without a drag, cancelled with Escape, or by the returned function. */
  onCancel: () => void;
}

/**
 * Follows the mouse on the document after a press on a scale, until the release
 * or Escape. Returns a function that cancels it.
 */
export function trackMouseDrag(
  press: { clientX: number; clientY: number },
  axis: 'x' | 'y',
  { onMove, onDrop, onCancel }: MouseDragHandlers,
): () => void {
  const along = (event: { clientX: number; clientY: number }) => (axis === 'x' ? event.clientX : event.clientY);
  let dragging = false;

  const handleMove = (event: PointerEvent) => {
    if (!dragging && Math.abs(along(event) - along(press)) < DRAG_THRESHOLD_PX) return;
    dragging = true;
    onMove(event);
  };
  const stop = () => {
    document.removeEventListener('pointermove', handleMove);
    document.removeEventListener('pointerup', handleUp);
    document.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', handleKeyDown, true);
  };
  const cancel = () => {
    stop();
    onCancel();
  };
  const handleUp = () => {
    if (!dragging) return cancel();
    stop();
    onDrop();
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  };
  document.addEventListener('pointermove', handleMove);
  document.addEventListener('pointerup', handleUp);
  document.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', handleKeyDown, true);
  return cancel;
}

/** Window in which the click that belongs to a release arrives. */
const RELEASE_CLICK_MS = 300;

/** Swallow the click the browser sends after the release of a drag. */
export function swallowReleaseClick(): void {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), RELEASE_CLICK_MS);
}
