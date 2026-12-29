// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useRef, useState, useEffect } from 'react';
import { T } from '../../../theme/tokens';
import { devLog } from '../../../utils/devLog';
import { setMeasuringActive } from './utils/ganttMeasure';

const LOCK_THRESHOLD_PX = 5;
/** Width of the strip along each border in which a drag selects one direction. */
const BORDER_STRIP_PX = 24;
/** In a small cell the strips take this share of its shorter side instead. */
const BORDER_STRIP_SHARE = 0.15;

interface Point { x: number; y: number }

/**
 * What a zoom drag selects where a rectangle is possible. A drag that starts
 * close to a border and stays along it selects one direction: along the top or
 * bottom a range of x, along the left or right a range of y. So does a drag
 * without height or width, whose rectangle would be empty. Everything else is
 * a rectangle. Null while the drag is too short to tell.
 */
export function rectangleDragSelection(
  origin: Point,
  current: Point,
  cell: { width: number; height: number },
): 'x' | 'y' | 'rectangle' | null {
  const dx = Math.abs(current.x - origin.x);
  const dy = Math.abs(current.y - origin.y);
  if (dx < LOCK_THRESHOLD_PX && dy < LOCK_THRESHOLD_PX) return null;
  if (dy < LOCK_THRESHOLD_PX) return 'x';
  if (dx < LOCK_THRESHOLD_PX) return 'y';

  const strip = Math.min(BORDER_STRIP_PX, Math.min(cell.width, cell.height) * BORDER_STRIP_SHARE);
  const stripAt = (position: number, extent: number) =>
    (position <= strip ? 'start' : position >= extent - strip ? 'end' : null);
  const staysIn = (from: number, to: number, extent: number) =>
    stripAt(from, extent) !== null && stripAt(from, extent) === stripAt(to, extent);
  const alongX = staysIn(origin.y, current.y, cell.height);
  const alongY = staysIn(origin.x, current.x, cell.width);
  // In a corner both hold until the drag leaves one of the two strips.
  if (alongX && alongY) return dx >= dy ? 'x' : 'y';
  if (alongX) return 'x';
  if (alongY) return 'y';
  return 'rectangle';
}

const globalLabelStyle: React.CSSProperties = {
  position: 'absolute',
  top: 2,
  left: 4,
  fontSize: 11,
  whiteSpace: 'nowrap',
  color: T.textSecondary,
};

/** Where a rectangle is possible the label can lie over a map, whose tiles are light in the dark theme, too. */
const rectangleGlobalLabelStyle: React.CSSProperties = {
  ...globalLabelStyle,
  padding: '0 4px',
  borderRadius: 2,
  backgroundColor: T.chartPlotBg,
};

/** 'zoom' creates/updates a filter (existing behavior); 'measure' is reserved for span measurement. */
export type BrushGesture = 'zoom' | 'measure';

export interface BrushResult {
  axis: 'x' | 'y';
  /** min(origin, current) along the locked axis — use for a simple range (e.g. zoom). */
  startPx: number;
  /** max(origin, current) along the locked axis. */
  endPx: number;
  gesture: BrushGesture;
  /** Literal (not min/max'd) position along the locked axis where the drag began. */
  originAxisPx: number;
  /** Literal (not min/max'd) position along the locked axis right now. */
  currentAxisPx: number;
  /** Position along the OTHER axis at drag origin — lets consumers know which "row" the drag started in. */
  originCrossAxisPx: number;
  /** Position along the OTHER axis right now — the row currently under the pointer. */
  currentCrossAxisPx: number;
  /** Zoom only: Shift was held at release, so the zoom applies to all sheets. */
  global?: boolean;
}

/** A rectangle dragged for a zoom, from the lower to the higher client coordinate. */
export interface BrushRectangle {
  clientX: [number, number];
  clientY: [number, number];
  /** Shift was held at release, so the zoom applies to all sheets. */
  global: boolean;
}

interface BrushOverlayProps {
  disabled?: boolean;
  onBrushEnd: (result: BrushResult) => void;
  /**
   * Set where a zoom can select both axes at once (maps, scatter charts): the
   * drag draws a rectangle. Along a border it still selects one direction and
   * ends in `onBrushEnd` (see rectangleDragSelection).
   */
  onRectangleEnd?: (rectangle: BrushRectangle) => void;
  /** Fired continuously while a locked drag is in progress (not just at the end), so callers can live-preview the result (e.g. snapped measurement). */
  onBrushMove?: (result: BrushResult) => void;
  /** Allow Alt/Option+drag to resolve as the 'measure' gesture (default false: ignored, same as no modifier). */
  measureEnabled?: boolean;
  /**
   * Axis a 'measure' drag always locks to, whatever direction it starts in
   * (the Gantt timeline axis; measuring across categories means nothing).
   * Unset: measure locks like zoom, to the dominant drag direction.
   */
  measureAxis?: 'x' | 'y';
  /** Fired when a new drag begins (any gesture), before it's known to complete — lets callers clear stale state from a previous gesture. */
  onDragStart?: () => void;
  children: React.ReactNode;
}

