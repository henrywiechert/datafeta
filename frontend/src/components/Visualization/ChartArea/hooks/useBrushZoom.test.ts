// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { renderHook, act } from '@testing-library/react';
import { useBrushZoom } from './useBrushZoom';
import type { ContinuousFilterConfig, Field, FilterConfig } from '../../../../types';
import type { PlotBrushEvent } from '../../ChartGrid/PlotArea';

const mockRecordUndoPoint = jest.fn();
const mockAddSessionFilterField = jest.fn();
const mockRemoveSessionFilterField = jest.fn();
const mockSetAndApplySessionFilterConfiguration = jest.fn();
const mockUseDataSourceSessionFilters = jest.fn();

jest.mock('../../../../contexts/DataSourceContext', () => ({
  useDataSourceSessionFilters: () => mockUseDataSourceSessionFilters(),
}));

jest.mock('../../../../hooks/useRecordUndoPoint', () => ({
  useRecordUndoPoint: () => mockRecordUndoPoint,
}));

const sessionFilters = (
  sessionFilterFields: Field[] = [],
  sessionAppliedFilterConfigurations: Record<string, FilterConfig> = {},
) => ({
  sessionFilterFields,
  sessionFilterConfigurations: sessionAppliedFilterConfigurations,
  sessionAppliedFilterConfigurations,
  sessionFilterMetadata: {},
  addSessionFilterField: mockAddSessionFilterField,
  removeSessionFilterField: mockRemoveSessionFilterField,
  setAndApplySessionFilterConfiguration: mockSetAndApplySessionFilterConfiguration,
});

const bill: Field = {
  id: 'bill-axis',
  columnName: 'bill_length',
  type: 'measure',
  flavour: 'continuous',
  dataType: 'float',
};

const zoomConfig = (fieldId: string, min: number, max: number): ContinuousFilterConfig => ({
  fieldId,
  columnName: 'bill_length',
  type: 'continuous',
  min,
  max,
  isZoomFilter: true,
});

/** A 0–100 linear x axis drawn over 0–100 px, brushed from 20 to 40 px. */
const brushEvent = (global?: boolean): PlotBrushEvent => ({
  brush: {
    axis: 'x', startPx: 20, endPx: 40, gesture: 'zoom',
    originAxisPx: 20, currentAxisPx: 40, originCrossAxisPx: 0, currentCrossAxisPx: 0,
    ...(global !== undefined && { global }),
  },
  plotElement: { scale: () => ({ type: 'linear', domain: [0, 100], range: [0, 100] }) } as any,
  xField: bill,
});

const actionTypes = (dispatch: jest.Mock) => dispatch.mock.calls.map(([action]) => action.type);

function setup(sheetFields: Field[] = [], sheetConfigs: Record<string, FilterConfig> = {}) {
  const dispatch = jest.fn();
  const onClearViewport = jest.fn();
  const { result } = renderHook(() =>
    useBrushZoom({
      dispatch,
      filterFields: sheetFields,
      appliedFilterConfigurations: sheetConfigs,
      filterMetadata: {},
      onClearViewport,
    }),
  );
  return { result, dispatch, onClearViewport };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUseDataSourceSessionFilters.mockReturnValue(sessionFilters());
});

