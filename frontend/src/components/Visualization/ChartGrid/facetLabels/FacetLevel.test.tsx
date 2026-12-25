// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Field } from '../../../../types';
import { initialState } from '../../../../contexts/VisualizationContext/initialState';
import type { CategoryAxisActions } from '../../../../utils/categoryAxisActions';
import { CategorySelectionProvider } from '../categorySelection';
import { LeftFacetLabels, TopFacetLabels } from '../FacetLabels';

const mockTablet = { isTablet: false };
const mockState = initialState;
jest.mock('../../../../hooks/useTabletUi', () => ({ useTabletUi: () => mockTablet }));
jest.mock('../../../../contexts/VisualizationContext', () => ({
  useVisualizationContext: () => ({ state: mockState, dispatch: jest.fn() }),
}));

const dimension = (columnName: string, more: Partial<Field> = {}): Field =>
  ({ id: columnName, columnName, type: 'dimension', flavour: 'discrete', dataType: 'string', ...more });
const region = dimension('region');
const year = dimension('year', { dataType: 'integer' });

const makeActions = (canMove: CategoryAxisActions['canMove'] = () => true) => ({
  onFilter: jest.fn(),
  canExclude: jest.fn(() => true),
  sortOptions: jest.fn((): ReturnType<CategoryAxisActions['sortOptions']> => ({ current: 'asc', available: ['asc', 'desc'] })),
  onSort: jest.fn(),
  canMove: jest.fn(canMove),
  onMove: jest.fn(),
});

const TUPLES = [['East', 2025], ['East', 2026], ['East', 2027], [null, 2025], [null, 2027]];

/** Region above year, on one side of the grid. */
function renderHeaders(
  side: 'top' | 'left',
  { actions = makeActions() as CategoryAxisActions | null, outer = region, tuples = TUPLES } = {},
) {
  const tree = (chart: number, orderedValueTuples: any[][]) => {
    const headers = {
      baseSpan: 1,
      levels: [
        { fieldLabel: outer.columnName, field: outer, values: ['East', null] },
        { fieldLabel: 'year', field: year, values: [2025, 2026, 2027] },
      ],
      orderedValueTuples,
    };
    const grid: any = { cells: [], layout: { rows: 5, columns: 5 }, headers: side === 'top' ? { cols: headers } : { rows: headers } };
    return (
      <CategorySelectionProvider chart={chart}>
        {side === 'top'
          ? <TopFacetLabels grid={grid} plotTemplateColumns="1fr" baseCols={1} facetTopHeaderPx={20} facetTopValueHeightsPx={[20, 20]} categoryAxisActions={actions ?? undefined} />
          : <LeftFacetLabels grid={grid} plotRowsSpec="1fr" baseRows={1} facetLeftHeaderPx={20} facetLeftValueWidthsPx={[20, 20]} categoryAxisActions={actions ?? undefined} />}
        <button>elsewhere</button>
      </CategorySelectionProvider>
    );
  };
  const view = render(tree(1, tuples));
  // Every tuple takes up 100 px along the headers.
  const place = (title: string, starts: number[], size: number) => screen.getAllByTitle(title).forEach((element, index) => {
    const start = starts[index];
    element.getBoundingClientRect = () => (side === 'top'
      ? { left: start, right: start + size, top: 0, bottom: 20 }
      : { top: start, bottom: start + size, left: 0, right: 20 }) as DOMRect;
  });
  if (outer === region && tuples === TUPLES) {
    place('East', [0], 300);
    place('null', [300], 200);
    place('2025', [0, 300], 100);
    place('2026', [100], 100);
    place('2027', [200, 400], 100);
  }
  return { ...view, showChart: (chart: number, next = tuples) => view.rerender(tree(chart, next)) };
}

const headers = (title: string) => screen.getAllByTitle(title);
const header = (title: string) => headers(title)[0];
const item = (name: string) => screen.getByRole('menuitem', { name });
/** The titles of the marked headers. */
const selected = () => screen.getAllByTitle(/^(East|null|202\d)$/).filter(({ style }) => style.boxShadow !== '').map(({ title }) => title);

beforeEach(() => { mockTablet.isTablet = false; });

