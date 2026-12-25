// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { act, renderHook } from '@testing-library/react';
import type { Field } from '../../../../types';
import { initialState } from '../../../../contexts/VisualizationContext/initialState';
import { encodingReducer } from '../../../../contexts/VisualizationContext/reducers/encodingReducer';
import { MANUAL_ORDER_MAX_CATEGORIES, useCategoryOrderActions } from './useCategoryOrderActions';

const mockContext = { state: null as any, dispatch: jest.fn() };
const mockRecordUndoPoint = jest.fn();
jest.mock('../../../../contexts/VisualizationContext', () => ({ useVisualizationContext: () => mockContext }));
jest.mock('../../../../hooks/useRecordUndoPoint', () => ({ useRecordUndoPoint: () => mockRecordUndoPoint }));

const cat: Field = { id: 'cat', columnName: 'cat', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const measure = (id: string): Field =>
  ({ id, columnName: id, type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum' });

const rowsOf = (...values: any[]) => values.map((value, index) => ({ cat: value, 'SUM(sales)': index, 'SUM(cost)': -index }));
const axis = (values: any[], field = cat) => ({ field, values, sortMeasureIds: ['sales', 'cost'] });

/** The actions on a real reducer. */
function setup(state: object = {}) {
  mockContext.state = {
    ...initialState,
    xAxisFields: [cat],
    yAxisFields: [measure('sales'), measure('cost')],
    queryResult: { columns: [], rows: rowsOf('b', 'a', 'c'), row_count: 3 },
    ...state,
  };
  const { result, rerender } = renderHook(() => useCategoryOrderActions());
  mockContext.dispatch = jest.fn((action) => { mockContext.state = encodingReducer(mockContext.state, action); });
  rerender();
  const actions = () => result.current;
  return {
    actions,
    run: (step: (current: ReturnType<typeof actions>) => void) => { act(() => step(actions())); rerender(); },
    order: () => mockContext.state.categoryOrders.cat,
    sorts: () => mockContext.state.yAxisFields.map((field: Field) => field.barSortOrder),
  };
}

beforeEach(() => jest.clearAllMocks());

describe('useCategoryOrderActions', () => {
  it('offers sorting by value for the measures of the axis, and Manual once there is an order', () => {
    const { actions, run } = setup();
    expect(actions().sortOptions(axis(['a', 'b', 'c']))).toEqual({ current: 'asc', available: ['asc', 'desc', 'value-asc', 'value-desc'] });
    expect(actions().sortOptions({ field: cat, values: [] }).available).toEqual(['asc', 'desc']);
    run((current) => current.onMove(axis(['a', 'b', 'c']), ['c'], 'start'));
    expect(actions().sortOptions(axis(['c', 'a', 'b']))).toEqual({ current: 'manual', available: ['asc', 'desc', 'value-asc', 'value-desc', 'manual'] });
  });

  it('keeps the manual order while another one is active', () => {
    const { run, order } = setup();
    run((current) => current.onMove(axis(['a', 'b', 'c']), ['c'], 'back'));
    run((current) => current.onSort(axis(['a', 'c', 'b']), 'desc'));
    expect(order()).toEqual({ mode: 'desc', values: ['a', 'c', 'b'] });
    run((current) => current.onSort(axis(['c', 'b', 'a']), 'manual'));
    expect(order()).toEqual({ mode: 'manual', values: ['a', 'c', 'b'] });
  });

  it('sorts by the measure already in use, and back, without a query', () => {
    const { actions, run, sorts } = setup();
    const { queryVersion } = mockContext.state;
    run((current) => current.onSort(axis(['a', 'b', 'c']), 'value-desc'));
    expect(sorts()).toEqual(['desc', undefined]);
    expect(actions().sortOptions(axis([])).current).toBe('value-desc');
    run((current) => current.onSort(axis(['a', 'b', 'c']), 'asc'));
    expect(sorts()).toEqual(['none', undefined]);
    expect(mockContext.state.queryVersion).toBe(queryVersion);

    const second = setup({ yAxisFields: [measure('sales'), { ...measure('cost'), barSortOrder: 'asc' }] });
    second.run((current) => current.onSort(axis(['a', 'b', 'c']), 'value-desc'));
    expect(second.sorts()).toEqual([undefined, 'desc']);
  });

  it('moves from the order shown, also when sorted by value, as one undo step', () => {
    const { run, order, sorts } = setup({ yAxisFields: [{ ...measure('sales'), barSortOrder: 'desc' }, measure('cost')] });
    run((current) => current.onMove(axis(['c', 'a', 'b']), ['b'], 'back'));
    expect(order()).toEqual({ mode: 'manual', values: ['c', 'b', 'a'] });
    expect(sorts()).toEqual(['none', undefined]);
    expect(mockRecordUndoPoint).toHaveBeenCalledTimes(1);
    expect(mockContext.dispatch).toHaveBeenCalledTimes(1);
  });

  it('only allows moves the user would see', () => {
    const { actions } = setup();
    const can = (values: any[], shown = ['a', 'b', 'c']) =>
      (['start', 'back', 'forward', 'end'] as const).filter((move) => actions().canMove(axis(shown), values, move));
    expect(can(['a'])).toEqual(['forward', 'end']);
    expect(can(['b'])).toEqual(['start', 'back', 'forward', 'end']);
    expect(can(['a', 'b', 'c'])).toEqual([]);
    expect(can(['a'], ['a'])).toEqual([]);
  });

  it('moves to the place of a drop, but not back to where it was', () => {
    const { actions, run, order } = setup();
    const shown = axis(['a', 'b', 'c']);
    expect([0, 1, 2, 3].map((to) => actions().canMove(shown, ['a'], { to }))).toEqual([false, false, true, true]);
    run((current) => current.onMove(shown, ['a'], { to: 1 }));
    expect(mockRecordUndoPoint).not.toHaveBeenCalled();
    run((current) => current.onMove(shown, ['a'], { to: 2 }));
    expect(order()).toEqual({ mode: 'manual', values: ['b', 'a', 'c'] });
    expect(mockRecordUndoPoint).toHaveBeenCalledTimes(1);
  });

  it('does not move dates, or too many categories', () => {
    const { actions } = setup();
    expect(actions().canMove(axis(['a', 'b'], { ...cat, dataType: 'datetime' }), ['a'], 'end')).toBe(false);
    const many = Array.from({ length: MANUAL_ORDER_MAX_CATEGORIES + 1 }, (_, index) => `c${index}`);
    const large = setup({ queryResult: { columns: [], rows: rowsOf(...many), row_count: many.length } });
    expect(large.actions().canMove(axis(many), ['c0'], 'end')).toBe(false);
  });
});
