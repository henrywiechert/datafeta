// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { renderHook, act } from '@testing-library/react';
import { useBrushZoom, type MapZoomFields } from './useBrushZoom';
import type { ContinuousFilterConfig, Field, FilterConfig } from '../../../../types';
import type { PlotBrushEvent, PlotRectangleEvent } from '../../ChartGrid/PlotArea';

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
    expect(mockRecordUndoPoint).toHaveBeenCalledWith([{ fieldId: created.id, field: null, config: null }]);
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
      [expect.objectContaining({ fieldId: 'global-zoom', config: expect.objectContaining({ min: 0, max: 80 }) })],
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
    expect(mockRecordUndoPoint).toHaveBeenCalledWith([expect.objectContaining({ fieldId: 'global-zoom' })]);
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

  it.each(['handleZoomReset', 'handleZoomOut'] as const)('%s records every global zoom filter for undo', (handler) => {
    const other = { ...bill, id: 'other-zoom', columnName: 'depth' };
    mockUseDataSourceSessionFilters.mockReturnValue(sessionFilters([globalField, other], {
      'global-zoom': zoomConfig('global-zoom', 40, 60),
      'other-zoom': { ...zoomConfig('other-zoom', 1, 2), columnName: 'depth' },
    }));
    const { result } = setup();
    act(() => result.current[handler]());

    expect(mockRecordUndoPoint).toHaveBeenCalledTimes(1);
    expect(mockRecordUndoPoint).toHaveBeenCalledWith([
      expect.objectContaining({ fieldId: 'global-zoom', field: globalField, config: expect.objectContaining({ min: 40, max: 60 }) }),
      expect.objectContaining({ fieldId: 'other-zoom', field: other, config: expect.objectContaining({ min: 1, max: 2 }) }),
    ]);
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

it('a brush on a stacked value axis does nothing: a filter on the measure compares each part, not the stack', () => {
  const dispatch = jest.fn();
  const brush = (valueAxisIsStacked: boolean, field: Field) => {
    const { result } = renderHook(() =>
      useBrushZoom({ dispatch, filterFields: [], appliedFilterConfigurations: {}, filterMetadata: {}, valueAxisIsStacked }),
    );
    act(() => result.current.handleBrushEnd({ ...brushEvent(), xField: field }));
  };
  const measure: Field = { ...bill, type: 'measure', aggregation: 'sum' };
  brush(true, measure);
  expect(dispatch).not.toHaveBeenCalled();
  brush(false, measure);
  expect(dispatch).toHaveBeenCalled();
});

it('a brush on the value axis of bars does nothing, on their category axis it still zooms', () => {
  const dispatch = jest.fn();
  const measure: Field = { ...bill, type: 'measure', aggregation: 'sum' };
  const brush = (drawsBars: (field: Field) => boolean, field: Field) => {
    const { result } = renderHook(() =>
      useBrushZoom({ dispatch, filterFields: [], appliedFilterConfigurations: {}, filterMetadata: {}, drawsBars }),
    );
    act(() => result.current.handleBrushEnd({ ...brushEvent(), xField: field }));
  };
  brush(() => true, measure);
  expect(dispatch).not.toHaveBeenCalled();
  brush(() => true, { ...bill, type: 'dimension' });
  expect(dispatch).toHaveBeenCalled();
  dispatch.mockClear();
  brush(() => false, measure);
  expect(dispatch).toHaveBeenCalled();
});

describe('rectangle on a scatter chart', () => {
  const depth: Field = { id: 'depth-axis', columnName: 'bill_depth', type: 'measure', flavour: 'continuous', dataType: 'float' };
  const time: Field = { id: 'time-axis', columnName: 'seen_at', type: 'dimension', flavour: 'continuous', dataType: 'datetime' };
  const linearX = { type: 'linear', domain: [0, 100], range: [0, 100] };
  const dateX = { type: 'utc', domain: [new Date('2024-01-01T00:00:00Z'), new Date('2024-01-11T00:00:00Z')], range: [0, 100] };
  // y runs from the bottom of the plot to its top.
  const linearY = { type: 'linear', domain: [0, 50], range: [100, 0] };
  /** x from 20 to 40 px, y from 20 to 40 px: 20–40 on x (Jan 3 to Jan 5 on a date axis), 30–40 on y. */
  const rectangleEvent = (xScale: object, overrides: Partial<PlotRectangleEvent> = {}): PlotRectangleEvent => ({
    x: [20, 40],
    y: [20, 40],
    global: false,
    plotElement: { scale: (axis: string) => (axis === 'x' ? xScale : linearY) } as any,
    xField: bill,
    yField: depth,
    viewportColumns: {},
    ...overrides,
  });
  const configsOf = (dispatch: jest.Mock) => dispatch.mock.calls
    .filter(([action]) => action.type === 'SET_FILTER_CONFIGURATION').map(([action]) => action.payload.config);

  it('filters both axes in one step: one query and one undo point', () => {
    const { result, dispatch, onClearViewport } = setup();
    act(() => result.current.handleRectangleEnd(rectangleEvent(linearX)));

    expect(actionTypes(dispatch)).toEqual([
      'SET_FILTER_FIELDS', 'SET_FILTER_CONFIGURATION', 'SET_FILTER_CONFIGURATION', 'APPLY_FILTERS',
    ]);
    const added: Field[] = dispatch.mock.calls[0][0].payload;
    expect(added.map((field) => field.columnName)).toEqual(['bill_length', 'bill_depth']);
    expect(configsOf(dispatch)).toEqual([
      expect.objectContaining({ fieldId: added[0].id, type: 'continuous', min: 20, max: 40, isZoomFilter: true }),
      expect.objectContaining({ fieldId: added[1].id, type: 'continuous', min: 30, max: 40, isZoomFilter: true }),
    ]);
    expect(mockRecordUndoPoint).toHaveBeenCalledTimes(1);
    expect(mockRecordUndoPoint).toHaveBeenCalledWith(undefined);
    expect(onClearViewport).toHaveBeenCalledWith(expect.arrayContaining(['bill_length', 'bill_depth']));
  });

  it('narrows the zoom of one axis and adds the one of the other', () => {
    const sheetField = { ...bill, id: 'sheet-zoom' };
    const { result, dispatch } = setup([sheetField], { 'sheet-zoom': { ...zoomConfig('sheet-zoom', 0, 80), includeNulls: true } });
    act(() => result.current.handleRectangleEnd(rectangleEvent(linearX)));

    const added: Field[] = dispatch.mock.calls[0][0].payload;
    expect(added.map((field) => field.columnName)).toEqual(['bill_length', 'bill_depth']);
    expect(configsOf(dispatch)).toEqual([
      expect.objectContaining({ fieldId: 'sheet-zoom', min: 20, max: 40, includeNulls: true }),
      expect.objectContaining({ fieldId: added[1].id, min: 30, max: 40 }),
    ]);
  });

  it('filters a date axis by time and the other axis by value', () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleRectangleEnd(rectangleEvent(dateX, { xField: time })));

    expect(configsOf(dispatch)).toEqual([
      expect.objectContaining({
        columnName: 'seen_at', type: 'datetime', isZoomFilter: true,
        startDate: expect.stringContaining('2024-01-03'), endDate: expect.stringContaining('2024-01-05'),
      }),
      expect.objectContaining({ columnName: 'bill_depth', type: 'continuous', min: 30, max: 40 }),
    ]);
    expect(actionTypes(dispatch).filter((type) => type === 'APPLY_FILTERS')).toHaveLength(1);
  });

  it('with Shift, writes both filters for all sheets with one undo point that holds both', () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleRectangleEnd(rectangleEvent(linearX, { global: true })));

    const created: Field[] = mockAddSessionFilterField.mock.calls.map(([field]) => field);
    expect(created.map((field) => field.columnName)).toEqual(['bill_length', 'bill_depth']);
    expect(mockSetAndApplySessionFilterConfiguration.mock.calls).toEqual([
      [created[0].id, expect.objectContaining({ min: 20, max: 40, isZoomFilter: true })],
      [created[1].id, expect.objectContaining({ min: 30, max: 40, isZoomFilter: true })],
    ]);
    expect(mockRecordUndoPoint).toHaveBeenCalledTimes(1);
    expect(mockRecordUndoPoint).toHaveBeenCalledWith([
      { fieldId: created[0].id, field: null, config: null },
      { fieldId: created[1].id, field: null, config: null },
    ]);
    expect(actionTypes(dispatch)).toEqual(['FORCE_QUERY_REFRESH']);
  });

  it.each([{ global: false }, { global: true }])(
    'with a table calculation on an axis, zooms the view of both axes and writes no filter (Shift: $global)',
    ({ global }) => {
      const dispatch = jest.fn();
      const onZoomViewport = jest.fn();
      const { result } = renderHook(() => useBrushZoom({
        dispatch, filterFields: [], appliedFilterConfigurations: {}, filterMetadata: {}, onZoomViewport,
      }));
      const diff: Field = { ...depth, aggregation: 'sum', windowCalc: 'difference' };
      act(() => result.current.handleRectangleEnd(rectangleEvent(dateX, {
        xField: time, yField: diff, global, viewportColumns: { x: 'seen_at', y: 'DIFF(SUM(bill_depth))' },
      })));

      expect(onZoomViewport.mock.calls).toEqual([
        ['seen_at', { min: Date.UTC(2024, 0, 3), max: Date.UTC(2024, 0, 5) }],
        ['DIFF(SUM(bill_depth))', { min: 30, max: 40 }],
      ]);
      expect(dispatch).not.toHaveBeenCalled();
      expect(mockSetAndApplySessionFilterConfiguration).not.toHaveBeenCalled();
      expect(mockRecordUndoPoint).not.toHaveBeenCalled();
    },
  );

  it('does nothing without a scale to read the rectangle from', () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleRectangleEnd(rectangleEvent(linearX, { plotElement: {} as any })));
    expect(dispatch).not.toHaveBeenCalled();
    expect(mockRecordUndoPoint).not.toHaveBeenCalled();
  });

  it('filters the aggregates of two measures, not their rows', () => {
    const { result, dispatch } = setup();
    const xField: Field = { ...bill, aggregation: 'sum' };
    const yField: Field = { ...depth, aggregation: 'avg' };
    act(() => result.current.handleRectangleEnd(rectangleEvent(linearX, { xField, yField })));

    expect(actionTypes(dispatch)).toEqual([
      'SET_FILTER_FIELDS', 'SET_FILTER_CONFIGURATION', 'SET_FILTER_CONFIGURATION', 'APPLY_FILTERS',
    ]);
    expect(configsOf(dispatch)).toEqual([
      expect.objectContaining({ type: 'measure', columnName: 'SUM(bill_length)', min: 20, max: 40, isZoomFilter: true }),
      expect.objectContaining({ type: 'measure', columnName: 'AVG(bill_depth)', min: 30, max: 40, isZoomFilter: true }),
    ]);
  });
});