describe.each(['top', 'left'] as const)('facet headers: %s', (side) => {
  it('are selected like the categories of an axis, all headers of a value at once', () => {
    const { showChart } = renderHeaders(side);
    fireEvent.click(header('2025'));
    expect(selected()).toEqual(['2025', '2025']);
    expect(screen.queryByText(/^Hierarchy/)).toBeNull();
    fireEvent.click(header('2026'), { metaKey: true });
    expect(selected()).toEqual(['2025', '2026', '2025']);
    fireEvent.click(header('2027'), { shiftKey: true });
    expect(selected()).toEqual(['2026', '2027', '2027']);
    fireEvent.click(header('East'));
    expect(selected()).toEqual(['East']);
    fireEvent.click(header('East'));
    expect(selected()).toEqual([]);

    for (const clear of [
      () => fireEvent.keyDown(document.body, { key: 'Escape' }),
      () => fireEvent.click(screen.getByText('elsewhere')),
      () => showChart(2),
    ]) {
      fireEvent.click(header('East'));
      expect(selected()).toEqual(['East']);
      clear();
      expect(selected()).toEqual([]);
    }
  });

  it('filter by the selection, with the values as they are in the data', () => {
    const actions = makeActions();
    renderHeaders(side, { actions });
    fireEvent.click(header('2025'));
    fireEvent.click(header('2027'), { ctrlKey: true });
    fireEvent.contextMenu(header('2027'));
    fireEvent.click(item('Exclude'));
    fireEvent.contextMenu(header('null'));
    fireEvent.click(item('Keep only'));
    expect(actions.onFilter.mock.calls).toEqual([['exclude', year, [2025, 2027]], ['keep', region, [null]]]);
    expect(selected()).toEqual([]);
  });

  it('sort their level, and keep the selection for the sorted chart', () => {
    const actions = makeActions();
    const { showChart } = renderHeaders(side, { actions });
    fireEvent.contextMenu(header('East'));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Sort descending' }));
    expect(actions.onSort.mock.calls).toEqual([[{ field: region, values: ['East', null] }, 'desc']]);
    showChart(2);
    expect(selected()).toEqual(['East']);
  });

  it('open the style popover from the menu', () => {
    renderHeaders(side);
    fireEvent.contextMenu(header('2026'));
    fireEvent.click(item('Label style…'));
    expect(screen.getByText('Hierarchy 2: 2026')).toBeInTheDocument();
  });

  it('add and remove with every tap on a tablet, and show the actions', () => {
    mockTablet.isTablet = true;
    const actions = makeActions();
    renderHeaders(side, { actions });
    fireEvent.click(header('2025'));
    fireEvent.click(header('2026'));
    fireEvent.click(header('2025'));
    expect(screen.getAllByRole('toolbar')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'More…' }));
    expect(item('Label style…')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Keep only' }));
    expect(actions.onFilter.mock.calls).toEqual([['keep', year, [2026]]]);
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it.each([
    ['dashboards', null, region],
    ['Measure Names', makeActions(), dimension('MeasureNames', { syntheticType: 'MeasureNames' })],
    ['measures in table headers', makeActions(), dimension('sales', { type: 'measure' })],
  ])('open the style popover with a click for %s', (_name, actions, outer) => {
    renderHeaders(side, { actions, outer });
    // The browser's own menu opens then.
    expect(fireEvent.contextMenu(header('East'))).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(header('East'));
    expect(selected()).toEqual([]);
    expect(screen.getByText('Hierarchy 1: East')).toBeInTheDocument();
  });

  describe('dragging', () => {
    const at = (position: number) => (side === 'top' ? { clientX: position, clientY: 10 } : { clientX: 10, clientY: position });
    /** jsdom has no PointerEvent, so the pointer's type is set on a plain event. */
    const press = (element: HTMLElement, position: number) => {
      const event = new MouseEvent('pointerdown', { bubbles: true, button: 0, ...at(position) });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      fireEvent(element, event);
    };
    const moveTo = (position: number) => fireEvent.pointerMove(document, at(position));
    const release = () => {
      fireEvent.pointerUp(document);
      fireEvent.click(document.body);
    };
    const line = () => {
      const style = screen.queryByTestId('facet-drop-line')?.style;
      return style && [side === 'top' ? style.gridColumn : style.gridRow, side === 'top' ? style.justifySelf : style.alignSelf];
    };

    it('moves a header among those of the same parent', () => {
      const actions = makeActions();
      renderHeaders(side, { actions });
      press(header('2027'), 250);
      moveTo(120);
      expect(line()).toEqual(['2 / span 1', 'start']);
      expect(screen.getByTestId('grid-resize-cursor-layer')).toHaveTextContent('2027');
      release();
      expect(actions.onMove.mock.calls).toEqual([[{ field: year, values: [2025, 2026, 2027] }, [2027], 1]]);
      expect(selected()).toEqual(['2027', '2027']);
      expect(line()).toBeUndefined();

      // The second parent has other years; beyond its headers, the last gap counts.
      press(headers('2025')[1], 350);
      moveTo(900);
      expect(line()).toEqual(['5 / span 1', 'end']);
      release();
      expect(actions.onMove.mock.calls[1]).toEqual([{ field: year, values: [2025, 2027] }, [2025], 2]);
    });

    it('moves headers of different size, and a selection as a block', () => {
      const actions = makeActions();
      renderHeaders(side, { actions });
      press(header('null'), 400);
      moveTo(100);
      release();
      expect(actions.onMove.mock.calls[0]).toEqual([{ field: region, values: ['East', null] }, [null], 0]);
      fireEvent.click(header('2025'));
      fireEvent.click(header('2026'), { metaKey: true });
      press(header('2026'), 150);
      moveTo(290);
      expect(screen.getByTestId('grid-resize-cursor-layer')).toHaveTextContent('2 categories');
      release();
      expect(actions.onMove.mock.calls[1]).toEqual([{ field: year, values: [2025, 2026, 2027] }, [2025, 2026], 3]);
    });

    it('is not possible without a manual order, as for dates', () => {
      renderHeaders(side, { actions: makeActions(() => false) });
      press(header('2027'), 250);
      moveTo(50);
      expect(screen.queryByTestId('grid-resize-cursor-layer')).toBeNull();
      release();
    });
  });
});