interface BrushState {
  active: boolean;
  /** What the drag selects, once it is long enough: a range along an axis, or a rectangle. */
  locked: 'x' | 'y' | 'rectangle' | null;
  gesture: BrushGesture | null;
  originX: number;
  originY: number;
  currentX: number;
  currentY: number;
  shiftHeld: boolean;
}

const initialBrushState: BrushState = {
  active: false,
  locked: null,
  gesture: null,
  originX: 0,
  originY: 0,
  currentX: 0,
  currentY: 0,
  shiftHeld: false,
};

/**
 * Resolve which drag gesture a pointerdown represents: Ctrl (Win/Linux) or Cmd
 * (Mac) for zoom-brush (existing behavior), Alt/Option for span measurement
 * (only when `measureEnabled`). Returns null when neither applies (no drag
 * should start).
 */
function resolveGestureKind(e: PointerEvent | React.PointerEvent, measureEnabled: boolean): BrushGesture | null {
  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform);
  const zoomModifierHeld = isMac ? e.metaKey : e.ctrlKey;
  if (zoomModifierHeld) return 'zoom';
  if (measureEnabled && e.altKey) return 'measure';
  return null;
}

/**
 * Wraps chart content and captures modifier+drag to produce a 1D brush selection,
 * or with `onRectangleEnd` a rectangle everywhere but along the borders.
 *
 * Requires Ctrl (Win/Linux) or Cmd (Mac) to be held when starting the drag;
 * Shift held at release marks the zoom as global (all sheets). Escape cancels.
 * Uses document-level listeners for move/up to guarantee reliable event capture
 * regardless of which child element the pointer is over, and claims the
 * pointerdown in the capture phase so chart content cannot swallow it.
 */
