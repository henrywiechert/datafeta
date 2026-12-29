// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CategoryAxisControl from './CategoryAxisControl';
import type { CategoryAxisActions } from '../../../utils/categoryAxisActions';
import { CategorySelectionProvider } from './categorySelection';
import { declareCategoryAxis } from '../../../observable-plot-generator/domains/categoryAxis';
import type { Field } from '../../../types';

const mockTablet = { isTablet: false };
jest.mock('../../../hooks/useTabletUi', () => ({ useTabletUi: () => mockTablet }));

const country: Field = { id: 'c', columnName: 'country', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const VALUES = ['DE', 'FR', 'IT', null];

function optionsOf(values: any[] = VALUES, axis: 'x' | 'y' = 'x', field: Field = country): any {
  const options = { [axis]: { type: 'band', domain: values } };
  declareCategoryAxis(options, axis, field, values);
  return options;
}

const makeActions = (canExclude = true, order: Partial<Pick<CategoryAxisActions, 'sortOptions' | 'canMove'>> = {}) => ({
  onFilter: jest.fn(),
  canExclude: jest.fn(() => canExclude),
  sortOptions: jest.fn(() => ({ current: 'asc', available: ['asc', 'desc'] })) as CategoryAxisActions['sortOptions'],
  onSort: jest.fn(),
  canMove: jest.fn(() => true) as CategoryAxisActions['canMove'],
  onMove: jest.fn(),
  ...order,
});

function renderAxis({
  options = optionsOf(),
  actions = makeActions() as CategoryAxisActions | undefined,
  scales = 1,
  onEditLabels = undefined as jest.Mock | undefined,
} = {}) {
  const tree = (chartKey: number) => (
    <CategorySelectionProvider chart={chartKey}>
      {Array.from({ length: scales }, (_, index) => (
        <div key={index}><CategoryAxisControl options={options} axis="x" actions={actions} onEditLabels={onEditLabels} /></div>
      ))}
      <button>elsewhere</button>
    </CategorySelectionProvider>
  );
  const view = render(tree(1));
  for (const layer of layers()) {
    layer.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 30 }) as DOMRect;
  }
  return { ...view, showChart: (next: number) => view.rerender(tree(next)) };
}

const layers = () => screen.queryAllByRole('listbox');
const clickOn = (index: number, init: object = {}) => fireEvent.click(layers()[0], { clientX: index * 100 + 50, ...init });
const rightClickOn = (index: number) => fireEvent.contextMenu(layers()[0], { clientX: index * 100 + 50, clientY: 10 });
const tints = () => screen.queryAllByTestId('category-selection').map(({ style }) => [style.left, style.width]);
const item = (name: string) => screen.getByRole('menuitem', { name });

beforeEach(() => { mockTablet.isTablet = false; });

