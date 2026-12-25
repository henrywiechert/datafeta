// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Field } from '../../../../types';
import { initialState } from '../../../../contexts/VisualizationContext/initialState';
import type { CategoryAxisActions } from '../../../../utils/categoryAxisActions';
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

const makeActions = () => ({
  onFilter: jest.fn(),
  canExclude: jest.fn(() => true),
  sortOptions: jest.fn((): ReturnType<CategoryAxisActions['sortOptions']> => ({ current: 'asc', available: ['asc', 'desc'] })),
  onSort: jest.fn(),
  canMove: jest.fn(() => true),
  onMove: jest.fn(),
});

/** Region above year, on both sides of the grid. */
function renderHeaders(side: 'top' | 'left', actions?: CategoryAxisActions, outer: Field = region) {
  const headers = {
    baseSpan: 1,
    levels: [
      { fieldLabel: outer.columnName, field: outer, values: ['East', null] },
      { fieldLabel: 'year', field: year, values: [2025, 2026] },
    ],
    orderedValueTuples: [['East', 2025], ['East', 2026], [null, 2025]],
  };
  const grid: any = { cells: [], layout: { rows: 3, columns: 3 }, headers: side === 'top' ? { cols: headers } : { rows: headers } };
  return render(side === 'top'
    ? <TopFacetLabels grid={grid} plotTemplateColumns="1fr 1fr 1fr" baseCols={1} facetTopHeaderPx={20} facetTopValueHeightsPx={[20, 20]} categoryAxisActions={actions} />
    : <LeftFacetLabels grid={grid} plotRowsSpec="1fr 1fr 1fr" baseRows={1} facetLeftHeaderPx={20} facetLeftValueWidthsPx={[20, 20]} categoryAxisActions={actions} />);
}

const header = (title: string) => screen.getAllByTitle(title)[0];
const item = (name: string) => screen.getByRole('menuitem', { name });

beforeEach(() => { mockTablet.isTablet = false; });

describe.each(['top', 'left'] as const)('the menu of facet headers: %s', (side) => {
  it('filters by the value as it is in the data', () => {
    const actions = makeActions();
    renderHeaders(side, actions);
    fireEvent.contextMenu(header('2025'));
    fireEvent.click(item('Exclude'));
    fireEvent.contextMenu(header('null'));
    fireEvent.click(item('Keep only'));
    expect(actions.onFilter.mock.calls).toEqual([['exclude', year, [2025]], ['keep', region, [null]]]);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('sorts the facets of its level', () => {
    const actions = makeActions();
    renderHeaders(side, actions);
    fireEvent.contextMenu(header('East'));
    expect(screen.queryByRole('menuitem', { name: /^Move/ })).toBeNull();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Sort descending' }));
    expect(actions.onSort.mock.calls).toEqual([[{ field: region, values: ['East', null] }, 'desc']]);
  });

  it('marks all headers of the value while it is open', () => {
    renderHeaders(side, makeActions());
    const marked = () => screen.getAllByTitle(/^202[56]$/).map(({ style }) => style.boxShadow !== '');
    fireEvent.contextMenu(header('2025'));
    expect(marked()).toEqual([true, false, true]);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(marked()).toEqual([false, false, false]);
  });

  it('leaves the style popover to the click, and to Label style…', () => {
    renderHeaders(side, makeActions());
    fireEvent.click(header('East'));
    expect(screen.getByText('Hierarchy 1: East')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Filter and sort…' })).toBeNull();
    fireEvent.contextMenu(header('2026'));
    fireEvent.click(item('Label style…'));
    expect(screen.getByText('Hierarchy 2: 2026')).toBeInTheDocument();
  });

  it('opens from the style popover on tablets', async () => {
    mockTablet.isTablet = true;
    const actions = makeActions();
    renderHeaders(side, actions);
    fireEvent.click(header('null'));
    fireEvent.click(screen.getByRole('button', { name: 'Filter and sort…' }));
    fireEvent.click(item('Exclude'));
    expect(actions.onFilter.mock.calls).toEqual([['exclude', region, [null]]]);
    await waitFor(() => expect(screen.queryByText('Hierarchy 1: null')).toBeNull());
  });

  it.each([
    ['dashboards', undefined, region],
    ['Measure Names', makeActions(), dimension('MeasureNames', { syntheticType: 'MeasureNames' })],
    ['measures in table headers', makeActions(), dimension('sales', { type: 'measure' })],
  ])('is left out for %s', (_name, actions, outer) => {
    mockTablet.isTablet = true;
    renderHeaders(side, actions, outer);
    // The browser's own menu opens then.
    expect(fireEvent.contextMenu(header('East'))).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(header('East'));
    expect(screen.queryByRole('button', { name: 'Filter and sort…' })).toBeNull();
  });
});
