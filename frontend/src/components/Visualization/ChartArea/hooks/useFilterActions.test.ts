// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { renderHook, act } from '@testing-library/react';
import { useFilterActions } from './useFilterActions';
import type { Field } from '../../../../types';

const mockUseVisualizationContext = jest.fn();
const mockAddFieldAsDiscreteFilter = jest.fn();
const mockUpdateExistingDiscreteFilter = jest.fn();
const mockRecordUndoPoint = jest.fn();
const mockAddSessionFilterField = jest.fn();
const mockSetAndApplySessionFilterConfiguration = jest.fn();
const mockUseDataSourceSessionFilters = jest.fn();

jest.mock('../../../../contexts/VisualizationContext', () => ({
  useVisualizationContext: () => mockUseVisualizationContext(),
}));

jest.mock('../../../../contexts/DataSourceContext', () => ({
  useDataSourceSessionFilters: () => mockUseDataSourceSessionFilters(),
}));

// Stable identity across renders, as the real hook guarantees.
jest.mock('../../../../hooks/useRecordUndoPoint', () => ({
  useRecordUndoPoint: () => mockRecordUndoPoint,
}));

jest.mock('../../../../utils/filterActions', () => ({
  findDiscreteFilterFor: jest.requireActual('../../../../utils/filterActions').findDiscreteFilterFor,
  findRangeFilterFor: jest.requireActual('../../../../utils/filterActions').findRangeFilterFor,
  buildRangeFilterConfig: jest.requireActual('../../../../utils/filterActions').buildRangeFilterConfig,
  addFieldAsDiscreteFilter: (...args: any[]) => mockAddFieldAsDiscreteFilter(...args),
  updateExistingDiscreteFilter: (...args: any[]) => mockUpdateExistingDiscreteFilter(...args),
}));

const emptySessionFilters = () => ({
  sessionFilterFields: [] as Field[],
  sessionFilterConfigurations: {},
  sessionAppliedFilterConfigurations: {},
  addSessionFilterField: mockAddSessionFilterField,
  setAndApplySessionFilterConfiguration: mockSetAndApplySessionFilterConfiguration,
});

beforeEach(() => {
  mockUseDataSourceSessionFilters.mockReturnValue(emptySessionFilters());
});

const makeField = (columnName: string, overrides?: Partial<Field>): Field => ({
  id: `${columnName}-id`,
  columnName,
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
  ...overrides,
});