describe('zoom on the axis of an aggregated measure', () => {
  const sum: Field = { ...bill, aggregation: 'sum' };
  const sumZoom = (fieldId: string, min: number, max: number): FilterConfig =>
    ({ fieldId, columnName: 'SUM(bill_length)', type: 'measure', min, max, isZoomFilter: true });
  const configsOf = (dispatch: jest.Mock) => dispatch.mock.calls
    .filter(([action]) => action.type === 'SET_FILTER_CONFIGURATION').map(([action]) => action.payload.config);

  it('filters the aggregate: the range was read off its axis', () => {
    const { result, dispatch, onClearViewport } = setup();
    act(() => result.current.handleBrushEnd({ ...brushEvent(false), xField: sum }));

    expect(actionTypes(dispatch)).toEqual(['SET_FILTER_FIELDS', 'SET_FILTER_CONFIGURATION', 'APPLY_FILTERS']);
    const [added]: Field[] = dispatch.mock.calls[0][0].payload;
    expect(added).toEqual(expect.objectContaining({ columnName: 'bill_length', type: 'measure', aggregation: 'sum' }));
    expect(configsOf(dispatch)).toEqual([sumZoom(added.id, 20, 40)]);
    expect(onClearViewport).toHaveBeenCalledWith(expect.arrayContaining(['SUM(bill_length)']));
  });

  it('narrows its own zoom filter and leaves those on the rows and on another aggregate alone', () => {
    const configs: Record<string, FilterConfig> = {
      rows: zoomConfig('rows', 0, 90),
      average: { ...sumZoom('average', 0, 90), columnName: 'AVG(bill_length)' },
      sum: sumZoom('sum', 0, 90),
    };
    const fields = Object.keys(configs).map((id) => ({ ...bill, id }));
    const { result, dispatch } = setup(fields, configs);
    act(() => result.current.handleBrushEnd({ ...brushEvent(false), xField: sum }));

    expect(actionTypes(dispatch)).toEqual(['SET_FILTER_CONFIGURATION', 'APPLY_FILTERS']);
    expect(configsOf(dispatch)).toEqual([sumZoom('sum', 20, 40)]);
  });

  it('stays on its sheet with Shift: the groups of an aggregate are those of the sheet', () => {
    const { result, dispatch } = setup([{ ...sum, id: 'sum' }], { sum: sumZoom('sum', 0, 90) });
    act(() => result.current.handleBrushEnd({ ...brushEvent(true), xField: sum }));

    expect(mockAddSessionFilterField).not.toHaveBeenCalled();
    expect(mockSetAndApplySessionFilterConfiguration).not.toHaveBeenCalled();
    expect(configsOf(dispatch)).toEqual([sumZoom('sum', 20, 40)]);
    expect(mockRecordUndoPoint).toHaveBeenCalledWith(undefined);
  });

  it('keeps a rectangle with Shift on its sheet as a whole when one side is an aggregate', () => {
    const rows: Field = { id: 'depth-axis', columnName: 'bill_depth', type: 'dimension', flavour: 'continuous', dataType: 'float' };
    const { result, dispatch } = setup();
    act(() => result.current.handleRectangleEnd({
      x: [20, 40],
      y: [20, 40],
      global: true,
      plotElement: { scale: () => ({ type: 'linear', domain: [0, 100], range: [0, 100] }) } as any,
      xField: sum,
      yField: rows,
      viewportColumns: {},
    }));

    expect(mockAddSessionFilterField).not.toHaveBeenCalled();
    expect(configsOf(dispatch).map((config) => config.type)).toEqual(['measure', 'continuous']);
    expect(actionTypes(dispatch).filter((type) => type === 'APPLY_FILTERS')).toHaveLength(1);
  });

  it('zoom-out doubles the range, which nothing clamps', () => {
    const { result, dispatch } = setup([{ ...sum, id: 'sum' }], { sum: sumZoom('sum', 40, 60) });
    act(() => result.current.handleZoomOut());

    expect(actionTypes(dispatch)).toEqual(['SET_FILTER_CONFIGURATION', 'APPLY_FILTERS']);
    expect(configsOf(dispatch)).toEqual([sumZoom('sum', 30, 70)]);
  });

  it('does nothing on an axis that holds several measures (MeasureValues)', () => {
    const { result, dispatch } = setup();
    const measureValues: Field = { ...sum, columnName: 'MeasureValues', isSynthetic: true, syntheticType: 'MeasureValues' };
    act(() => result.current.handleBrushEnd({ ...brushEvent(false), xField: measureValues }));
    expect(dispatch).not.toHaveBeenCalled();
    expect(mockRecordUndoPoint).not.toHaveBeenCalled();
  });

  it('a measure without an aggregation shows its rows, so the rows are filtered', () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleBrushEnd(brushEvent(false)));
    expect(configsOf(dispatch)).toEqual([expect.objectContaining({ type: 'continuous', columnName: 'bill_length' })]);
  });
});

