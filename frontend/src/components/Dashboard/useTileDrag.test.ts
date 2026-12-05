// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { Box, dropZoneAt, landingBox, useTileDrag } from './useTileDrag';

const box: Box = { left: 100, top: 0, width: 400, height: 200 };

describe('dropZoneAt', () => {
  it.each([
    [110, 100, 'left'],
    [490, 100, 'right'],
    [300, 10, 'top'],
    [300, 190, 'bottom'],
    [300, 100, 'center'],
    [215, 100, 'left'],
    [225, 100, 'center'],
  ] as const)('(%d, %d) is %s', (x, y, side) => {
    expect(dropZoneAt(box, x, y)).toBe(side);
  });
});

describe('landingBox', () => {
  it('is the half on the drop side, or the whole box for a swap', () => {
    expect(landingBox(box, 'left')).toEqual({ left: 100, top: 0, width: 200, height: 200 });
    expect(landingBox(box, 'right')).toEqual({ left: 300, top: 0, width: 200, height: 200 });
    expect(landingBox(box, 'bottom')).toEqual({ left: 100, top: 100, width: 400, height: 100 });
    expect(landingBox(box, 'center')).toBe(box);
  });
});

describe('useTileDrag', () => {
  // A 1000 x 500 layout: tile a on the left half, tile b on the right half.
  let layout: HTMLDivElement;
  let header: HTMLDivElement;
  let button: HTMLButtonElement;

  // Like a real DOMRect, the fields are getters on the prototype, so a spread copies none of them.
  class Rect {
    constructor(private readonly rect: Box) {}
    get left() { return this.rect.left; }
    get top() { return this.rect.top; }
    get width() { return this.rect.width; }
    get height() { return this.rect.height; }
  }
  const stubBox = (element: Element, rect: Box) => {
    element.getBoundingClientRect = () => new Rect(rect) as unknown as DOMRect;
  };

  beforeEach(() => {
    layout = document.createElement('div');
    stubBox(layout, { left: 0, top: 0, width: 1000, height: 500 });
    const a = document.createElement('div');
    a.dataset.tileId = 'a';
    stubBox(a, { left: 0, top: 0, width: 500, height: 500 });
    header = document.createElement('div');
    button = document.createElement('button');
    header.appendChild(button);
    a.appendChild(header);
    const b = document.createElement('div');
    b.dataset.tileId = 'b';
    stubBox(b, { left: 500, top: 0, width: 500, height: 500 });
    layout.append(a, b);
    document.body.appendChild(layout);
  });

  afterEach(() => layout.remove());

  const setup = () => {
    const onDrop = jest.fn();
    const ref = { current: layout };
    const hook = renderHook(() => useTileDrag(ref, onDrop));
    const press = (target: Element = header, x = 20, y = 10) => act(() => {
      hook.result.current.startDrag({
        button: 0, clientX: x, clientY: y, target, preventDefault: jest.fn(),
      } as unknown as React.PointerEvent, 'a');
    });
    const fire = (type: string, init: MouseEventInit = {}) => act(() => {
      window.dispatchEvent(new MouseEvent(type, init));
    });
    return { hook, onDrop, press, move: (x: number, y: number) => fire('pointermove', { clientX: x, clientY: y }), release: () => fire('pointerup') };
  };

  it('drops beside the tile under the pointer and shows where it lands', () => {
    const { hook, onDrop, press, move, release } = setup();
    press();
    move(600, 250);

    expect(hook.result.current.drag).toEqual({
      tileId: 'a',
      source: expect.objectContaining({ left: 0, width: 500 }),
      target: { targetId: 'b', side: 'left' },
      landing: expect.objectContaining({ left: 500, width: 250, height: 500 }),
    });

    release();
    expect(onDrop).toHaveBeenCalledWith('a', { targetId: 'b', side: 'left' });
    expect(hook.result.current.drag).toBeNull();
  });

  it('targets the whole dashboard in a band along its outer edge', () => {
    const { hook, onDrop, press, move, release } = setup();
    press();
    move(250, 492);

    expect(hook.result.current.drag?.target).toEqual({ targetId: null, side: 'bottom' });
    expect(hook.result.current.drag?.landing).toEqual(expect.objectContaining({ top: 250, height: 250, width: 1000 }));
    release();
    expect(onDrop).toHaveBeenCalledWith('a', { targetId: null, side: 'bottom' });
  });

  it('does not start before the pointer moves 5 px', () => {
    const { hook, onDrop, press, move, release } = setup();
    press();
    move(23, 12);
    expect(hook.result.current.drag).toBeNull();
    release();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('does not start from a button in the header', () => {
    const { hook, onDrop, press, move, release } = setup();
    press(button);
    move(600, 250);
    expect(hook.result.current.drag).toBeNull();
    release();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('drops nothing over the dragged tile itself', () => {
    const { hook, onDrop, press, move, release } = setup();
    press();
    move(250, 250);
    expect(hook.result.current.drag).toEqual(expect.objectContaining({ target: null, landing: null }));
    release();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('cancels on Escape', () => {
    const { hook, onDrop, press, move, release } = setup();
    press();
    move(750, 250);
    expect(hook.result.current.drag?.target).toEqual({ targetId: 'b', side: 'center' });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(hook.result.current.drag).toBeNull();
    release();
    expect(onDrop).not.toHaveBeenCalled();
  });
});