describe('useFilterActions discrete legend bridge', () => {
  const dispatch = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('updates an existing discrete color filter for keep actions', () => {
    const colorField = makeField('species');
    const existingFilterField = makeField('species', {
      id: 'filter-species',
      dateTimePart: 'month',
      dateTimeMode: 'distinct',
    });

    mockUseVisualizationContext.mockReturnValue({
      dispatch,
      state: {
        colorField,
        shapeField: null,
        filterFields: [existingFilterField],
        filterConfigurations: {
          [existingFilterField.id]: {
            fieldId: existingFilterField.id,
            columnName: existingFilterField.columnName,
            type: 'discrete',
            selectedValues: ['Adelie'],
          },
        },
        queryResult: null,
      },
    });

    const { result } = renderHook(() => useFilterActions({ grid: null }));

    act(() => {
      result.current.handleLegendFilterAction('keep', ['Gentoo'], ['Adelie', 'Gentoo']);
    });

    expect(mockRecordUndoPoint).toHaveBeenCalled();
    expect(mockUpdateExistingDiscreteFilter).toHaveBeenCalledWith(
      'filter-species',
      'species',
      ['Gentoo'],
      dispatch,
      'month',
      'distinct',
    );
    expect(mockAddFieldAsDiscreteFilter).not.toHaveBeenCalled();
  });

  it('creates a new discrete shape filter for exclude actions using the complement set', () => {
    const shapeField = makeField('category');
    const filterFields = [makeField('other_filter')];

    mockUseVisualizationContext.mockReturnValue({
      dispatch,
      state: {
        colorField: null,
        shapeField,
        filterFields,
        filterConfigurations: {},
        queryResult: null,
      },
    });

    const { result } = renderHook(() => useFilterActions({ grid: null }));

    act(() => {
      result.current.handleShapeLegendFilterAction('exclude', ['B'], ['A', 'B', 'C']);
    });

    expect(mockRecordUndoPoint).toHaveBeenCalled();
    expect(mockAddFieldAsDiscreteFilter).toHaveBeenCalledWith(
      shapeField,
      ['A', 'C'],
      filterFields,
      dispatch,
    );
    expect(mockUpdateExistingDiscreteFilter).not.toHaveBeenCalled();
  });

  it('creates a new discrete size filter for exclude actions using the complement set', () => {
    const sizeField = makeField('region');

    mockUseVisualizationContext.mockReturnValue({
      dispatch,
      state: {
        colorField: null,
        shapeField: null,
        sizeField,
        filterFields: [],
        filterConfigurations: {},
        queryResult: null,
      },
    });

    const { result } = renderHook(() => useFilterActions({ grid: null }));

    act(() => {
      result.current.handleSizeLegendFilterAction('exclude', ['East'], ['East', 'West', null]);
    });

    expect(mockAddFieldAsDiscreteFilter).toHaveBeenCalledWith(sizeField, ['West', null], [], dispatch);
  });

  it('does nothing when the relevant legend field is not configured', () => {
    mockUseVisualizationContext.mockReturnValue({
      dispatch,
      state: {
        colorField: null,
        shapeField: null,
        filterFields: [],
        filterConfigurations: {},
        queryResult: null,
      },
    });

    const { result } = renderHook(() => useFilterActions({ grid: null }));

    act(() => {
      result.current.handleLegendFilterAction('keep', ['A'], ['A', 'B']);
      result.current.handleShapeLegendFilterAction('exclude', ['B'], ['A', 'B']);
    });

    expect(mockRecordUndoPoint).not.toHaveBeenCalled();
    expect(mockAddFieldAsDiscreteFilter).not.toHaveBeenCalled();
    expect(mockUpdateExistingDiscreteFilter).not.toHaveBeenCalled();
  });
});