const BrushOverlay: React.FC<BrushOverlayProps> = ({ disabled, onBrushEnd, onRectangleEnd, onBrushMove, measureEnabled = false, measureAxis, onDragStart, children }) => {
  const [brush, setBrush] = useState<BrushState>(initialBrushState);
  const brushRef = useRef<BrushState>(initialBrushState);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const onBrushEndRef = useRef(onBrushEnd);
  onBrushEndRef.current = onBrushEnd;
  const onRectangleEndRef = useRef(onRectangleEnd);
  onRectangleEndRef.current = onRectangleEnd;
  const onBrushMoveRef = useRef(onBrushMove);
  onBrushMoveRef.current = onBrushMove;
  const onDragStartRef = useRef(onDragStart);
  onDragStartRef.current = onDragStart;
  const measureAxisRef = useRef(measureAxis);
  measureAxisRef.current = measureAxis;

  const getLocalCoords = useCallback((e: PointerEvent) => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }, []);

  /** The position, or the nearest one inside the cell: a rectangle ends at the edge of the map. */
  const insideCell = useCallback((point: { x: number; y: number }) => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return point;
    return {
      x: Math.min(Math.max(point.x, 0), rect.width),
      y: Math.min(Math.max(point.y, 0), rect.height),
    };
  }, []);

  useEffect(() => {
    const b = brushRef.current;
    if (!b.active) return;

    const handleMove = (e: PointerEvent) => {
      if (!brushRef.current.gesture) return; // cancelled with Escape
      const local = getLocalCoords(e);
      if (!local) return;
      const coords = onRectangleEndRef.current ? insideCell(local) : local;

      let locked = brushRef.current.locked;
      const cell = wrapperRef.current?.getBoundingClientRect();
      if (brushRef.current.gesture === 'zoom' && onRectangleEndRef.current && cell) {
        // Not locked for good: leaving the strip along a border turns a band into a rectangle.
        const { originX, originY } = brushRef.current;
        locked = rectangleDragSelection({ x: originX, y: originY }, coords, cell);
      } else if (!locked) {
        const dx = Math.abs(coords.x - brushRef.current.originX);
        const dy = Math.abs(coords.y - brushRef.current.originY);
        if (dx >= LOCK_THRESHOLD_PX || dy >= LOCK_THRESHOLD_PX) {
          locked = brushRef.current.gesture === 'measure' && measureAxisRef.current
            ? measureAxisRef.current
            : (dx >= dy ? 'x' : 'y');
        }
      }

      const next: BrushState = { ...brushRef.current, locked, currentX: coords.x, currentY: coords.y, shiftHeld: e.shiftKey };
      brushRef.current = next;
      setBrush(next);

      if (locked && locked !== 'rectangle' && next.gesture) {
        const originAxisPx = locked === 'x' ? next.originX : next.originY;
        const currentAxisPx = locked === 'x' ? coords.x : coords.y;
        const originCrossAxisPx = locked === 'x' ? next.originY : next.originX;
        const currentCrossAxisPx = locked === 'x' ? coords.y : coords.x;
        onBrushMoveRef.current?.({
          axis: locked,
          startPx: Math.min(originAxisPx, currentAxisPx),
          endPx: Math.max(originAxisPx, currentAxisPx),
          gesture: next.gesture,
          originAxisPx,
          currentAxisPx,
          originCrossAxisPx,
          currentCrossAxisPx,
        });
      }
    };

    const handleUp = (e: PointerEvent) => {
      const b = brushRef.current;
      devLog('[BrushOverlay] pointerup', { active: b.active, locked: b.locked, gesture: b.gesture });

      if (b.locked === 'rectangle' && b.gesture) {
        const rect = wrapperRef.current?.getBoundingClientRect();
        if (rect) {
          onRectangleEndRef.current?.({
            clientX: [rect.left + Math.min(b.originX, b.currentX), rect.left + Math.max(b.originX, b.currentX)],
            clientY: [rect.top + Math.min(b.originY, b.currentY), rect.top + Math.max(b.originY, b.currentY)],
            global: e.shiftKey,
          });
        }
      } else if (b.locked && b.locked !== 'rectangle' && b.gesture) {
        // Where a rectangle is possible the band ends where its preview did, inside the cell.
        const coords = b.gesture === 'zoom' && onRectangleEndRef.current ? null : getLocalCoords(e);
        const cur = coords ?? { x: b.currentX, y: b.currentY };
        const start = b.locked === 'x' ? b.originX : b.originY;
        const end = b.locked === 'x' ? cur.x : cur.y;
        devLog('[BrushOverlay] brush end', { axis: b.locked, gesture: b.gesture, start, end, dist: Math.abs(end - start) });
        if (Math.abs(end - start) >= LOCK_THRESHOLD_PX) {
          const originCrossAxisPx = b.locked === 'x' ? b.originY : b.originX;
          const currentCrossAxisPx = b.locked === 'x' ? cur.y : cur.x;
          onBrushEndRef.current({
            axis: b.locked,
            startPx: Math.min(start, end),
            endPx: Math.max(start, end),
            gesture: b.gesture,
            originAxisPx: start,
            currentAxisPx: end,
            originCrossAxisPx,
            currentCrossAxisPx,
            ...(b.gesture === 'zoom' && { global: e.shiftKey }),
          });
        }
      }

      if (b.gesture === 'measure') setMeasuringActive(false);
      brushRef.current = initialBrushState;
      setBrush(initialBrushState);
    };

    // Shift pressed or released without moving the pointer still restyles the band.
    const handleShiftKey = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' || brushRef.current.shiftHeld === e.shiftKey) return;
      const next: BrushState = { ...brushRef.current, shiftHeld: e.shiftKey };
      brushRef.current = next;
      setBrush(next);
    };

    // Escape cancels the gesture. The drag stays claimed (no gesture) until
    // pointerup, so the rest of it can't hover marks or start a pan.
    const handleEscape = (e: KeyboardEvent) => {
      const { gesture } = brushRef.current;
      if (e.key !== 'Escape' || !gesture) return;
      if (gesture === 'measure') {
        // Left to propagate: the measurement's own Escape handler clears the live preview.
        setMeasuringActive(false);
      } else {
        // Only the brush is cancelled; a pinned tooltip or highlight stays.
        e.stopPropagation();
      }
      const next: BrushState = { ...brushRef.current, gesture: null, locked: null };
      brushRef.current = next;
      setBrush(next);
    };

    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp);
    window.addEventListener('keydown', handleShiftKey);
    window.addEventListener('keyup', handleShiftKey);
    window.addEventListener('keydown', handleEscape, { capture: true });
    return () => {
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
      window.removeEventListener('keydown', handleShiftKey);
      window.removeEventListener('keyup', handleShiftKey);
      window.removeEventListener('keydown', handleEscape, { capture: true });
      // Unmounted mid-drag: don't leave hover suppressed page-wide.
      if (brushRef.current.gesture === 'measure') setMeasuringActive(false);
    };
  }, [brush.active, getLocalCoords, insideCell]);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (disabled || e.button !== 0) return;
    const gesture = resolveGestureKind(e, measureEnabled);
    if (!gesture) return;

    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return;

    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // A brush drag belongs to the brush alone. Plot's pointer interaction
    // (crosshair overlay) toggles its sticky state on pointerdown and calls
    // stopImmediatePropagation, which would otherwise swallow this event
    // before it bubbled back up here — so it is handled in the capture phase
    // and kept from reaching the plot.
    e.stopPropagation();

    onDragStartRef.current?.();
    if (gesture === 'measure') setMeasuringActive(true);

    const next: BrushState = {
      active: true,
      locked: null,
      gesture,
      originX: x,
      originY: y,
      currentX: x,
      currentY: y,
      shiftHeld: e.shiftKey,
    };
    brushRef.current = next;
    setBrush(next);
  }, [disabled, measureEnabled]);

  // Build the visual highlight band (pointer-events: none so it doesn't block tooltips).
  // 'measure' has no band of its own here: the snapped measurement overlay
  // (driven by onBrushMove/onBrushEnd) is the only visual for that gesture,
  // so dragging shows the real snapped result instead of the raw drag extent.
  let bandStyle: React.CSSProperties | undefined;
  if (brush.active && brush.locked && brush.gesture === 'zoom') {
    const minX = Math.min(brush.originX, brush.currentX);
    const maxX = Math.max(brush.originX, brush.currentX);
    const minY = Math.min(brush.originY, brush.currentY);
    const maxY = Math.max(brush.originY, brush.currentY);
    const edge = `1px ${brush.shiftHeld ? 'dashed' : 'solid'} ${T.chartBrushEdge}`;
    // Map tiles are light in the dark theme, too, where the edge alone is hard to see.
    const overMap = !!onRectangleEnd;

    if (brush.locked === 'rectangle') {
      bandStyle = {
        position: 'absolute',
        left: minX,
        top: minY,
        width: maxX - minX,
        height: maxY - minY,
        boxSizing: 'border-box',
        backgroundColor: T.chartBrushFill,
        border: edge,
        outline: `1px ${brush.shiftHeld ? 'dashed' : 'solid'} ${T.chartPlotBg}`,
        pointerEvents: 'none',
        zIndex: 3,
      };
    } else if (brush.locked === 'x') {
      bandStyle = {
        position: 'absolute',
        left: minX,
        top: 0,
        width: maxX - minX,
        height: '100%',
        backgroundColor: T.chartBrushFill,
        borderLeft: edge,
        borderRight: edge,
        ...(overMap && { boxShadow: `1px 0 0 ${T.chartPlotBg}, -1px 0 0 ${T.chartPlotBg}` }),
        pointerEvents: 'none',
        zIndex: 3,
      };
    } else {
      bandStyle = {
        position: 'absolute',
        left: 0,
        top: minY,
        width: '100%',
        height: maxY - minY,
        backgroundColor: T.chartBrushFill,
        borderTop: edge,
        borderBottom: edge,
        ...(overMap && { boxShadow: `0 1px 0 ${T.chartPlotBg}, 0 -1px 0 ${T.chartPlotBg}` }),
        pointerEvents: 'none',
        zIndex: 3,
      };
    }
  }

  return (
    <div
      ref={wrapperRef}
      style={{
        position: 'relative',
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        cursor: brush.active && brush.locked ? 'crosshair' : undefined,
      }}
      onPointerDownCapture={handlePointerDown}
    >
      {/* Marks still get native hover/mouseenter while a button is held down
          and moving — this blocks those events from reaching them during an
          active drag so tooltips don't pop up and compete with the brush/
          measurement visuals. Document-level drag tracking (handleMove/handleUp
          above) is unaffected since it doesn't depend on hit-testing this subtree. */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', pointerEvents: brush.active ? 'none' : undefined }}>
        {children}
      </div>
      {bandStyle && (
        <div style={bandStyle} data-testid="brush-band">
          {brush.shiftHeld && (
            <span style={onRectangleEnd ? rectangleGlobalLabelStyle : globalLabelStyle}>All sheets</span>
          )}
        </div>
      )}
    </div>
  );
};

export default React.memo(BrushOverlay);
