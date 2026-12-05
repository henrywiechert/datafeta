// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DashboardDropSide } from '../../types';

/** Pointer travel before a press on a tile header becomes a drag. */
const DRAG_THRESHOLD_PX = 5;
/** Share of a tile's width or height, from each edge, that drops beside it rather than on it. */
const EDGE_SHARE = 0.3;
/** Width of the bands along the dashboard's outer edges. */
export const OUTER_BAND_PX = 16;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where a dragged tile would go: beside or on a tile, or along an edge of the dashboard (`targetId` null). */
export interface TileDropTarget {
  targetId: string | null;
  side: DashboardDropSide;
}

export interface TileDragState {
  tileId: string;
  /** The dragged tile, in client coordinates. */
  source: Box;
  target: TileDropTarget | null;
  /** The area the tile would take, in client coordinates. */
  landing: Box | null;
}

const nearestEdge = (distances: Array<[DashboardDropSide, number]>) =>
  distances.reduce((best, entry) => (entry[1] < best[1] ? entry : best));

/** The side of a tile a point is on: an edge within its outer 30 % on that axis, else the center. */
export function dropZoneAt(box: Box, x: number, y: number): DashboardDropSide {
  const fx = (x - box.left) / box.width;
  const fy = (y - box.top) / box.height;
  const [side, share] = nearestEdge([['left', fx], ['right', 1 - fx], ['top', fy], ['bottom', 1 - fy]]);
  return share < EDGE_SHARE ? side : 'center';
}

/** The part of a box a tile dropped on that side would take: a half, or all of it for `center`. */
export function landingBox(box: Box, side: DashboardDropSide): Box {
  const halfWidth = box.width / 2;
  const halfHeight = box.height / 2;
  switch (side) {
    case 'left': return { ...box, width: halfWidth };
    case 'right': return { ...box, left: box.left + halfWidth, width: halfWidth };
    case 'top': return { ...box, height: halfHeight };
    case 'bottom': return { ...box, top: box.top + halfHeight, height: halfHeight };
    case 'center': return box;
  }
}

function outerBandAt(box: Box, x: number, y: number): DashboardDropSide | null {
  const right = box.left + box.width;
  const bottom = box.top + box.height;
  if (x < box.left || x > right || y < box.top || y > bottom) return null;
  const [side, distance] = nearestEdge([['left', x - box.left], ['right', right - x], ['top', y - box.top], ['bottom', bottom - y]]);
  return distance <= OUTER_BAND_PX ? side : null;
}

const contains = (box: Box, x: number, y: number) =>
  x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height;

/** A DOMRect's fields are prototype getters, which a spread would drop. */
const measure = (element: Element): Box => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
};

/**
 * Dragging a tile by its header onto another tile, like docking in an IDE.
 * `startDrag` goes on the header's pointer-down; a press on a button there
 * does not start a drag, and neither does a press that moves less than 5 px.
 * During the drag the tiles (elements with `data-tile-id` inside the layout)
 * and the bands along the layout's outer edges are hit-tested against the
 * boxes measured when it started; the layout does not change meanwhile.
 * Releasing over a target calls `onDrop`; Escape, `pointercancel` or a release
 * elsewhere ends the drag with no change.
 */
export function useTileDrag(
  layoutRef: React.RefObject<HTMLElement>,
  onDrop: (tileId: string, target: TileDropTarget) => void,
) {
  const [drag, setDrag] = useState<TileDragState | null>(null);
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), []);

  const startDrag = useCallback((event: React.PointerEvent, tileId: string) => {
    const layout = layoutRef.current;
    if (!layout || event.button !== 0) return;
    if ((event.target as Element).closest('button, a, input, [role="button"]')) return;
    // No text selection or focus change while the pointer travels over the tiles.
    event.preventDefault();

    const startX = event.clientX;
    const startY = event.clientY;
    let layoutBox: Box | null = null;
    let tiles: Array<{ id: string; box: Box }> = [];
    let source: Box | null = null;
    let target: TileDropTarget | null = null;
    let shown = false;

    const targetAt = (x: number, y: number): { target: TileDropTarget; landing: Box } | null => {
      const band = outerBandAt(layoutBox!, x, y);
      if (band) return { target: { targetId: null, side: band }, landing: landingBox(layoutBox!, band) };
      const hit = tiles.find((candidate) => contains(candidate.box, x, y));
      if (!hit || hit.id === tileId) return null;
      const side = dropZoneAt(hit.box, x, y);
      return { target: { targetId: hit.id, side }, landing: landingBox(hit.box, side) };
    };

    const handleMove = (moveEvent: PointerEvent) => {
      if (!layoutBox) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < DRAG_THRESHOLD_PX) return;
        layoutBox = measure(layout);
        tiles = Array.from(layout.querySelectorAll<HTMLElement>('[data-tile-id]'))
          .map((element) => ({ id: element.dataset.tileId!, box: measure(element) }));
        source = tiles.find((candidate) => candidate.id === tileId)?.box ?? layoutBox;
      }
      const next = targetAt(moveEvent.clientX, moveEvent.clientY);
      const unchanged = next?.target.targetId === target?.targetId && next?.target.side === target?.side;
      if (unchanged && shown) return;
      shown = true;
      target = next?.target ?? null;
      setDrag({ tileId, source: source!, target, landing: next?.landing ?? null });
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', cleanup);
      window.removeEventListener('keydown', handleKey);
      cleanupRef.current = null;
      setDrag(null);
    };

    function handleUp() {
      const dropped = layoutBox ? target : null;
      cleanup();
      if (dropped) onDropRef.current(tileId, dropped);
    }

    function handleKey(keyEvent: KeyboardEvent) {
      if (keyEvent.key !== 'Escape') return;
      keyEvent.preventDefault();
      cleanup();
    }

    cleanupRef.current?.();
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', cleanup);
    window.addEventListener('keydown', handleKey);
    cleanupRef.current = cleanup;
  }, [layoutRef]);

  return { drag, startDrag };
}