describe('useFilterActions tooltip grid injection', () => {
  const dispatch = jest.fn();

  const grid = {
    layout: { rows: 1, columns: 1 },
    cells: [
      {
        id: 'cell-0',
        content: { kind: 'plot', options: { __customTooltip: { enabled: true } } },
      },
    ],
  } as any;

  const stateWith = (selectedValues: string[]) => ({
    dispatch,
    state: {
      colorField: null,
      shapeField: null,
      filterFields: [],
      filterConfigurations: {
        'filter-a': { fieldId: 'filter-a', columnName: 'a', type: 'discrete', selectedValues },
      },
      queryResult: null,
    },
  });

  beforeEach(() => jest.clearAllMocks());

  it('keeps the grid identity when draft filter configurations change', () => {
    mockUseVisualizationContext.mockReturnValue(stateWith(['a']));

    const { result, rerender } = renderHook(() => useFilterActions({ grid }));
    const injectedGrid = result.current.gridWithTooltipAction;
    expect(injectedGrid).not.toBe(grid);

    mockUseVisualizationContext.mockReturnValue(stateWith(['a', 'b']));
    rerender();

    // A fresh grid reference here would rebuild every cell's plot options and make
    // Observable Plot redraw the SVG on each filter checkbox click.
    expect(result.current.gridWithTooltipAction).toBe(injectedGrid);
  });
});
describe('useFilterActions tooltip bridge with several datetime parts of one column', () => {
  const dispatch = jest.fn();

  const datetimePart = (id: string, part: 'month' | 'weekday') =>
    makeField('reviewed_at', { id, dataType: 'datetime', dateTimePart: part, dateTimeMode: 'distinct' });

  const discreteConfig = (field: Field, selectedValues: number[]) => ({
    fieldId: field.id,
    columnName: field.columnName,
    type: 'discrete',
    selectedValues,
    dateTimePart: field.dateTimePart,
    dateTimeMode: field.dateTimeMode,
  });

  beforeEach(() => jest.clearAllMocks());

  it('adds a weekday filter instead of overwriting the month filter of the same column', () => {
    const monthFilter = datetimePart('filter-month', 'month');
    const weekdayAxis = datetimePart('axis-weekday', 'weekday');
    const grid = {
      layout: { rows: 1, columns: 1 },
      cells: [{ id: 'c', content: { kind: 'plot', options: { __customTooltip: { enabled: true } } } }],
    } as any;

    mockUseVisualizationContext.mockReturnValue({
      dispatch,
      state: {
        colorField: null,
        shapeField: null,
        filterFields: [monthFilter],
        filterConfigurations: { [monthFilter.id]: discreteConfig(monthFilter, [10]) },
        queryResult: null,
      },
    });
    const { result } = renderHook(() => useFilterActions({ grid }));
    const { onFilterAction } = (result.current.gridWithTooltipAction as any).cells[0].content.options.__customTooltip;

    act(() => {
      onFilterAction('keep', { label: 'weekday', value: 3, rawValue: 3, sourceField: weekdayAxis });
    });

    expect(mockUpdateExistingDiscreteFilter).not.toHaveBeenCalled();
    expect(mockAddFieldAsDiscreteFilter).toHaveBeenCalledWith(
      weekdayAxis,
      [3],
      [monthFilter],
      dispatch,
    );
  });

  it('updates the filter whose datetime part matches the tooltip field', () => {
    const monthFilter = datetimePart('filter-month', 'month');
    const weekdayFilter = datetimePart('filter-weekday', 'weekday');
    const grid = {
      layout: { rows: 1, columns: 1 },
      cells: [{ id: 'c', content: { kind: 'plot', options: { __customTooltip: { enabled: true } } } }],
    } as any;

    mockUseVisualizationContext.mockReturnValue({
      dispatch,
      state: {
        colorField: null,
        shapeField: null,
        filterFields: [monthFilter, weekdayFilter],
        filterConfigurations: {
          [monthFilter.id]: discreteConfig(monthFilter, [10]),
          [weekdayFilter.id]: discreteConfig(weekdayFilter, [1, 2]),
        },
        queryResult: null,
      },
    });
    const { result } = renderHook(() => useFilterActions({ grid }));
    const { onFilterAction } = (result.current.gridWithTooltipAction as any).cells[0].content.options.__customTooltip;

    act(() => {
      onFilterAction('keep', {
        label: 'weekday',
        value: 3,
        rawValue: 3,
        sourceField: datetimePart('axis-weekday', 'weekday'),
      });
    });

    expect(mockAddFieldAsDiscreteFilter).not.toHaveBeenCalled();
    expect(mockUpdateExistingDiscreteFilter).toHaveBeenCalledWith(
      'filter-weekday',
      'reviewed_at',
      [3],
      dispatch,
      'weekday',
      'distinct',
    );
  });
});

