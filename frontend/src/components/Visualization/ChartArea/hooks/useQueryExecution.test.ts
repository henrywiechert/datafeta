// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useReducer } from 'react';
import { act, renderHook } from '@testing-library/react';
import type { Field } from '../../../../types';
import { initialState } from '../../../../contexts/VisualizationContext/initialState';
import { visualizationReducer } from '../../../../contexts/VisualizationContext/reducers';
import type { VisualizationState } from '../../../../contexts/VisualizationContext/types';
import { useVisualizationContext } from '../../../../contexts/VisualizationContext';
import { ENCODING_FIELDS } from '../../../../utils/encodingFields';
import { generateSyntheticFields } from '../../../../utils/syntheticFields';
import { useQueryExecution } from './useQueryExecution';

const mockExecuteQuery = jest.fn();
const mockQueryInProgressRef = { current: false };
const mockBuilt: { queryDescription: object | null; overlaysNeedAllRows: boolean } = {
  queryDescription: null, overlaysNeedAllRows: false,
};
const mockDataSource: { availableFields: Field[] } = { availableFields: [] };

jest.mock('../../../../contexts/VisualizationContext', () => ({ useVisualizationContext: jest.fn() }));
jest.mock('../../../../contexts/ConnectionContext', () => ({ useConnection: () => ({ connectionDetails: null }) }));
jest.mock('../../../../contexts/DataSourceContext', () => ({ useDataSource: () => ({ dataSource: mockDataSource }) }));
jest.mock('../../../../hooks/useBoundSheet', () => ({ useBoundSheet: () => ({ sheetId: null }) }));
const mockDuckdbService = { isReady: true, isInitializing: false, initialize: jest.fn(() => Promise.resolve()) };
jest.mock('../../../../services/duckdbService', () => ({
  get duckdbService() { return mockDuckdbService; },
}));
jest.mock('./useQueryBuilder', () => ({
  useQueryBuilder: () => ({
    ...mockBuilt, optimizationHints: null, viewSpec: null, queryPending: false, mapRegionKey: '',
  }),
}));
jest.mock('./useQueryExecutor', () => ({
  useQueryExecutor: () => ({
    executeQuery: mockExecuteQuery, lastQueryDecision: null, queryInProgressRef: mockQueryInProgressRef,
  }),
}));

const measure = (id: string): Field => ({
  id, columnName: id, type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum',
});
const measures = [measure('a'), measure('b'), measure('c')];
const [measureNames, measureValues] = generateSyntheticFields(measures);
const channels = {
  ...Object.fromEntries(ENCODING_FIELDS.map((entry) => [entry.channel, { field: null }])),
  label: { fields: [] },
  tooltip: { fields: [] },
} as any;

function setup(overrides: Partial<VisualizationState> = {}) {
  return renderHook(() => {
    const [state, dispatch] = useReducer(visualizationReducer, { ...initialState, ...overrides });
    (useVisualizationContext as jest.Mock).mockReturnValue({
      state, dispatch, startOperation: jest.fn(), completeOperation: jest.fn(),
    });
    useQueryExecution({
      selectedTable: 't',
      selectedDatabase: null,
      xAxisFields: state.xAxisFields,
      yAxisFields: state.yAxisFields,
      channels,
      filterConfigurations: state.filterConfigurations,
    });
    return { dispatch, members: state.measureGroup.members.map((m) => m.columnName) };
  }).result;
}

describe('useQueryExecution: filling the measure group', () => {
  beforeEach(() => {
    mockExecuteQuery.mockReset();
    mockDataSource.availableFields = measures;
  });

  const group = (members: Field[]) => ({ ...initialState.measureGroup, members });

  it('fills an empty group with all measures when MeasureValues is dropped', () => {
    const result = setup();
    act(() => result.current.dispatch({ type: 'SET_X_AXIS_FIELDS', payload: [measureValues] }));
    expect(result.current.members).toEqual(['a', 'b', 'c']);
  });

  it('leaves the group empty after Clear, also on later queries', () => {
    const result = setup({ measureGroup: group(measures.slice(0, 2)) });
    act(() => result.current.dispatch({ type: 'SET_Y_AXIS_FIELDS', payload: [measureNames] }));
    act(() => result.current.dispatch({ type: 'SET_X_AXIS_FIELDS', payload: [measureValues] }));
    act(() => result.current.dispatch({ type: 'CLEAR_MEASURE_GROUP' }));
    expect(result.current.members).toEqual([]);
    expect(mockExecuteQuery).toHaveBeenLastCalledWith(null, true, []);

    act(() => result.current.dispatch({ type: 'FORCE_QUERY_REFRESH' }));
    act(() => result.current.dispatch({ type: 'SWAP_AXIS_FIELDS' }));
    expect(result.current.members).toEqual([]);
  });

  it('leaves the group empty after its last member is removed', () => {
    const result = setup({ xAxisFields: [measureValues], measureGroup: group([measures[0]]) });
    act(() => result.current.dispatch({ type: 'REMOVE_MEASURE_GROUP_MEMBERS', payload: ['a'] }));
    expect(result.current.members).toEqual([]);
  });

  it('keeps a cleared group empty when the sheet is opened again', () => {
    const result = setup({ xAxisFields: [measureValues] });
    act(() => result.current.dispatch({ type: 'FORCE_QUERY_REFRESH' }));
    expect(result.current.members).toEqual([]);
  });

  it('keeps a cleared group empty when undo puts MeasureValues back', () => {
    const result = setup();
    act(() => result.current.dispatch({
      type: 'RESTORE_UNDOABLE_STATE',
      payload: { xAxisFields: [measureValues], measureGroup: group([]) },
    }));
    expect(mockExecuteQuery).toHaveBeenLastCalledWith(null, true, []);
    expect(result.current.members).toEqual([]);
  });

  it('fills a cleared group when MeasureValues is dropped again, with MeasureNames still placed', () => {
    const result = setup({
      xAxisFields: [measureValues], yAxisFields: [measureNames], measureGroup: group([measures[0]]),
    });
    act(() => result.current.dispatch({ type: 'CLEAR_MEASURE_GROUP' }));
    act(() => result.current.dispatch({ type: 'SET_X_AXIS_FIELDS', payload: [] }));
    expect(result.current.members).toEqual([]);
    act(() => result.current.dispatch({ type: 'SET_X_AXIS_FIELDS', payload: [measureValues] }));
    expect(result.current.members).toEqual(['a', 'b', 'c']);
  });
});