describe('useBrushZoom brush scope', () => {
  it('a plain zoom brush adds a sheet zoom filter and leaves global filters alone', () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleBrushEnd(brushEvent(false)));

    const configAction = dispatch.mock.calls.find(([a]) => a.type === 'SET_FILTER_CONFIGURATION')![0];
    expect(configAction.payload.config).toEqual(expect.objectContaining({ type: 'continuous', min: 20, max: 40, isZoomFilter: true }));
    expect(actionTypes(dispatch)).toContain('APPLY_FILTERS');
    expect(mockAddSessionFilterField).not.toHaveBeenCalled();
    expect(mockSetAndApplySessionFilterConfiguration).not.toHaveBeenCalled();
    expect(mockRecordUndoPoint).toHaveBeenCalledWith(undefined);
  });

  it('a Shift brush creates a global zoom filter, records it as new for undo, and re-queries', () => {
    const { result, dispatch, onClearViewport } = setup();
    act(() => result.current.handleBrushEnd(brushEvent(true)));

    expect(mockAddSessionFilterField).toHaveBeenCalledTimes(1);
    const created: Field = mockAddSessionFilterField.mock.calls[0][0];
    expect(created).toEqual(expect.objectContaining({ columnName: 'bill_length', flavour: 'continuous' }));
    expect(created.id).not.toBe(bill.id);
    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      created.id,
      expect.objectContaining({ fieldId: created.id, type: 'continuous', min: 20, max: 40, isZoomFilter: true }),
    );
    expect(mockRecordUndoPoint).toHaveBeenCalledWith({ fieldId: created.id, field: null, config: null });
    expect(onClearViewport).toHaveBeenCalled();
    expect(actionTypes(dispatch)).toEqual(['FORCE_QUERY_REFRESH']);
  });

  it('a Shift brush narrows the existing global zoom and drops the sheet zoom on that column', () => {
    const globalField = { ...bill, id: 'global-zoom' };
    const sheetField = { ...bill, id: 'sheet-zoom' };
    mockUseDataSourceSessionFilters.mockReturnValue(
      sessionFilters([globalField], { 'global-zoom': zoomConfig('global-zoom', 0, 80) }),
    );
    const { result, dispatch } = setup([sheetField], { 'sheet-zoom': zoomConfig('sheet-zoom', 10, 50) });
    act(() => result.current.handleBrushEnd(brushEvent(true)));

    expect(mockAddSessionFilterField).not.toHaveBeenCalled();
    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      'global-zoom',
      expect.objectContaining({ min: 20, max: 40, isZoomFilter: true }),
    );
    expect(mockRecordUndoPoint).toHaveBeenCalledWith(
      expect.objectContaining({ fieldId: 'global-zoom', config: expect.objectContaining({ min: 0, max: 80 }) }),
    );
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_FILTER_FIELDS', payload: [] });
    expect(dispatch).toHaveBeenCalledWith({ type: 'REMOVE_FILTER_CONFIGURATION', payload: 'sheet-zoom' });
    expect(actionTypes(dispatch)).not.toContain('FORCE_QUERY_REFRESH');
  });

  it('a Shift brush on an existing global zoom keeps its table choice and Keep NULL', () => {
    const globalField = { ...bill, id: 'global-zoom' };
    mockUseDataSourceSessionFilters.mockReturnValue(
      sessionFilters([globalField], {
        'global-zoom': { ...zoomConfig('global-zoom', 0, 80), includeNulls: true, unionTables: ['dlFdSchedData', 'ulFdSchedData'] },
      }),
    );
    const { result } = setup();
    act(() => result.current.handleBrushEnd(brushEvent(true)));

    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      'global-zoom',
      expect.objectContaining({ min: 20, max: 40, includeNulls: true, unionTables: ['dlFdSchedData', 'ulFdSchedData'] }),
    );
  });

  it('a brush on an existing sheet zoom keeps its table choice and Keep NULL', () => {
    const sheetField = { ...bill, id: 'sheet-zoom' };
    const { result, dispatch } = setup([sheetField], {
      'sheet-zoom': { ...zoomConfig('sheet-zoom', 0, 80), includeNulls: true, unionTables: ['dlFdSchedData'] },
    });
    act(() => result.current.handleBrushEnd(brushEvent(false)));

    const configAction = dispatch.mock.calls.find(([a]) => a.type === 'SET_FILTER_CONFIGURATION')![0];
    expect(configAction.payload).toEqual({
      fieldId: 'sheet-zoom',
      config: expect.objectContaining({ min: 20, max: 40, includeNulls: true, unionTables: ['dlFdSchedData'] }),
    });
  });

  it('records no undo point for a brush that selects nothing', () => {
    const { result, dispatch } = setup();
    const empty = brushEvent(true);
    empty.brush = { ...empty.brush, endPx: empty.brush.startPx };
    act(() => result.current.handleBrushEnd(empty));

    expect(mockRecordUndoPoint).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('useBrushZoom zoom-out and reset with global zoom filters', () => {
  const globalField = { ...bill, id: 'global-zoom' };

  beforeEach(() => {
    mockUseDataSourceSessionFilters.mockReturnValue(
      sessionFilters([globalField], { 'global-zoom': zoomConfig('global-zoom', 40, 60) }),
    );
  });

  it('reports an active zoom when only a global zoom filter exists', () => {
    const { result } = setup();
    expect(result.current.hasActiveZoomFilters).toBe(true);
  });

  it('zoom-out widens the global zoom filter and re-queries', () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleZoomOut());

    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      'global-zoom',
      expect.objectContaining({ min: 30, max: 70, isZoomFilter: true }),
    );
    expect(mockRecordUndoPoint).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'global-zoom' }));
    expect(actionTypes(dispatch)).toEqual(['FORCE_QUERY_REFRESH']);
  });

  it('zoom-out keeps the table choice of both the global and the sheet zoom filter', () => {
    mockUseDataSourceSessionFilters.mockReturnValue(
      sessionFilters([globalField], {
        'global-zoom': { ...zoomConfig('global-zoom', 40, 60), unionTables: ['dlFdSchedData'] },
      }),
    );
    const sheetField = { ...bill, id: 'sheet-zoom' };
    const { result, dispatch } = setup([sheetField], {
      'sheet-zoom': { ...zoomConfig('sheet-zoom', 40, 60), unionTables: ['ulFdSchedData'] },
    });
    act(() => result.current.handleZoomOut());

    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      'global-zoom',
      expect.objectContaining({ min: 30, max: 70, unionTables: ['dlFdSchedData'] }),
    );
    const configAction = dispatch.mock.calls.find(([a]) => a.type === 'SET_FILTER_CONFIGURATION')![0];
    expect(configAction.payload.config).toEqual(
      expect.objectContaining({ min: 30, max: 70, unionTables: ['ulFdSchedData'] }),
    );
  });

  it('reset removes both the sheet and the global zoom filters', () => {
    const sheetField = { ...bill, id: 'sheet-zoom' };
    const { result, dispatch } = setup([sheetField], { 'sheet-zoom': zoomConfig('sheet-zoom', 10, 50) });
    act(() => result.current.handleZoomReset());

    expect(mockRemoveSessionFilterField).toHaveBeenCalledWith('global-zoom');
    expect(dispatch).toHaveBeenCalledWith({ type: 'REMOVE_FILTER_CONFIGURATION', payload: 'sheet-zoom' });
    // The sheet removal already re-queries.
    expect(actionTypes(dispatch)).not.toContain('FORCE_QUERY_REFRESH');
  });

  it('reset with only a global zoom filter re-queries', () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleZoomReset());

    expect(mockRemoveSessionFilterField).toHaveBeenCalledWith('global-zoom');
    expect(actionTypes(dispatch)).toEqual(['FORCE_QUERY_REFRESH']);
  });
});

