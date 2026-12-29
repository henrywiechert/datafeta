// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect, useRef } from 'react';
import { render, fireEvent } from '@testing-library/react';
import BrushOverlay, { rectangleDragSelection } from './BrushOverlay';

/**
 * Stands in for an Observable Plot SVG with a pointer interaction (crosshair):
 * Plot's pointerdown handler calls stopImmediatePropagation whenever it is
 * pointing at a point, which kept the event from ever bubbling to the brush.
 */
const PlotLikeChild: React.FC<{ onPlotPointerDown: () => void }> = ({ onPlotPointerDown }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const handler = (e: Event) => { onPlotPointerDown(); e.stopImmediatePropagation(); };
    el.addEventListener('pointerdown', handler);
    return () => el.removeEventListener('pointerdown', handler);
  }, [onPlotPointerDown]);
  return <div ref={ref} data-testid="plot" style={{ width: 400, height: 200 }} />;
};

function setup(options?: { measureEnabled?: boolean; measureAxis?: 'x' | 'y'; onDragStart?: () => void }) {
  const onBrushEnd = jest.fn();
  const onPlotPointerDown = jest.fn();
  const utils = render(
    <BrushOverlay
      onBrushEnd={onBrushEnd}
      measureEnabled={options?.measureEnabled}
      measureAxis={options?.measureAxis}
      onDragStart={options?.onDragStart}
    >
      <PlotLikeChild onPlotPointerDown={onPlotPointerDown} />
    </BrushOverlay>,
  );
  return { ...utils, onBrushEnd, onPlotPointerDown, plot: utils.getByTestId('plot') };
}

function drag(plot: HTMLElement, from: number, to: number, modifiers: { ctrlKey?: boolean; altKey?: boolean }) {
  fireEvent.pointerDown(plot, { button: 0, clientX: from, clientY: 50, ...modifiers });
  fireEvent.pointerMove(document, { clientX: to, clientY: 52 });
  fireEvent.pointerUp(document, { clientX: to, clientY: 52 });
}

