// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import GridResizeHandle from './GridResizeHandle';

const renderHandle = (props: Partial<React.ComponentProps<typeof GridResizeHandle>> = {}) =>
  render(
    <GridResizeHandle
      orientation="vertical"
      position={100}
      length={200}
      isInAxisArea
      testId="handle"
      {...props}
    />,
  );

describe('GridResizeHandle drag cursor', () => {
  it('shows the resize cursor on a layer, not on <body>, for the length of the drag', () => {
    const onResizeEnd = jest.fn();
    renderHandle({ onResizeEnd });

    fireEvent.pointerDown(screen.getByTestId('handle'), { button: 0, clientX: 10 });
    expect(screen.getByTestId('grid-resize-cursor-layer')).toHaveStyle({ cursor: 'col-resize', userSelect: 'none' });
    expect(document.body.style.cursor).toBe('');
    expect(document.body.style.userSelect).toBe('');

    fireEvent.pointerMove(document, { clientX: 30 });
    fireEvent.pointerUp(document);
    expect(onResizeEnd).toHaveBeenCalledWith(20);
    expect(screen.queryByTestId('grid-resize-cursor-layer')).toBeNull();
  });

  it('uses the row cursor for a horizontal handle', () => {
    renderHandle({ orientation: 'horizontal' });
    fireEvent.pointerDown(screen.getByTestId('handle'), { button: 0, clientY: 10 });
    expect(screen.getByTestId('grid-resize-cursor-layer')).toHaveStyle({ cursor: 'row-resize' });
  });
});