describe('useFilterActions tooltip session scope', () => {
  const dispatch = jest.fn();
  const grid = {
    layout: { rows: 1, columns: 1 },
    cells: [{ id: 'c', content: { kind: 'plot', options: { __customTooltip: { enabled: true } } } }],
  } as any;

  const species = makeField('species');
  const sheetState = (filterFields: Field[] = [], filterConfigurations: Record<string, any> = {}, queryResult: any = null) => ({
    dispatch,
    state: {
      colorField: null,
      shapeField: null,
      filterFields,
      filterConfigurations,
      queryResult,
    },
  });

  const onFilterAction = () => {
    const { result } = renderHook(() => useFilterActions({ grid }));
    return (result.current.gridWithTooltipAction as any).cells[0].content.options.__customTooltip.onFilterAction as (
      action: string,
      field: any,
      scope?: string,
    ) => void;
  };

  beforeEach(() => jest.clearAllMocks());

  it('creates a session filter for keep and records that the filter was new', () => {
    mockUseVisualizationContext.mockReturnValue(sheetState());

    const action = onFilterAction();
    act(() => {
      action('keep', { label: 'Species', value: 'Adelie', rawValue: 'Adelie', sourceField: species }, 'session');
    });

    expect(mockAddFieldAsDiscreteFilter).not.toHaveBeenCalled();
    expect(mockAddSessionFilterField).toHaveBeenCalledTimes(1);
    const created = mockAddSessionFilterField.mock.calls[0][0];
    expect(mockRecordUndoPoint).toHaveBeenCalledWith({
      fieldId: created.id,
      field: null,
      config: null,
    });
    expect(created.columnName).toBe('species');
    expect(created.flavour).toBe('discrete');
    expect(created.id).not.toBe(species.id);
    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      created.id,
      expect.objectContaining({
        fieldId: created.id,
        columnName: 'species',
        type: 'discrete',
        selectedValues: ['Adelie'],
        matchMode: 'selection',
        scope: 'session',
      }),
    );
    expect(mockSetAndApplySessionFilterConfiguration.mock.calls[0][1].excludedValues).toBeUndefined();
  });

  it('updates an existing session filter and removes the sheet filter on the same column', () => {
    const sessionField = makeField('species', { id: 'session-species' });
    const sheetField = makeField('species', { id: 'sheet-species' });
    mockUseDataSourceSessionFilters.mockReturnValue({
      ...emptySessionFilters(),
      sessionFilterFields: [sessionField],
      sessionFilterConfigurations: {
        [sessionField.id]: {
          fieldId: sessionField.id,
          columnName: 'species',
          type: 'discrete',
          selectedValues: ['Chinstrap'],
          excludedValues: ['Gentoo'],
          scope: 'session',
        },
      },
    });
    mockUseVisualizationContext.mockReturnValue(sheetState(
      [sheetField],
      {
        [sheetField.id]: {
          fieldId: sheetField.id,
          columnName: 'species',
          type: 'discrete',
          selectedValues: ['Adelie'],
        },
      },
    ));

    const action = onFilterAction();
    act(() => {
      action('keep', { label: 'Species', value: 'Adelie', rawValue: 'Adelie', sourceField: species }, 'session');
    });

    expect(mockAddSessionFilterField).not.toHaveBeenCalled();
    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      'session-species',
      expect.objectContaining({ selectedValues: ['Adelie'], scope: 'session' }),
    );
    expect(mockSetAndApplySessionFilterConfiguration.mock.calls[0][1].excludedValues).toBeUndefined();
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_FILTER_FIELDS', payload: [] });
    expect(dispatch).toHaveBeenCalledWith({ type: 'REMOVE_FILTER_CONFIGURATION', payload: 'sheet-species' });
    expect(mockRecordUndoPoint).toHaveBeenCalledWith(expect.objectContaining({
      fieldId: 'session-species',
      config: expect.objectContaining({ selectedValues: ['Chinstrap'], excludedValues: ['Gentoo'] }),
    }));
  });

  it('excludes one value on a new session filter', () => {
    mockUseVisualizationContext.mockReturnValue(sheetState());

    const action = onFilterAction();
    act(() => {
      action('exclude', { label: 'Species', value: 'Adelie', rawValue: 'Adelie', sourceField: species }, 'session');
    });

    const created = mockAddSessionFilterField.mock.calls[0][0];
    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      created.id,
      expect.objectContaining({
        selectedValues: [],
        excludedValues: ['Adelie'],
        scope: 'session',
      }),
    );
  });

  it('drops an excluded value from an existing session selection and remembers the exclusion', () => {
    const sessionField = makeField('species', { id: 'session-species' });
    mockUseDataSourceSessionFilters.mockReturnValue({
      ...emptySessionFilters(),
      sessionFilterFields: [sessionField],
      sessionFilterConfigurations: {
        [sessionField.id]: {
          fieldId: sessionField.id,
          columnName: 'species',
          type: 'discrete',
          selectedValues: ['Adelie', 'Gentoo'],
          scope: 'session',
        },
      },
    });
    mockUseVisualizationContext.mockReturnValue(sheetState());

    const action = onFilterAction();
    act(() => {
      action('exclude', { label: 'Species', value: 'Adelie', rawValue: 'Adelie', sourceField: species }, 'session');
    });

    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      'session-species',
      expect.objectContaining({
        selectedValues: ['Gentoo'],
        excludedValues: ['Adelie'],
      }),
    );
  });

  it('writes the chart result values for filter-visible', () => {
    mockUseVisualizationContext.mockReturnValue(sheetState([], {}, {
      rows: [{ species: 'Adelie' }, { species: 'Gentoo' }, { species: 'Adelie' }],
    }));

    const action = onFilterAction();
    act(() => {
      action('filter-visible', { label: 'Species', value: 'Adelie', rawValue: 'Adelie', sourceField: species }, 'session');
    });

    const created = mockAddSessionFilterField.mock.calls[0][0];
    expect(mockSetAndApplySessionFilterConfiguration.mock.calls[0][1]).toEqual(expect.objectContaining({
      fieldId: created.id,
      selectedValues: ['Adelie', 'Gentoo'],
    }));
    expect(mockSetAndApplySessionFilterConfiguration.mock.calls[0][1].excludedValues).toBeUndefined();
  });

  it('keeps the grid identity when the session filter list changes', () => {
    mockUseVisualizationContext.mockReturnValue(sheetState());
    const { result, rerender } = renderHook(() => useFilterActions({ grid }));
    const injected = result.current.gridWithTooltipAction;

    mockUseDataSourceSessionFilters.mockReturnValue({
      ...emptySessionFilters(),
      sessionFilterFields: [makeField('species', { id: 'session-species' })],
    });
    rerender();

    expect(result.current.gridWithTooltipAction).toBe(injected);
  });
});