describe('BrushOverlay', () => {
  beforeAll(() => {
    // Ctrl is the brush modifier off macOS.
    Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64', configurable: true });
  });

  test('brushes even when the chart swallows pointerdown (crosshair enabled)', () => {
    const { plot, onBrushEnd, onPlotPointerDown } = setup();

    drag(plot, 100, 200, { ctrlKey: true });

    expect(onBrushEnd).toHaveBeenCalledWith({
      axis: 'x', startPx: 100, endPx: 200, gesture: 'zoom',
      originAxisPx: 100, currentAxisPx: 200, originCrossAxisPx: 50, currentCrossAxisPx: 52,
      global: false,
    });
    // The brush claims the gesture, so the crosshair does not toggle sticky.
    expect(onPlotPointerDown).not.toHaveBeenCalled();
  });

  test('Alt/Option+drag reports a measure gesture when measureEnabled', () => {
    const { plot, onBrushEnd, onPlotPointerDown } = setup({ measureEnabled: true });

    drag(plot, 100, 200, { altKey: true });

    expect(onBrushEnd).toHaveBeenCalledWith({
      axis: 'x', startPx: 100, endPx: 200, gesture: 'measure',
      originAxisPx: 100, currentAxisPx: 200, originCrossAxisPx: 50, currentCrossAxisPx: 52,
    });
    expect(onPlotPointerDown).not.toHaveBeenCalled();
  });

  test('Alt/Option+drag is ignored when measureEnabled is not set (default)', () => {
    const { plot, onBrushEnd, onPlotPointerDown } = setup();

    drag(plot, 100, 200, { altKey: true });

    expect(onBrushEnd).not.toHaveBeenCalled();
    expect(onPlotPointerDown).toHaveBeenCalledTimes(1);
  });

  test('onDragStart fires when a new drag begins, for either gesture', () => {
    const onDragStart = jest.fn();
    const { plot } = setup({ measureEnabled: true, onDragStart });

    drag(plot, 100, 200, { ctrlKey: true });
    expect(onDragStart).toHaveBeenCalledTimes(1);

    drag(plot, 100, 200, { altKey: true });
    expect(onDragStart).toHaveBeenCalledTimes(2);
  });

  test('leaves plain clicks and drags to the chart', () => {
    const { plot, onBrushEnd, onPlotPointerDown } = setup();

    drag(plot, 100, 200, {});

    expect(onBrushEnd).not.toHaveBeenCalled();
    expect(onPlotPointerDown).toHaveBeenCalledTimes(1);
  });

  test('a measure drag locks to measureAxis whatever direction it starts in', () => {
    const { plot, onBrushEnd } = setup({ measureEnabled: true, measureAxis: 'x' });

    // Mostly vertical drag: would lock to 'y' without measureAxis.
    fireEvent.pointerDown(plot, { button: 0, clientX: 100, clientY: 50, altKey: true });
    fireEvent.pointerMove(document, { clientX: 110, clientY: 150 });
    fireEvent.pointerUp(document, { clientX: 110, clientY: 150 });

    expect(onBrushEnd).toHaveBeenCalledWith(expect.objectContaining({ axis: 'x', gesture: 'measure', startPx: 100, endPx: 110 }));
  });

  test('measureAxis does not constrain the zoom brush', () => {
    const { plot, onBrushEnd } = setup({ measureEnabled: true, measureAxis: 'x' });
    fireEvent.pointerDown(plot, { button: 0, clientX: 100, clientY: 50, ctrlKey: true });
    fireEvent.pointerMove(document, { clientX: 110, clientY: 150 });
    fireEvent.pointerUp(document, { clientX: 110, clientY: 150 });
    expect(onBrushEnd).toHaveBeenCalledWith(expect.objectContaining({ axis: 'y', gesture: 'zoom' }));
  });

  test('Ctrl+Shift+drag reports a global zoom', () => {
    const { plot, onBrushEnd } = setup();
    fireEvent.pointerDown(plot, { button: 0, clientX: 100, clientY: 50, ctrlKey: true, shiftKey: true });
    fireEvent.pointerMove(document, { clientX: 200, clientY: 52, ctrlKey: true, shiftKey: true });
    fireEvent.pointerUp(document, { clientX: 200, clientY: 52, ctrlKey: true, shiftKey: true });
    expect(onBrushEnd).toHaveBeenCalledWith(expect.objectContaining({ gesture: 'zoom', global: true }));
  });

  test('Shift is read at release, so it can be pressed or let go mid-drag', () => {
    const { plot, onBrushEnd } = setup();

    fireEvent.pointerDown(plot, { button: 0, clientX: 100, clientY: 50, ctrlKey: true });
    fireEvent.pointerMove(document, { clientX: 200, clientY: 52 });
    fireEvent.pointerUp(document, { clientX: 200, clientY: 52, shiftKey: true });
    expect(onBrushEnd).toHaveBeenLastCalledWith(expect.objectContaining({ global: true }));

    fireEvent.pointerDown(plot, { button: 0, clientX: 100, clientY: 50, ctrlKey: true, shiftKey: true });
    fireEvent.pointerMove(document, { clientX: 200, clientY: 52, shiftKey: true });
    fireEvent.pointerUp(document, { clientX: 200, clientY: 52 });
    expect(onBrushEnd).toHaveBeenLastCalledWith(expect.objectContaining({ global: false }));
  });

  test('the zoom band is labelled "All sheets" while Shift is held', () => {
    const { plot, getByTestId, getByText, queryByText } = setup();
    fireEvent.pointerDown(plot, { button: 0, clientX: 100, clientY: 50, ctrlKey: true });
    fireEvent.pointerMove(document, { clientX: 200, clientY: 52 });
    expect(getByTestId('brush-band')).toBeInTheDocument();
    expect(queryByText('All sheets')).toBeNull();

    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(getByText('All sheets')).toBeInTheDocument();

    fireEvent.keyUp(window, { key: 'Shift', shiftKey: false });
    expect(queryByText('All sheets')).toBeNull();
    fireEvent.pointerUp(document, { clientX: 200, clientY: 52 });
  });

  test('a measure drag reports no global flag', () => {
    const { plot, onBrushEnd } = setup({ measureEnabled: true });
    fireEvent.pointerDown(plot, { button: 0, clientX: 100, clientY: 50, altKey: true, shiftKey: true });
    fireEvent.pointerMove(document, { clientX: 200, clientY: 52, shiftKey: true });
    fireEvent.pointerUp(document, { clientX: 200, clientY: 52, shiftKey: true });
    expect(onBrushEnd.mock.calls[0][0]).not.toHaveProperty('global');
  });

  test('Escape cancels a zoom brush without reaching other Escape handlers', () => {
    const { plot, onBrushEnd, getByTestId, queryByTestId } = setup();
    const otherEscapeHandler = jest.fn();
    document.addEventListener('keydown', otherEscapeHandler);

    fireEvent.pointerDown(plot, { button: 0, clientX: 100, clientY: 50, ctrlKey: true });
    fireEvent.pointerMove(document, { clientX: 150, clientY: 52 });
    expect(getByTestId('brush-band')).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(queryByTestId('brush-band')).toBeNull();

    // The rest of the drag is ignored.
    fireEvent.pointerMove(document, { clientX: 200, clientY: 52 });
    expect(queryByTestId('brush-band')).toBeNull();
    fireEvent.pointerUp(document, { clientX: 200, clientY: 52 });

    expect(onBrushEnd).not.toHaveBeenCalled();
    expect(otherEscapeHandler).not.toHaveBeenCalled();
    document.removeEventListener('keydown', otherEscapeHandler);

    // The next brush works normally.
    drag(plot, 100, 200, { ctrlKey: true });
    expect(onBrushEnd).toHaveBeenCalledTimes(1);
  });

  test('Escape cancels a measure drag and lets the measurement clear its preview', () => {
    const onBrushMove = jest.fn();
    const onBrushEnd = jest.fn();
    const { getByTestId } = render(
      <BrushOverlay onBrushEnd={onBrushEnd} onBrushMove={onBrushMove} measureEnabled>
        <div data-testid="plot" />
      </BrushOverlay>,
    );
    const measurementEscapeHandler = jest.fn();
    document.addEventListener('keydown', measurementEscapeHandler);
    const measuring = () => document.documentElement.hasAttribute('data-chart-measuring');

    fireEvent.pointerDown(getByTestId('plot'), { button: 0, clientX: 100, clientY: 50, altKey: true });
    fireEvent.pointerMove(document, { clientX: 150, clientY: 52 });
    expect(onBrushMove).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(measuring()).toBe(false);
    expect(measurementEscapeHandler).toHaveBeenCalledTimes(1);

    fireEvent.pointerMove(document, { clientX: 200, clientY: 52 });
    fireEvent.pointerUp(document, { clientX: 200, clientY: 52 });
    expect(onBrushMove).toHaveBeenCalledTimes(1);
    expect(onBrushEnd).not.toHaveBeenCalled();
    document.removeEventListener('keydown', measurementEscapeHandler);
  });

  test('Escape outside a drag is left to other handlers', () => {
    setup();
    const otherEscapeHandler = jest.fn();
    document.addEventListener('keydown', otherEscapeHandler);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(otherEscapeHandler).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', otherEscapeHandler);
  });

  test('suppresses chart hover page-wide only while a measure drag is active', () => {
    const { plot } = setup({ measureEnabled: true, measureAxis: 'x' });
    const flag = () => document.documentElement.hasAttribute('data-chart-measuring');

    fireEvent.pointerDown(plot, { button: 0, clientX: 100, clientY: 50, altKey: true });
    expect(flag()).toBe(true);
    fireEvent.pointerMove(document, { clientX: 200, clientY: 52 });
    fireEvent.pointerUp(document, { clientX: 200, clientY: 52 });
    expect(flag()).toBe(false);

    fireEvent.pointerDown(plot, { button: 0, clientX: 100, clientY: 50, ctrlKey: true });
    expect(flag()).toBe(false);
    fireEvent.pointerUp(document, { clientX: 100, clientY: 50 });
  });
});