describe('CategoryAxisControl', () => {
  it('leaves out other axes, Measure Names, and charts that cannot be edited', () => {
    const names: Field = { ...country, columnName: 'MeasureNames', syntheticType: 'MeasureNames' };
    for (const options of [{ x: { type: 'band', domain: ['a'] } }, optionsOf(['a'], 'x', names), optionsOf(['a'], 'y'), optionsOf([])]) {
      const { unmount } = renderAxis({ options });
      expect(layers()).toHaveLength(0);
      unmount();
    }
    renderAxis({ actions: undefined });
    expect(layers()).toHaveLength(1);
  });

  it('shows the selection on every scale of the field', () => {
    renderAxis({ scales: 2 });
    clickOn(0);
    clickOn(1, { metaKey: true });
    clickOn(3, { ctrlKey: true });
    expect(tints()).toEqual([['0%', '50%'], ['75%', '25%'], ['0%', '50%'], ['75%', '25%']]);
    clickOn(2, { shiftKey: true });
    expect(tints()).toEqual([['50%', '50%'], ['50%', '50%']]);
  });

  it('filters by the selection from the menu, and clears it', () => {
    const actions = makeActions();
    renderAxis({ actions });
    clickOn(0);
    clickOn(3, { metaKey: true });
    rightClickOn(3);
    fireEvent.click(item('Exclude'));
    expect(actions.onFilter.mock.calls).toEqual([['exclude', country, ['DE', null]]]);
    expect(tints()).toEqual([]);
  });

  it('selects the category of a right-click outside the selection', () => {
    const actions = makeActions();
    renderAxis({ actions });
    clickOn(0);
    rightClickOn(2);
    fireEvent.click(item('Keep only'));
    expect(actions.onFilter.mock.calls).toEqual([['keep', country, ['IT']]]);
  });

  it('does not offer Exclude if the filter would lose its last value', () => {
    const actions = makeActions(false);
    renderAxis({ actions });
    rightClickOn(0);
    expect(item('Exclude')).toHaveAttribute('aria-disabled', 'true');
    expect(actions.canExclude).toHaveBeenCalledWith(country, ['DE']);
  });

  it('sorts from the menu and marks the current order', () => {
    const actions = makeActions(true, {
      sortOptions: () => ({ current: 'manual', available: ['asc', 'desc', 'value-asc', 'value-desc', 'manual'] }),
    });
    renderAxis({ actions });
    rightClickOn(0);
    const sorts = screen.getAllByRole('menuitemradio');
    expect(sorts.map((entry) => entry.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false', 'false', 'true']);
    fireEvent.click(sorts[4]);
    expect(actions.onSort).not.toHaveBeenCalled();
    rightClickOn(0);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Sort by value ↓' }));
    expect(actions.onSort).toHaveBeenCalledWith(expect.objectContaining({ field: country }), 'value-desc');
  });

  it('keeps the selection for the sorted chart only', () => {
    const { showChart } = renderAxis();
    rightClickOn(1);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Sort descending' }));
    showChart(2);
    expect(tints()).toHaveLength(1);
    showChart(3);
    expect(tints()).toEqual([]);
  });

  describe('dragging', () => {
    /** jsdom has no PointerEvent, so the pointer's type is set on a plain event. */
    const pressOn = (index: number, { pointerType = 'mouse', ...init }: any = {}) => {
      const event = new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: index * 100 + 50, ...init });
      Object.defineProperty(event, 'pointerType', { value: pointerType });
      fireEvent(layers()[0], event);
    };
    const moveTo = (clientX: number) => fireEvent.pointerMove(document, { clientX, clientY: 10 });
    /** What the browser sends for a release. */
    const release = () => {
      fireEvent.pointerUp(document);
      fireEvent.click(document.body);
    };
    const dropLine = () => screen.queryByTestId('category-drop-line');
    const cursorLayer = () => screen.queryByTestId('grid-resize-cursor-layer');

    it('moves a category to the gap where it is dropped, and selects it', () => {
      const actions = makeActions();
      renderAxis({ actions });
      clickOn(3);
      pressOn(0);
      moveTo(290);
      expect(dropLine()!.style.left).toBe('75%');
      expect(cursorLayer()).toHaveTextContent('DE');
      release();
      expect(actions.onMove.mock.calls).toEqual([[expect.objectContaining({ values: VALUES }), ['DE'], 3]]);
      expect([dropLine(), cursorLayer()]).toEqual([null, null]);
      expect(tints()).toEqual([['0%', '25%']]);
    });

    it('moves the whole selection if the category is part of it', () => {
      const actions = makeActions();
      renderAxis({ actions });
      clickOn(1);
      clickOn(3, { metaKey: true });
      pressOn(1);
      moveTo(10);
      expect(cursorLayer()).toHaveTextContent('2 categories');
      release();
      expect(actions.onMove.mock.calls).toEqual([[expect.anything(), ['FR', null], 0]]);
    });

    it('goes on when a new chart arrives meanwhile, and selects the categories again', () => {
      const actions = makeActions();
      const { showChart } = renderAxis({ actions });
      pressOn(0);
      moveTo(290);
      showChart(2);
      expect(cursorLayer()).toHaveTextContent('DE');
      expect(dropLine()!.style.left).toBe('75%');
      release();
      expect(actions.onMove.mock.calls).toEqual([[expect.anything(), ['DE'], 3]]);
      showChart(3);
      expect(tints()).toEqual([['0%', '25%']]);
    });

    it('stays a click if the mouse hardly moves', () => {
      const actions = makeActions();
      renderAxis({ actions });
      pressOn(1);
      moveTo(152);
      expect(cursorLayer()).toBeNull();
      fireEvent.pointerUp(document);
      clickOn(1);
      expect(tints()).toEqual([['25%', '25%']]);
      expect(actions.onMove).not.toHaveBeenCalled();
    });

    it('is cancelled with Escape, and keeps the selection when the button is released later', () => {
      jest.useFakeTimers();
      const actions = makeActions();
      renderAxis({ actions });
      pressOn(1);
      moveTo(390);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(cursorLayer()).toBeNull();
      jest.advanceTimersByTime(1000);
      release();
      expect(actions.onMove).not.toHaveBeenCalled();
      expect(tints()).toEqual([['25%', '25%']]);
      jest.advanceTimersByTime(1000);
      fireEvent.click(document.body);
      expect(tints()).toEqual([]);
      jest.useRealTimers();
    });

    it('shows no line and does nothing where the order would not change', () => {
      const actions = makeActions(true, { canMove: (_axis, _values, to) => to !== 1 && to !== 2 });
      renderAxis({ actions });
      pressOn(1);
      moveTo(190);
      expect(cursorLayer()).not.toBeNull();
      expect(dropLine()).toBeNull();
      release();
      expect(actions.onMove).not.toHaveBeenCalled();
    });

    it.each([
      ['a finger', { pointerType: 'touch' }, true],
      ['another button', { button: 2 }, true],
      ['a key that selects', { shiftKey: true }, true],
      ['categories without a manual order, as dates', {}, false],
    ])('does not start with %s', (_name, init, movable) => {
      renderAxis({ actions: makeActions(true, { canMove: () => movable }) });
      pressOn(1, init);
      moveTo(390);
      expect(cursorLayer()).toBeNull();
      fireEvent.pointerUp(document);
    });

    it('scrolls near the edge of the visible part, as far as the scale goes', () => {
      const frames: FrameRequestCallback[] = [];
      const request = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
      const actions = makeActions();
      const { container } = renderAxis({ actions });
      container.style.overflowX = 'auto';
      Object.defineProperties(container, { scrollWidth: { value: 400 }, clientWidth: { value: 200 } });
      layers()[0].getBoundingClientRect = () => ({ left: -container.scrollLeft, right: 400 - container.scrollLeft, top: 0, width: 400, height: 30 }) as DOMRect;
      pressOn(0);
      moveTo(190);
      for (let i = 1; i < 100; i += 1) act(() => frames.splice(0).forEach((frame) => frame(i * 25)));
      // 18 px in 25 ms, until the end at 200 is visible.
      expect(container.scrollLeft).toBe(216);
      release();
      expect(actions.onMove.mock.calls[0][2]).toBe(4);
      request.mockRestore();
    });
  });

  it('opens the label style where the menu was', () => {
    const onEditLabels = jest.fn();
    renderAxis({ onEditLabels });
    rightClickOn(2);
    fireEvent.click(item('Label style…'));
    const { x, y } = onEditLabels.mock.calls[0][0].getBoundingClientRect();
    expect([x, y]).toEqual([250, 10]);
  });

  it('clears the selection on Escape, on a click elsewhere, and with a new chart', () => {
    const { showChart } = renderAxis();
    for (const clear of [
      () => fireEvent.keyDown(document.body, { key: 'Escape' }),
      () => fireEvent.click(screen.getByText('elsewhere')),
      () => showChart(2),
    ]) {
      clickOn(1);
      expect(tints()).toHaveLength(1);
      clear();
      expect(tints()).toEqual([]);
    }
  });

  it('keeps the selection when its menu is closed', async () => {
    renderAxis();
    rightClickOn(1);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(tints()).toHaveLength(1);
  });

  it('can be used with the keyboard', () => {
    const actions = makeActions();
    renderAxis({ actions });
    const press = (key: string) => fireEvent.keyDown(layers()[0], { key });
    press('ArrowRight');
    expect(screen.getByRole('option', { name: 'DE' })).toHaveAttribute('aria-selected', 'false');
    press(' ');
    ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight'].forEach(press);
    expect(screen.getByRole('option', { name: 'NULL' })).toBeInTheDocument();
    press(' ');
    press('Enter');
    fireEvent.click(item('Keep only'));
    expect(actions.onFilter.mock.calls).toEqual([['keep', country, ['DE', null]]]);
  });

  it('names the category under the pointer in full', () => {
    const date = new Date(Date.UTC(2026, 2, 1));
    const options = optionsOf([date, null]);
    options.x.domain = ['2026-03-01', null];
    renderAxis({ options });
    fireEvent.mouseMove(layers()[0], { clientX: 100 });
    expect(layers()[0]).toHaveAttribute('title', '2026-03-01');
    fireEvent.mouseMove(layers()[0], { clientX: 300 });
    expect(layers()[0]).toHaveAttribute('title', 'NULL');
    fireEvent.mouseLeave(layers()[0]);
    expect(layers()[0]).not.toHaveAttribute('title');
  });

  it('names midnight with its time next to other times, as the scale does', () => {
    const options = optionsOf([new Date(Date.UTC(2026, 2, 1)), new Date(Date.UTC(2026, 2, 1, 0, 5))]);
    options.x.domain = ['2026-03-01', '2026-03-01 00:05:00'];
    renderAxis({ options });
    fireEvent.mouseMove(layers()[0], { clientX: 100 });
    expect(layers()[0]).toHaveAttribute('title', '2026-03-01 00:00:00');
  });

  it('adds and removes with every tap on a tablet, and shows the actions once', () => {
    mockTablet.isTablet = true;
    const actions = makeActions();
    renderAxis({ actions, scales: 2 });
    expect(screen.queryByRole('toolbar')).toBeNull();
    clickOn(0);
    clickOn(1);
    clickOn(2);
    clickOn(1);
    expect(screen.getAllByRole('toolbar')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'More…' }));
    expect(item('Keep only')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Exclude' }));
    expect(actions.onFilter.mock.calls).toEqual([['exclude', country, ['DE', 'IT']]]);
    expect(screen.queryByRole('toolbar')).toBeNull();
  });
});
