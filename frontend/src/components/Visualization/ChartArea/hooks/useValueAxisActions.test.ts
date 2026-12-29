// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { act, renderHook } from '@testing-library/react';
import type { Field } from '../../../../types';
import { initialState } from '../../../../contexts/VisualizationContext/initialState';
import { encodingReducer } from '../../../../contexts/VisualizationContext/reducers/encodingReducer';
import { overridesReducer } from '../../../../contexts/VisualizationContext/reducers/overridesReducer';
import type { ValueAxisActions } from '../../../../utils/valueAxisActions';
import { useValueAxisActions } from './useValueAxisActions';

const mockContext = { state: null as any, dispatch: jest.fn() };
const mockRecordUndoPoint = jest.fn();
jest.mock('../../../../contexts/VisualizationContext', () => ({ useVisualizationContext: () => mockContext }));
jest.mock('../../../../hooks/useRecordUndoPoint', () => ({ useRecordUndoPoint: () => mockRecordUndoPoint }));

const measure = (id: string, columnName: string, more: Partial<Field> = {}): Field =>
  ({ id, columnName, type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum', ...more });

/** One change on a real reducer, and what it did. */
function change(state: object, step: (actions: ValueAxisActions) => void) {
  mockContext.state = { ...initialState, ...state };
  const { queryVersion } = mockContext.state;
  mockContext.dispatch = jest.fn((action) => {
    mockContext.state = overridesReducer(mockContext.state, action) ?? encodingReducer(mockContext.state, action);
  });
  mockRecordUndoPoint.mockClear();
  const { result } = renderHook(() => useValueAxisActions());
  act(() => step(result.current));
  expect(mockRecordUndoPoint).toHaveBeenCalledTimes(1);
  expect(mockContext.state.queryVersion).toBe(queryVersion);
  return mockContext.state;
}

describe('useValueAxisActions', () => {
  it('sets the start of one measure, and keeps its other settings', () => {
    const { fieldOverrides, valueAxisStart } = change({
      yAxisFields: [measure('a', 'sales'), measure('b', 'cost'), measure('c', 'sales', { aggregation: 'avg' })],
      fieldOverrides: { a: { axisRange: { max: 5 } } },
    }, (actions) => actions.onStartChange('a', 'fit'));
    expect(fieldOverrides).toEqual({ a: { axisRange: { max: 5 }, valueAxisStart: 'fit' } });
    expect(valueAxisStart).toBe('auto');
  });

  it('sets all copies of a measure, as they share a domain', () => {
    const { fieldOverrides } = change({ xAxisFields: [measure('a', 'sales')], yAxisFields: [measure('b', 'cost'), measure('c', 'sales')] },
      (actions) => actions.onStartChange('c', 'zero'));
    expect(fieldOverrides).toEqual({ a: { valueAxisStart: 'zero' }, c: { valueAxisStart: 'zero' } });
  });

  it('sets one of two Measure Values fields', () => {
    const values = (id: string) => measure(id, 'MeasureValues', { syntheticType: 'MeasureValues' });
    const { fieldOverrides } = change({ yAxisFields: [values('v1'), values('v2')] }, (actions) => actions.onStartChange('v2', 'fit'));
    expect(fieldOverrides).toEqual({ v2: { valueAxisStart: 'fit' } });
  });

  it('sets the whole sheet, instead of the measures', () => {
    const { fieldOverrides, valueAxisStart } = change({
      fieldOverrides: { a: { valueAxisStart: 'zero', chartType: 'line' }, b: { valueAxisStart: 'auto' } },
    }, (actions) => actions.onStartChangeForAll('fit'));
    expect(fieldOverrides).toEqual({ a: { chartType: 'line' }, b: {} });
    expect(valueAxisStart).toBe('fit');
  });

  it('switches the stacks of the sheet between values and shares', () => {
    const { chartTypeParams } = change({}, (actions) => actions.onSharesChange(true));
    expect(chartTypeParams.stack).toEqual({ percent: true });
  });
});