describe('BrushOverlay rectangle', () => {
  function setupRectangle() {
    const onBrushEnd = jest.fn();
    const onRectangleEnd = jest.fn();
    const utils = render(
      <BrushOverlay onBrushEnd={onBrushEnd} onRectangleEnd={onRectangleEnd}><div data-testid="plot" /></BrushOverlay>,
    );
    const plot = utils.getByTestId('plot');
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 10, top: 20, right: 410, bottom: 220, width: 400, height: 200, x: 10, y: 20, toJSON: () => ({}),
    });
    const dragTo = (x: number, y: number, release = true, from: [number, number] = [110, 120]) => {
      fireEvent.pointerDown(plot, { button: 0, clientX: from[0], clientY: from[1], ctrlKey: true });
      fireEvent.pointerMove(document, { clientX: x, clientY: y });
      if (release) fireEvent.pointerUp(document, { clientX: x, clientY: y });
    };
    return { ...utils, onBrushEnd, onRectangleEnd, dragTo };
  }

  beforeAll(() => {
    Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64', configurable: true });
  });
  afterEach(() => jest.restoreAllMocks());

  test('reports both axes, whatever direction it is dragged in', () => {
    const { onBrushEnd, onRectangleEnd, dragTo } = setupRectangle();
    dragTo(60, 180);
    expect(onRectangleEnd).toHaveBeenCalledWith({ clientX: [60, 110], clientY: [120, 180], global: false });
    expect(onBrushEnd).not.toHaveBeenCalled();
  });

  test('ends at the edge of the cell', () => {
    const { onRectangleEnd, dragTo } = setupRectangle();
    dragTo(900, -50);
    expect(onRectangleEnd).toHaveBeenCalledWith({ clientX: [110, 410], clientY: [20, 120], global: false });
  });

  test('Shift at release applies the rectangle to all sheets, and the preview says so', () => {
    const { onRectangleEnd, dragTo, getByText, queryByText } = setupRectangle();
    dragTo(160, 150, false);
    expect(queryByText('All sheets')).toBeNull();

    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(getByText('All sheets')).toBeInTheDocument();

    fireEvent.pointerUp(document, { clientX: 160, clientY: 150, shiftKey: true });
    expect(onRectangleEnd).toHaveBeenCalledWith({ clientX: [110, 160], clientY: [120, 150], global: true });
  });

  test('shows the rectangle while dragging', () => {
    const { getByTestId, dragTo } = setupRectangle();
    dragTo(160, 150, false);
    expect(getByTestId('brush-band')).toHaveStyle({ left: '100px', top: '100px', width: '50px', height: '30px' });
  });

  test('ignores a drag cancelled with Escape', () => {
    const { onBrushEnd, onRectangleEnd, dragTo } = setupRectangle();
    dragTo(200, 180, false);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(document, { clientX: 200, clientY: 180 });
    expect(onRectangleEnd).not.toHaveBeenCalled();
    expect(onBrushEnd).not.toHaveBeenCalled();
  });

  test('a drag along the bottom border selects a range of x over the whole height', () => {
    const { onBrushEnd, onRectangleEnd, dragTo, getByTestId } = setupRectangle();
    // The cell is 200 px high: its bottom strip starts 24 px above the border, at client y 196.
    dragTo(260, 200, false, [110, 210]);
    expect(getByTestId('brush-band')).toHaveStyle({ left: '100px', top: '0px', width: '150px', height: '100%' });

    fireEvent.pointerUp(document, { clientX: 260, clientY: 200, shiftKey: true });
    expect(onBrushEnd).toHaveBeenCalledWith(expect.objectContaining({ axis: 'x', startPx: 100, endPx: 250, gesture: 'zoom', global: true }));
    expect(onRectangleEnd).not.toHaveBeenCalled();
  });

  test('a drag along the left border selects a range of y', () => {
    const { onBrushEnd, onRectangleEnd, dragTo } = setupRectangle();
    dragTo(25, 180, true, [20, 80]);
    expect(onBrushEnd).toHaveBeenCalledWith(expect.objectContaining({ axis: 'y', startPx: 60, endPx: 160 }));
    expect(onRectangleEnd).not.toHaveBeenCalled();
  });

  test('leaving the strip along the border turns the band into a rectangle, coming back makes it a band again', () => {
    const { onBrushEnd, onRectangleEnd, getByTestId, dragTo } = setupRectangle();
    dragTo(260, 200, false, [110, 210]);
    fireEvent.pointerMove(document, { clientX: 260, clientY: 150 });
    expect(getByTestId('brush-band')).toHaveStyle({ left: '100px', top: '130px', width: '150px', height: '60px' });
    fireEvent.pointerMove(document, { clientX: 260, clientY: 205 });
    expect(getByTestId('brush-band')).toHaveStyle({ top: '0px', height: '100%' });

    fireEvent.pointerMove(document, { clientX: 260, clientY: 150 });
    fireEvent.pointerUp(document, { clientX: 260, clientY: 150 });
    expect(onRectangleEnd).toHaveBeenCalledWith({ clientX: [110, 260], clientY: [150, 210], global: false });
    expect(onBrushEnd).not.toHaveBeenCalled();
  });

  test('a drag without height selects a range of x, as its rectangle would be empty', () => {
    const { onBrushEnd, onRectangleEnd, dragTo } = setupRectangle();
    dragTo(200, 122);
    expect(onBrushEnd).toHaveBeenCalledWith(expect.objectContaining({ axis: 'x', startPx: 100, endPx: 190 }));
    expect(onRectangleEnd).not.toHaveBeenCalled();
  });

  test('a band ends at the edge of the cell, too', () => {
    const { onBrushEnd, dragTo } = setupRectangle();
    dragTo(900, 215, true, [110, 210]);
    expect(onBrushEnd).toHaveBeenCalledWith(expect.objectContaining({ axis: 'x', startPx: 100, endPx: 400 }));
  });
});

