// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { RESIZE_HANDLE_WIDTH, RESIZE_HANDLE_COLOR, RESIZE_HANDLE_HOVER_COLOR } from '../../../config/chartLayoutConfig';
import { useTabletUi } from '../../../hooks/useTabletUi';
import { useFullscreenPortalTarget } from '../../../hooks/useFullscreenPortalTarget';

const TABLET_RESIZE_HIT_PX = 24;

/** A finger that moves less than this taps; it does not resize. */
const TOUCH_SLOP_PX = 8;

const HANDLE_ATTRIBUTE = 'data-grid-resize-handle';

/** Click what lies below the resize handles at this point. */
function clickBelowHandles(clientX: number, clientY: number): void {
  const below = document.elementsFromPoint(clientX, clientY).find((el) => !el.closest(`[${HANDLE_ATTRIBUTE}]`));
  below?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, detail: 1, clientX, clientY }));
}

/**
 * Carries the resize cursor and `user-select: none` for the length of a drag.
 * Both are inherited properties: set on <body> they restyle every node of a
 * large chart grid (~450 ms on press and again on release), whereas a fixed
 * layer over the viewport leaves the rest of the page untouched.
 */
const DragCursorLayer: React.FC<{ cursor: string }> = ({ cursor }) => {
  const portalTarget = useFullscreenPortalTarget();
  return createPortal(
    <div
      data-testid="grid-resize-cursor-layer"
      style={{ position: 'fixed', inset: 0, zIndex: 2147483647, cursor, userSelect: 'none' }}
    />,
    portalTarget,
  );
};

interface GridResizeHandleProps {
  orientation: 'horizontal' | 'vertical';
  position: number; // px offset from top (horizontal) or left (vertical)
  length: number; // px length of the handle
  crossAxisOffset?: number; // px offset on the orthogonal axis where the handle starts
  onResizeStart?: () => void;
  onResizeMove?: (delta: number) => void;
  /** Delta 0: the handle was not moved, or the gesture was cancelled. Keep automatic sizes then. */
  onResizeEnd?: (delta: number) => void;
  zIndex?: number;
  /** Overrides the pointer hit thickness (px) for handles that sit next to clickable labels. */
  hitThicknessPx?: number;
  // Which axis area this handle is in (for cursor change)
  isInAxisArea: boolean;
  testId?: string;
}

/**
 * GridResizeHandle - Visual handle for resizing grid cells
 * 
 * Positioned on gridlines in the axis areas. Shows hover state and
 * provides drag functionality for resizing.
 *
 * On tablets the hit areas are wide enough to cover most of an axis scale, so a
 * tap goes to what lies below: the scale's range popover, an axis label.
 */
const GridResizeHandle: React.FC<GridResizeHandleProps> = ({
  orientation,
  position,
  length,
  crossAxisOffset = 0,
  onResizeStart,
  onResizeMove,
  onResizeEnd,
  zIndex = 10,
  hitThicknessPx,
  isInAxisArea,
  testId,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const startPositionRef = useRef<number>(0);
  const currentDeltaRef = useRef<number>(0);
  // Where a finger or pen went down, as long as it stays in place. Never set for the mouse.
  const tapRef = useRef<{ x: number; y: number } | null>(null);
  const { isTablet } = useTabletUi();

  const isHorizontal = orientation === 'horizontal';
  // Tablet: wide invisible hit area around the thin visual line.
  const hitThickness = isTablet ? TABLET_RESIZE_HIT_PX : (hitThicknessPx ?? RESIZE_HANDLE_WIDTH);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    
    setIsDragging(true);
    startPositionRef.current = isHorizontal ? e.clientY : e.clientX;
    currentDeltaRef.current = 0;
    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
    tapRef.current = isTouch ? { x: e.clientX, y: e.clientY } : null;
    
    if (onResizeStart) {
      onResizeStart();
    }
  }, [isHorizontal, onResizeStart]);

  // Pointer move and up handlers attached to document for better drag experience.
  // Pointer events (not mouse) so finger and pen drags work too.
  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (e: PointerEvent) => {
      const currentPos = isHorizontal ? e.clientY : e.clientX;
      const delta = currentPos - startPositionRef.current;
      if (tapRef.current && Math.abs(delta) < TOUCH_SLOP_PX) return;
      tapRef.current = null;
      currentDeltaRef.current = delta;
      
      if (onResizeMove) {
        onResizeMove(delta);
      }
    };

    const finish = (delta: number) => {
      setIsDragging(false);
      
      if (onResizeEnd) {
        onResizeEnd(delta);
      }
    };

    const handlePointerUp = () => finish(currentDeltaRef.current);
    // A cancelled gesture abandons the resize.
    const handlePointerCancel = () => {
      tapRef.current = null;
      finish(0);
    };

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
    document.addEventListener('pointercancel', handlePointerCancel);

    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [isDragging, isHorizontal, onResizeMove, onResizeEnd]);

  // On the click, not on pointerup: a popover opened earlier would receive the click and close.
  const handleClick = (e: React.MouseEvent) => {
    const tap = tapRef.current;
    if (!tap) return;
    tapRef.current = null;
    e.stopPropagation();
    clickBelowHandles(tap.x, tap.y);
  };

  // Only show visual handle in axis areas when hovered or dragging.
  // Tablet has no hover, so the line rests faintly visible instead.
  const showVisual = (isHovered || isDragging) && isInAxisArea;
  const showResting = isTablet && isInAxisArea && !showVisual;

  return (
    <div
      data-testid={testId}
      {...{ [HANDLE_ATTRIBUTE]: '' }}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        position: 'absolute',
        ...(isHorizontal
          ? {
              top: `${position}px`,
              left: `${crossAxisOffset}px`,
              width: `${length}px`,
              height: `${hitThickness}px`,
              transform: 'translateY(-50%)', // Center on gridline
              cursor: isInAxisArea ? 'row-resize' : 'default',
            }
          : {
              left: `${position}px`,
              top: `${crossAxisOffset}px`,
              height: `${length}px`,
              width: `${hitThickness}px`,
              transform: 'translateX(-50%)', // Center on gridline
              cursor: isInAxisArea ? 'col-resize' : 'default',
            }),
        zIndex,
        pointerEvents: isInAxisArea ? 'auto' : 'none', // Only interactive in axis area
        // The handles sit over scrolling axis strips; keep the browser from
        // claiming a finger drag as a scroll.
        touchAction: 'none',
      }}
    >
      {isDragging && <DragCursorLayer cursor={isHorizontal ? 'row-resize' : 'col-resize'} />}
      {/* Visual indicator (only shown on hover/drag in axis areas) */}
      <div
        style={{
          position: 'absolute',
          ...(isHorizontal
            ? { left: 0, right: 0, top: '50%', height: `${RESIZE_HANDLE_WIDTH}px`, transform: 'translateY(-50%)' }
            : { top: 0, bottom: 0, left: '50%', width: `${RESIZE_HANDLE_WIDTH}px`, transform: 'translateX(-50%)' }),
          pointerEvents: 'none',
          backgroundColor: showVisual
            ? isDragging
              ? RESIZE_HANDLE_HOVER_COLOR
              : RESIZE_HANDLE_COLOR
            : showResting
              ? RESIZE_HANDLE_COLOR
              : 'transparent',
          opacity: showResting ? 0.5 : 1,
          transition: isDragging ? 'none' : 'background-color 0.15s ease',
        }}
      />
    </div>
  );
};

export default GridResizeHandle;

