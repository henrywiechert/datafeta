// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useShowAsHistogram } from './useShowAsHistogram';
import { fetchBinCounts, fetchFieldStats } from '../apiService';
import { VisualizationProvider, useVisualizationContext } from '../contexts/VisualizationContext';
import { useLoadingState } from '../contexts/VisualizationContext/loadingStore';
import { UndoRedoProvider, useUndoRedo } from '../contexts/UndoRedoContext';
import { Field, VirtualColumnDefinition } from '../types';
import { createBinnedFieldDefinition } from '../utils/binningUtils';

jest.mock('../apiService', () => ({ fetchFieldStats: jest.fn(), fetchBinCounts: jest.fn() }));

const mockStats = fetchFieldStats as jest.Mock;
const mockCounts = fetchBinCounts as jest.Mock;

const price: Field = {
  id: 'price', columnName: 'price', type: 'measure', flavour: 'continuous', dataType: 'integer',
  aggregation: 'arg_max', aggregationArg: 'day', windowCalc: 'rank',
};
const age: Field = { id: 'age', columnName: 'age', type: 'dimension', flavour: 'discrete', dataType: 'float' };
const site: Field = { id: 'site', columnName: 'site', type: 'dimension', flavour: 'discrete', dataType: 'string' };

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <VisualizationProvider>
    <UndoRedoProvider sheetId="sheet-1">{children}</UndoRedoProvider>
  </VisualizationProvider>
);

function setup(virtualColumns: VirtualColumnDefinition[] = [], extraNames: string[] = []) {
  const addVirtualColumn = jest.fn();
  const availableFields = [price, age, ...extraNames.map((columnName) => ({ ...site, columnName }))];
  const hook = renderHook(
    ({ table }: { table: string }) => ({
      show: useShowAsHistogram({
        availableFields, virtualColumns, selectedTable: table, selectedDatabase: '', virtualTable: null, addVirtualColumn,
      }),
      ...useVisualizationContext(),
      loading: useLoadingState((s) => s.activeOperations),
      undoRedo: useUndoRedo(),
    }),
    { wrapper, initialProps: { table: 'orders' } },
  );
  return { ...hook, addVirtualColumn };
}

beforeEach(() => {
  mockStats.mockReset().mockResolvedValue({ min: 0, max: 900, rowCount: 1000 });
  mockCounts.mockReset().mockResolvedValue(new Map([[5, 60], [899, 40]]));
});

it('creates bins with the suggested width and puts them on X, the count on Y', async () => {
  const { result, addVirtualColumn } = setup();
  await act(() => result.current.show(price));

  // The same width as in the dialog, see BinConfigDialog.test.tsx
  expect(addVirtualColumn).toHaveBeenCalledWith(createBinnedFieldDefinition('price', 100));
  const { xAxisFields, yAxisFields } = result.current.state;
  expect(xAxisFields).toEqual([expect.objectContaining({
    columnName: 'price_bin', type: 'dimension', flavour: 'discrete', is_virtual: true,
  })]);
  expect(yAxisFields).toHaveLength(1);
  expect(yAxisFields[0]).toMatchObject({ columnName: 'price', type: 'measure', flavour: 'continuous', aggregation: 'count' });
  expect(yAxisFields[0].id).not.toBe(price.id);
  expect(yAxisFields[0].aggregationArg).toBeUndefined();
  expect(yAxisFields[0].windowCalc).toBeUndefined();
  expect(result.current.loading).toEqual([]);
});

it('counts a dimension as well', async () => {
  const { result } = setup();
  await act(() => result.current.show(age));
  expect(result.current.state.yAxisFields[0]).toMatchObject({
    columnName: 'age', type: 'measure', flavour: 'continuous', aggregation: 'count',
  });
});