describe('useBrushZoom on a table calculation axis', () => {
  const diff: Field = { ...bill, aggregation: 'sum', windowCalc: 'difference' };
  const calcEvent = (viewportColumn?: string, global?: boolean): PlotBrushEvent => ({
    ...brushEvent(global),
    xField: diff,
    viewportColumn,
  });

  function setupCalc() {
    const dispatch = jest.fn();
    const onZoomViewport = jest.fn();
    const { result } = renderHook(() =>
      useBrushZoom({
        dispatch,
        filterFields: [],
        appliedFilterConfigurations: {},
        filterMetadata: {},
        onZoomViewport,
      }),
    );
    return { result, dispatch, onZoomViewport };
  }

  it.each([false, true])('zooms the viewport and writes no filter (Shift: %s)', (global) => {
    const { result, dispatch, onZoomViewport } = setupCalc();
    act(() => result.current.handleBrushEnd(calcEvent('DIFF(SUM(bill_length))', global)));

    expect(onZoomViewport).toHaveBeenCalledWith('DIFF(SUM(bill_length))', { min: 20, max: 40 });
    expect(dispatch).not.toHaveBeenCalled();
    expect(mockSetAndApplySessionFilterConfiguration).not.toHaveBeenCalled();
    expect(mockRecordUndoPoint).not.toHaveBeenCalled();
  });

  it('does nothing where the chart has no viewport on the axis', () => {
    const { result, dispatch, onZoomViewport } = setupCalc();
    act(() => result.current.handleBrushEnd(calcEvent()));

    expect(onZoomViewport).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

it('a brush on a 100% value axis does nothing: a share is no filter on the measure', () => {
  const dispatch = jest.fn();
  const brush = (valueAxisShowsShares: boolean, field: Field) => {
    const { result } = renderHook(() =>
      useBrushZoom({ dispatch, filterFields: [], appliedFilterConfigurations: {}, filterMetadata: {}, valueAxisShowsShares }),
    );
    act(() => result.current.handleBrushEnd({ ...brushEvent(), xField: field }));
  };
  const measure: Field = { ...bill, type: 'measure', aggregation: 'sum' };
  brush(true, measure);
  expect(dispatch).not.toHaveBeenCalled();
  brush(false, measure);
  expect(dispatch).toHaveBeenCalled();
});
