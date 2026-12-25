// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { createPortal } from 'react-dom';
import { useFullscreenPortalTarget } from '../../../hooks/useFullscreenPortalTarget';

/**
 * Carries the resize cursor and `user-select: none` for the length of a drag.
 * Both are inherited properties: set on <body> they restyle every node of a
 * large chart grid (~450 ms on press and again on release), whereas a fixed
 * layer over the viewport leaves the rest of the page untouched.
 */
const DragCursorLayer: React.FC<{ cursor: string; children?: React.ReactNode }> = ({ cursor, children }) => {
  const portalTarget = useFullscreenPortalTarget();
  return createPortal(
    <div
      data-testid="grid-resize-cursor-layer"
      style={{ position: 'fixed', inset: 0, zIndex: 2147483647, cursor, userSelect: 'none' }}
    >
      {children}
    </div>,
    portalTarget,
  );
};

export default DragCursorLayer;
