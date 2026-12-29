// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { act, renderHook } from '@testing-library/react';
import { apiService } from '../../../../apiService';
import { cancelledError } from '../../../../services/api/apiClient';
import { initialState } from '../../../../contexts/VisualizationContext/initialState';
import type { QueryDescription } from '../../../../types';
import { useQueryExecutor } from './useQueryExecutor';

jest.mock('../../../../apiService', () => ({ apiService: { executeQueryArrow: jest.fn() } }));

const queryDesc = {
  target_table: 't',
  dimensions: [{ field: 'category', flavour: 'discrete' }],
  measures: [],
  filters: [],
} as unknown as QueryDescription;

function setup(dispatch: jest.Mock, startOperation: jest.Mock = jest.fn()) {
  return renderHook(() => useQueryExecutor({
    selectedTable: 't',
    selectedDatabase: null,
    xAxisFields: [],
    yAxisFields: [],
    encodingFields: {} as any,
    filterConfigurations: {},
    appliedFilterConfigurations: {},
    labelFields: [],
    tooltipFields: [],
    virtualTable: null,
    virtualColumns: [],
    availableFields: [],
    optimizationHints: null,
    optimizationSettings: initialState.optimizationSettings,
    dispatch,
    startOperation,
    completeOperation: jest.fn(),
  })).result;
}

beforeEach(() => {
  (apiService.executeQueryArrow as jest.Mock).mockReset();
});

describe('useQueryExecutor: a failing query', () => {
  it('reports the error without sending the query a second time', async () => {
    (apiService.executeQueryArrow as jest.Mock).mockRejectedValue(new Error('boom'));
    const dispatch = jest.fn();
    const result = setup(dispatch);

    await act(() => result.current.executeQuery(queryDesc));

    expect(apiService.executeQueryArrow).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'SET_QUERY_ERROR', payload: 'boom' });
  });
});

describe('useQueryExecutor: cancelling', () => {
  it('hands the loading dialog a handler that aborts the running request', async () => {
    const startOperation = jest.fn();
    const dispatch = jest.fn();
    let requestSignal: AbortSignal | undefined;
    (apiService.executeQueryArrow as jest.Mock).mockImplementation((_desc, signal: AbortSignal) => {
      requestSignal = signal;
      // What the API layer does with an aborted request.
      return new Promise((_resolve, reject) => {
        const fail = () => reject(cancelledError());
        if (signal.aborted) fail();
        else signal.addEventListener('abort', fail);
      });
    });

    const result = setup(dispatch, startOperation);

    let running: Promise<void>;
    act(() => { running = result.current.executeQuery(queryDesc); });

    const [operation, canCancel, cancel] = startOperation.mock.calls[0];
    expect([operation, canCancel]).toEqual(['query', true]);
    expect(requestSignal?.aborted).toBe(false);

    await act(async () => {
      cancel();
      await running;
    });

    expect(requestSignal?.aborted).toBe(true);
    expect(apiService.executeQueryArrow).toHaveBeenCalledTimes(1);
    // A cancelled query is not an error and draws no result.
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'SET_QUERY_RESULT' }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'SET_QUERY_ERROR', payload: null });
  });
});