describe('rectangleDragSelection', () => {
  const cell = { width: 400, height: 200 };

  test('is undecided until the drag is long enough', () => {
    expect(rectangleDragSelection({ x: 100, y: 100 }, { x: 103, y: 104 }, cell)).toBeNull();
  });

  test('in a corner the direction of the drag decides, until it leaves one of the two strips', () => {
    expect(rectangleDragSelection({ x: 5, y: 195 }, { x: 20, y: 188 }, cell)).toBe('x');
    expect(rectangleDragSelection({ x: 5, y: 195 }, { x: 12, y: 180 }, cell)).toBe('y');
    expect(rectangleDragSelection({ x: 5, y: 195 }, { x: 200, y: 185 }, cell)).toBe('x');
    expect(rectangleDragSelection({ x: 5, y: 195 }, { x: 200, y: 100 }, cell)).toBe('rectangle');
  });

  test('a drag from one border strip to the opposite one is a rectangle', () => {
    expect(rectangleDragSelection({ x: 100, y: 5 }, { x: 300, y: 195 }, cell)).toBe('rectangle');
  });

  test('the strips are narrower in a small cell', () => {
    // 15% of 80 px: 12 px.
    const small = { width: 300, height: 80 };
    expect(rectangleDragSelection({ x: 100, y: 70 }, { x: 200, y: 76 }, small)).toBe('x');
    expect(rectangleDragSelection({ x: 100, y: 62 }, { x: 200, y: 68 }, small)).toBe('rectangle');
  });
});
