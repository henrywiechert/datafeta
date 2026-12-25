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

describe('GridResizeHandle on touch', () => {
  const onClickBelow = jest.fn();
  const onResizeEnd = jest.fn();
  const onResizeMove = jest.fn();
  const original = document.elementsFromPoint;

  beforeEach(() => {
    jest.clearAllMocks();
    // jsdom has no layout: the handles of a crossing lie on top of the button.
    document.elementsFromPoint = () => ['handle', 'crossing', 'below'].map((id) => screen.getByTestId(id));
  });
  afterEach(() => {
    document.elementsFromPoint = original;
  });

  const renderCrossing = () => {
    render(
      <>
        <button data-testid="below" onClick={(e) => onClickBelow(e.clientX, e.clientY, e.detail)} />
        <GridResizeHandle orientation="horizontal" position={0} length={9} isInAxisArea testId="crossing" />
        <GridResizeHandle
          orientation="vertical"
          position={100}
          length={200}
          isInAxisArea
          testId="handle"
          onResizeMove={onResizeMove}
          onResizeEnd={onResizeEnd}
        />
      </>,
    );
  };

  /** jsdom has no PointerEvent, so the pointer's type is set on a plain event. */
  const press = (pointerType: string) => {
    const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: 50 });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    fireEvent(screen.getByTestId('handle'), event);
  };
  const release = (clientX: number) => {
    fireEvent.pointerUp(document);
    fireEvent.click(screen.getByTestId('handle'), { clientX, clientY: 50 });
  };

  it.each(['touch', 'pen'])('passes a tap on to what lies below all handles: %s', (pointerType) => {
    renderCrossing();
    press(pointerType);
    fireEvent.pointerMove(document, { clientX: 15 });
    fireEvent.pointerUp(document);
    expect(onClickBelow).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('handle'), { clientX: 15, clientY: 50 });
    // Where the finger went down, not where it was lifted.
    expect(onClickBelow.mock.calls).toEqual([[10, 50, 1]]);
    expect(onResizeMove).not.toHaveBeenCalled();
    expect(onResizeEnd.mock.calls).toEqual([[0]]);
  });

  it('resizes once the finger has moved, also when it comes back', () => {
    renderCrossing();
    press('touch');
    fireEvent.pointerMove(document, { clientX: 40 });
    fireEvent.pointerMove(document, { clientX: 13 });
    release(13);
    expect(onResizeMove.mock.calls).toEqual([[30], [3]]);
    expect(onResizeEnd.mock.calls).toEqual([[3]]);
    expect(onClickBelow).not.toHaveBeenCalled();
  });

  it('does not pass on a cancelled touch or a mouse click', () => {
    renderCrossing();
    press('touch');
    fireEvent.pointerCancel(document);
    fireEvent.click(screen.getByTestId('handle'));
    press('mouse');
    release(10);
    expect(onClickBelow).not.toHaveBeenCalled();
  });

  it('resizes with the mouse from the first pixel on', () => {
    renderCrossing();
    press('mouse');
    fireEvent.pointerMove(document, { clientX: 12 });
    release(12);
    expect(onResizeEnd.mock.calls).toEqual([[2]]);
  });
});