describe('useFilterActions tooltip range actions', () => {
  const dispatch = jest.fn();
  const grid = {
    layout: { rows: 1, columns: 1 },
    cells: [{ id: 'c', content: { kind: 'plot', options: { __customTooltip: { enabled: true } } } }],
  } as any;

  const rnti = makeField('rnti', { flavour: 'continuous', dataType: 'integer' });
  const revenueSum = makeField('revenue', {
    type: 'measure',
    aggregation: 'sum',
    flavour: 'continuous',
    dataType: 'float',
  });
  const row = (sourceField: Field, rawValue: any) => ({ label: sourceField.columnName, value: rawValue, rawValue, sourceField });

  const sheetState = (filterFields: Field[] = [], filterConfigurations: Record<string, any> = {}) => ({
    dispatch,
    state: { colorField: null, shapeField: null, filterFields, filterConfigurations, queryResult: null },
  });

  const onFilterAction = () => {
    const { result } = renderHook(() => useFilterActions({ grid }));
    return (result.current.gridWithTooltipAction as any).cells[0].content.options.__customTooltip.onFilterAction as (
      action: string,
      field: any,
      scope?: string,
    ) => void;
  };

  const dispatched = (type: string) => dispatch.mock.calls.map(([a]) => a).filter((a) => a.type === type);

  beforeEach(() => jest.clearAllMocks());

  it('adds a continuous sheet filter with an open lower bound for lte', () => {
    mockUseVisualizationContext.mockReturnValue(sheetState());

    const action = onFilterAction();
    act(() => action('lte', row(rnti, 42)));

    expect(mockRecordUndoPoint).toHaveBeenCalledWith();
    const [fieldsAction] = dispatched('SET_FILTER_FIELDS');
    const created = fieldsAction.payload[0];
    expect(created).toEqual(expect.objectContaining({ columnName: 'rnti', flavour: 'continuous' }));
    expect(created.id).not.toBe(rnti.id);
    expect(dispatched('SET_FILTER_CONFIGURATION')[0].payload).toEqual({
      fieldId: created.id,
      config: { fieldId: created.id, columnName: 'rnti', type: 'continuous', min: null, max: 42 },
    });
    expect(dispatched('APPLY_FILTERS')).toHaveLength(1);
    expect(mockAddFieldAsDiscreteFilter).not.toHaveBeenCalled();
  });

  it('moves only the lower bound of an existing range filter for gte', () => {
    const existing = makeField('rnti', { id: 'filter-rnti', flavour: 'continuous' });
    mockUseVisualizationContext.mockReturnValue(sheetState([existing], {
      [existing.id]: {
        fieldId: existing.id,
        columnName: 'rnti',
        type: 'continuous',
        min: 10,
        max: 100,
        includeNulls: true,
      },
    }));

    const action = onFilterAction();
    act(() => action('gte', row(rnti, 42)));

    expect(dispatched('SET_FILTER_FIELDS')).toHaveLength(0);
    expect(dispatched('SET_FILTER_CONFIGURATION')[0].payload.config).toEqual(expect.objectContaining({
      fieldId: 'filter-rnti',
      min: 42,
      max: 100,
      includeNulls: true,
    }));
  });

  it('writes a measure filter on the alias for an aggregated measure', () => {
    mockUseVisualizationContext.mockReturnValue(sheetState());

    const action = onFilterAction();
    act(() => action('eq', row(revenueSum, 1234.5)));

    const created = dispatched('SET_FILTER_FIELDS')[0].payload[0];
    expect(dispatched('SET_FILTER_CONFIGURATION')[0].payload.config).toEqual({
      fieldId: created.id,
      columnName: 'SUM(revenue)',
      type: 'measure',
      min: 1234.5,
      max: 1234.5,
    });
  });

  it('ignores a row whose value is not a number', () => {
    mockUseVisualizationContext.mockReturnValue(sheetState());

    const action = onFilterAction();
    act(() => action('lte', row(rnti, '18446744073709551615')));

    expect(dispatch).not.toHaveBeenCalled();
    expect(mockRecordUndoPoint).not.toHaveBeenCalled();
  });

  it('creates a session range filter and re-queries when the sheet has none on the column', () => {
    mockUseVisualizationContext.mockReturnValue(sheetState());

    const action = onFilterAction();
    act(() => action('gte', row(rnti, 42), 'session'));

    const created = mockAddSessionFilterField.mock.calls[0][0];
    expect(created).toEqual(expect.objectContaining({ columnName: 'rnti', flavour: 'continuous' }));
    expect(mockRecordUndoPoint).toHaveBeenCalledWith({ fieldId: created.id, field: null, config: null });
    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(created.id, {
      fieldId: created.id,
      columnName: 'rnti',
      type: 'continuous',
      min: 42,
      max: null,
      scope: 'session',
    });
    expect(dispatch).toHaveBeenCalledWith({ type: 'FORCE_QUERY_REFRESH' });
  });

  it('updates the session range filter and removes the sheet one on the same column', () => {
    const sessionField = makeField('rnti', { id: 'session-rnti', flavour: 'continuous' });
    const sheetField = makeField('rnti', { id: 'sheet-rnti', flavour: 'continuous' });
    mockUseDataSourceSessionFilters.mockReturnValue({
      ...emptySessionFilters(),
      sessionFilterFields: [sessionField],
      sessionFilterConfigurations: {
        [sessionField.id]: { fieldId: sessionField.id, columnName: 'rnti', type: 'continuous', min: 0, max: 100, scope: 'session' },
      },
    });
    mockUseVisualizationContext.mockReturnValue(sheetState([sheetField], {
      [sheetField.id]: { fieldId: sheetField.id, columnName: 'rnti', type: 'continuous', min: 20, max: 50 },
    }));

    const action = onFilterAction();
    act(() => action('lte', row(rnti, 42), 'session'));

    expect(mockAddSessionFilterField).not.toHaveBeenCalled();
    expect(mockSetAndApplySessionFilterConfiguration).toHaveBeenCalledWith(
      'session-rnti',
      expect.objectContaining({ min: 0, max: 42, scope: 'session' }),
    );
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_FILTER_FIELDS', payload: [] });
    expect(dispatch).toHaveBeenCalledWith({ type: 'REMOVE_FILTER_CONFIGURATION', payload: 'sheet-rnti' });
    expect(dispatch).not.toHaveBeenCalledWith({ type: 'FORCE_QUERY_REFRESH' });
  });
});