it('replaces the chart in one undo step and keeps the other shelves', async () => {
  const { result } = setup();
  act(() => {
    result.current.dispatch({ type: 'SET_X_AXIS_FIELDS', payload: [site] });
    result.current.dispatch({ type: 'SET_COLOR_FIELD', payload: site });
    result.current.dispatch({ type: 'SET_GLOBAL_CHART_TYPE', payload: 'line' });
    result.current.dispatch({ type: 'SET_SHOW_TABLE_ROWS', payload: true });
  });
  await act(() => result.current.show(price));

  expect(result.current.state).toMatchObject({ globalChartType: null, showTableRows: false, colorField: { id: 'site' } });
  expect(result.current.state.xAxisFields.map((f) => f.columnName)).toEqual(['price_bin']);
  expect(result.current.undoRedo.undo()).toMatchObject({ xAxisFields: [{ id: 'site' }], globalChartType: 'line' });
});

it('uses the bins the field already has', async () => {
  const { result, addVirtualColumn } = setup([
    createBinnedFieldDefinition('age', 5),
    createBinnedFieldDefinition('price', 20, 'my_bins'),
  ]);
  await act(() => result.current.show(price));

  expect(result.current.state.xAxisFields[0].columnName).toBe('my_bins');
  expect(addVirtualColumn).not.toHaveBeenCalled();
  expect(mockStats).not.toHaveBeenCalled();
});

it('gives new bins a free name', async () => {
  const { result, addVirtualColumn } = setup([], ['price_bin', 'price_bin_2']);
  await act(() => result.current.show(price));

  expect(addVirtualColumn).toHaveBeenCalledWith(expect.objectContaining({ name: 'price_bin_3' }));
  expect(result.current.state.xAxisFields[0].columnName).toBe('price_bin_3');
});

it('adds the bins it is given', async () => {
  const { result, addVirtualColumn } = setup();
  const bins = createBinnedFieldDefinition('price', 7, 'by_hand');
  await act(() => result.current.show(price, bins));

  expect(addVirtualColumn).toHaveBeenCalledWith(bins);
  expect(result.current.state.xAxisFields[0].columnName).toBe('by_hand');
  expect(mockStats).not.toHaveBeenCalled();
});

it('rejects without changing anything if there is no suggestion', async () => {
  mockStats.mockRejectedValue(new Error('The field has no values'));
  const { result, addVirtualColumn } = setup();
  await act(() => expect(result.current.show(price)).rejects.toThrow('The field has no values'));

  expect(addVirtualColumn).not.toHaveBeenCalled();
  expect(result.current.state.xAxisFields).toEqual([]);
  expect(result.current.undoRedo.canUndo).toBe(false);
  expect(result.current.loading).toEqual([]);
});

describe('while the width is loading', () => {
  const pending = () => {
    let answer: (stats: unknown) => void = () => {};
    mockStats.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    return () => answer({ min: 0, max: 900, rowCount: 1000 });
  };

  it.each([
    ['the user cancels', ({ result }: ReturnType<typeof setup>) => result.current.cancelOperation()],
    ['another table is selected', ({ rerender }: ReturnType<typeof setup>) => rerender({ table: 'customers' })],
    ['the sheet is closed', ({ unmount }: ReturnType<typeof setup>) => unmount()],
  ])('nothing happens afterwards if %s', async (_case, interrupt) => {
    const answer = pending();
    const hook = setup();
    let shown: Promise<void>;
    act(() => { shown = hook.result.current.show(price); });
    expect(hook.result.current.loading).toEqual(['metadata']);
    act(() => interrupt(hook));
    await act(async () => { answer(); await shown; });

    expect(hook.addVirtualColumn).not.toHaveBeenCalled();
    expect(hook.result.current.state.xAxisFields).toEqual([]);
  });

  it('the last field wins', async () => {
    const answer = pending();
    const { result, addVirtualColumn } = setup();
    act(() => { void result.current.show(price); });
    await act(() => result.current.show(age));
    await act(async () => answer());

    await waitFor(() => expect(result.current.loading).toEqual([]));
    expect(addVirtualColumn).toHaveBeenCalledTimes(1);
    expect(result.current.state.xAxisFields[0].columnName).toBe('age_bin');
  });
});