describe('useQueryExecution: starting DuckDB WASM', () => {
  const settings = (forceRemote: boolean) => ({ ...initialState.optimizationSettings, forceRemote });

  function mount(forceRemote: boolean) {
    return renderHook(
      (props: { forceRemote: boolean }) => {
        const [state, dispatch] = useReducer(visualizationReducer, initialState);
        (useVisualizationContext as jest.Mock).mockReturnValue({
          state, dispatch, startOperation: jest.fn(), completeOperation: jest.fn(),
        });
        useQueryExecution({
          selectedTable: 't',
          selectedDatabase: null,
          xAxisFields: state.xAxisFields,
          yAxisFields: state.yAxisFields,
          channels,
          filterConfigurations: state.filterConfigurations,
          optimizationSettings: settings(props.forceRemote),
        });
      },
      { initialProps: { forceRemote } },
    );
  }

  beforeEach(() => {
    mockDuckdbService.isReady = false;
    mockDuckdbService.initialize.mockClear();
  });
  afterEach(() => {
    mockDuckdbService.isReady = true;
  });

  it('does not start it while every query goes to the backend', () => {
    mount(true);
    expect(mockDuckdbService.initialize).not.toHaveBeenCalled();
  });

  it('starts it when the sheet is in local mode', () => {
    mount(false);
    expect(mockDuckdbService.initialize).toHaveBeenCalledTimes(1);
  });

  it('starts it when the sheet is switched to local mode', () => {
    const { rerender } = mount(true);
    rerender({ forceRemote: false });
    expect(mockDuckdbService.initialize).toHaveBeenCalledTimes(1);
  });
});

describe('useQueryExecution: overlays that need all rows', () => {
  const settle = (result: ReturnType<typeof setup>, overlaysNeedAllRows: boolean) => {
    mockBuilt.overlaysNeedAllRows = overlaysNeedAllRows;
    // Any state change renders the hook again; this one does not bump queryVersion.
    act(() => result.current.dispatch({ type: 'SET_INDEPENDENT_DOMAIN', payload: { axis: 'x', independent: overlaysNeedAllRows } }));
  };

  beforeEach(() => {
    mockExecuteQuery.mockReset();
    mockBuilt.queryDescription = {};
  });
  afterEach(() => {
    mockBuilt.queryDescription = null;
    mockBuilt.overlaysNeedAllRows = false;
  });

  it('runs the query again once when they are needed, and once when they are not any more', () => {
    const result = setup();
    settle(result, true);
    expect(mockExecuteQuery).toHaveBeenCalledTimes(1);
    act(() => result.current.dispatch({ type: 'SET_INDEPENDENT_DOMAIN', payload: { axis: 'y', independent: true } }));
    expect(mockExecuteQuery).toHaveBeenCalledTimes(1);
    settle(result, false);
    expect(mockExecuteQuery).toHaveBeenCalledTimes(2);
  });

  it('runs one query when the fields change with them', () => {
    const result = setup();
    mockBuilt.overlaysNeedAllRows = true;
    act(() => result.current.dispatch({ type: 'SET_X_AXIS_FIELDS', payload: [measures[0]] }));
    expect(mockExecuteQuery).toHaveBeenCalledTimes(1);
  });

  it('does not query on its own when a sheet with such an overlay is opened', () => {
    mockBuilt.overlaysNeedAllRows = true;
    setup();
    expect(mockExecuteQuery).not.toHaveBeenCalled();
  });
});