describe('rectangle on a map', () => {
  const coordinate = (columnName: string): Field =>
    ({ id: `${columnName}-axis`, columnName, type: 'dimension', flavour: 'continuous', dataType: 'float' });
  const mapFields = { lonField: coordinate('lon'), latField: coordinate('lat') };
  // The equator and lat 40.98 are 0 and 45 on the map's y axis.
  const rectangle = { x: { min: 8.418, max: 12.001 }, y: { min: 0, max: 45 }, resolution: 0.05 };
  const range = (fieldId: string, columnName: string, isZoomFilter = true): FilterConfig =>
    ({ fieldId, columnName, type: 'continuous', min: 0, max: 80, isZoomFilter });

  function setupMap(sheetFields: Field[] = [], sheetConfigs: Record<string, FilterConfig> = {}, fields: MapZoomFields | null = mapFields) {
    const dispatch = jest.fn();
    const onClearViewport = jest.fn();
    const { result } = renderHook(() => useBrushZoom({
      dispatch, filterFields: sheetFields, appliedFilterConfigurations: sheetConfigs, filterMetadata: {}, onClearViewport, mapFields: fields,
    }));
    return { result, dispatch, onClearViewport };
  }
  const configsOf = (dispatch: jest.Mock) => dispatch.mock.calls
    .filter(([action]) => action.type === 'SET_FILTER_CONFIGURATION').map(([action]) => action.payload.config);

  it('adds both filters in one step: one query and one undo point', () => {
    const own = { ...coordinate('magnitude'), id: 'own' };
    const { result, dispatch, onClearViewport } = setupMap([own], { own: range('own', 'magnitude', false) });
    act(() => result.current.handleMapRectangle(rectangle));

    expect(actionTypes(dispatch)).toEqual([
      'SET_FILTER_FIELDS', 'SET_FILTER_CONFIGURATION', 'SET_FILTER_CONFIGURATION', 'APPLY_FILTERS',
    ]);
    const added: Field[] = dispatch.mock.calls[0][0].payload;
    expect(added.map((field) => field.columnName)).toEqual(['magnitude', 'lon', 'lat']);
    const configs = configsOf(dispatch);
    expect(configs).toEqual([
      expect.objectContaining({ fieldId: added[1].id, columnName: 'lon', min: 8.41, max: 12.01, isZoomFilter: true }),
      expect.objectContaining({ fieldId: added[2].id, columnName: 'lat', min: 0, isZoomFilter: true }),
    ]);
    expect(configs[1].max).toBeCloseTo(40.98, 1);
    expect(mockRecordUndoPoint).toHaveBeenCalledTimes(1);
    expect(onClearViewport).toHaveBeenCalledWith();
  });

  it('narrows the zoom it wrote before, and keeps a filter of the user', () => {
    const fields = ['lon-zoom', 'lat-zoom', 'lon-own'].map((id) => ({ ...coordinate(id.slice(0, 3)), id }));
    const { result, dispatch } = setupMap(fields, {
      'lon-own': range('lon-own', 'lon', false), 'lon-zoom': range('lon-zoom', 'lon'), 'lat-zoom': range('lat-zoom', 'lat'),
    });
    act(() => result.current.handleMapRectangle(rectangle));

    expect(actionTypes(dispatch)).toEqual(['SET_FILTER_CONFIGURATION', 'SET_FILTER_CONFIGURATION', 'APPLY_FILTERS']);
    expect(configsOf(dispatch).map((config) => config.fieldId)).toEqual(['lon-zoom', 'lat-zoom']);
  });

  it('a band along a border filters one coordinate and leaves the zoom on the other alone', () => {
    const fields = ['lon-zoom', 'lat-zoom'].map((id) => ({ ...coordinate(id.slice(0, 3)), id }));
    const { result, dispatch, onClearViewport } = setupMap(fields, {
      'lon-zoom': range('lon-zoom', 'lon'), 'lat-zoom': range('lat-zoom', 'lat'),
    });
    act(() => result.current.handleMapRectangle({ x: rectangle.x, resolution: rectangle.resolution }));

    expect(actionTypes(dispatch)).toEqual(['SET_FILTER_CONFIGURATION', 'APPLY_FILTERS']);
    expect(configsOf(dispatch)).toEqual([
      expect.objectContaining({ fieldId: 'lon-zoom', columnName: 'lon', min: 8.41, max: 12.01 }),
    ]);
    expect(mockRecordUndoPoint).toHaveBeenCalledTimes(1);
    expect(onClearViewport).toHaveBeenCalledWith();
  });

  it('a band along the left or right border filters the latitude, with Shift for all sheets', () => {
    const { result, dispatch } = setupMap();
    act(() => result.current.handleMapRectangle({ y: rectangle.y, resolution: rectangle.resolution, global: true }));

    const created: Field[] = mockAddSessionFilterField.mock.calls.map(([field]) => field);
    expect(created.map((field) => field.columnName)).toEqual(['lat']);
    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      created[0].id, expect.objectContaining({ columnName: 'lat', min: 0, isZoomFilter: true }),
    );
    expect(mockRecordUndoPoint).toHaveBeenCalledWith([{ fieldId: created[0].id, field: null, config: null }]);
    expect(actionTypes(dispatch)).toEqual(['FORCE_QUERY_REFRESH']);
  });

  it('filters a binned column by the bin starts of the dots in the rectangle', () => {
    const { result, dispatch } = setupMap([], {}, { ...mapFields, lonBinWidth: 1, latBinWidth: null });
    // The dot of the bin that starts at 8 is drawn at 8.5.
    act(() => result.current.handleMapRectangle({ ...rectangle, x: { min: 8.3, max: 8.7 } }));

    const [lon, lat] = configsOf(dispatch);
    expect(lon).toEqual(expect.objectContaining({ columnName: 'lon', min: 7.8, max: 8.2 }));
    expect(lat).toEqual(expect.objectContaining({ columnName: 'lat', min: 0 }));
  });

  it('with Shift, writes both filters for all sheets: one undo point that holds both, one query', () => {
    const { result, dispatch, onClearViewport } = setupMap();
    act(() => result.current.handleMapRectangle({ ...rectangle, global: true }));

    const created: Field[] = mockAddSessionFilterField.mock.calls.map(([field]) => field);
    expect(created.map((field) => field.columnName)).toEqual(['lon', 'lat']);
    expect(mockSetAndApplySessionFilterConfiguration.mock.calls).toEqual([
      [created[0].id, expect.objectContaining({ columnName: 'lon', min: 8.41, max: 12.01, isZoomFilter: true })],
      [created[1].id, expect.objectContaining({ columnName: 'lat', min: 0, isZoomFilter: true })],
    ]);
    expect(mockRecordUndoPoint).toHaveBeenCalledTimes(1);
    expect(mockRecordUndoPoint).toHaveBeenCalledWith([
      { fieldId: created[0].id, field: null, config: null },
      { fieldId: created[1].id, field: null, config: null },
    ]);
    expect(onClearViewport).toHaveBeenCalledWith();
    expect(actionTypes(dispatch)).toEqual(['FORCE_QUERY_REFRESH']);
  });

  it('with Shift, narrows the global zooms and drops the zooms of the sheet, which keeps its own filter', () => {
    const globals = ['lon-global', 'lat-global'].map((id) => ({ ...coordinate(id.slice(0, 3)), id }));
    mockUseDataSourceSessionFilters.mockReturnValue(sessionFilters(globals, {
      'lon-global': range('lon-global', 'lon'), 'lat-global': range('lat-global', 'lat'),
    }));
    const sheet = ['lon-zoom', 'lat-zoom', 'lon-own'].map((id) => ({ ...coordinate(id.slice(0, 3)), id }));
    const { result, dispatch } = setupMap(sheet, {
      'lon-own': range('lon-own', 'lon', false), 'lon-zoom': range('lon-zoom', 'lon'), 'lat-zoom': range('lat-zoom', 'lat'),
    });
    act(() => result.current.handleMapRectangle({ ...rectangle, global: true }));

    expect(mockAddSessionFilterField).not.toHaveBeenCalled();
    expect(mockSetAndApplySessionFilterConfiguration.mock.calls.map(([fieldId]) => fieldId)).toEqual(['lon-global', 'lat-global']);
    expect(mockRecordUndoPoint).toHaveBeenCalledWith([
      expect.objectContaining({ fieldId: 'lon-global', config: expect.objectContaining({ max: 80 }) }),
      expect.objectContaining({ fieldId: 'lat-global', config: expect.objectContaining({ max: 80 }) }),
    ]);
    expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
      { type: 'SET_FILTER_FIELDS', payload: [sheet[2]] },
      { type: 'REMOVE_FILTER_CONFIGURATION', payload: 'lon-zoom' },
      { type: 'REMOVE_FILTER_CONFIGURATION', payload: 'lat-zoom' },
    ]);
  });

  it('does nothing on a map without coordinates', () => {
    const { result, dispatch } = setupMap([], {}, null);
    act(() => result.current.handleMapRectangle(rectangle));
    expect(dispatch).not.toHaveBeenCalled();
    expect(mockRecordUndoPoint).not.toHaveBeenCalled();
  });
});
