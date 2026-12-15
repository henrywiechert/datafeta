// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { overridesReducer } from './overridesReducer';
import { initialState } from '../initialState';
import { DEFAULT_MAP_PARAMS } from '../../../types';

function withTablePage(page: number) {
  return {
    ...initialState,
    chartTypeParams: {
      ...initialState.chartTypeParams,
      table: { ...initialState.chartTypeParams.table, page },
    },
  };
}

describe('overridesReducer SET_GLOBAL_CHART_TYPE (registry-driven queryVersion)', () => {
  const at = (state: typeof initialState, payload: any) =>
    overridesReducer(state, { type: 'SET_GLOBAL_CHART_TYPE', payload } as any);

  test('does not bump queryVersion between two non-bumping types (bar -> line)', () => {
    const state = { ...initialState, globalChartType: 'bar' as const, queryVersion: 5 };
    const next = at(state, 'line');
    expect(next!.globalChartType).toBe('line');
    expect(next!.queryVersion).toBe(5);
  });

  test('bumps queryVersion when entering a bumping type (null -> cdf)', () => {
    const state = { ...initialState, globalChartType: null, queryVersion: 5 };
    const next = at(state, 'cdf');
    expect(next!.queryVersion).toBe(6);
  });

  test('bumps queryVersion when leaving a bumping type (density -> null)', () => {
    const state = { ...initialState, globalChartType: 'density' as const, queryVersion: 5 };
    const next = at(state, null);
    expect(next!.queryVersion).toBe(6);
  });

  test('bumps queryVersion exactly once between two bumping types (cdf -> pie)', () => {
    const state = { ...initialState, globalChartType: 'cdf' as const, queryVersion: 5 };
    const next = at(state, 'pie');
    expect(next!.queryVersion).toBe(6);
  });

  test('does not bump queryVersion when the value is unchanged', () => {
    const state = { ...initialState, globalChartType: 'cdf' as const, queryVersion: 5 };
    const next = at(state, 'cdf');
    expect(next!.queryVersion).toBe(5);
  });
});

describe('overridesReducer SET_TABLE_PAGE (PR 8)', () => {
  test('updates tablePage to a non-negative integer', () => {
    const next = overridesReducer(initialState, { type: 'SET_TABLE_PAGE', payload: 3 } as any);
    expect(next).not.toBeNull();
    expect(next!.chartTypeParams.table.page).toBe(3);
  });

  test('clamps negative values to 0', () => {
    const next = overridesReducer(withTablePage(2), { type: 'SET_TABLE_PAGE', payload: -5 } as any);
    expect(next!.chartTypeParams.table.page).toBe(0);
  });

  test('floors fractional values', () => {
    const next = overridesReducer(initialState, { type: 'SET_TABLE_PAGE', payload: 2.7 } as any);
    expect(next!.chartTypeParams.table.page).toBe(2);
  });

  test('returns the same reference when the page is unchanged (no re-render churn)', () => {
    const state = withTablePage(4);
    const next = overridesReducer(state, { type: 'SET_TABLE_PAGE', payload: 4 } as any);
    expect(next).toBe(state);
  });

  test('does not bump queryVersion (pager is a render-only concern)', () => {
    const state = { ...initialState, queryVersion: 7 };
    const next = overridesReducer(state, { type: 'SET_TABLE_PAGE', payload: 1 } as any);
    expect(next!.queryVersion).toBe(7);
  });
});

describe('overridesReducer SET_GLOBAL_CHART_TYPE (line style re-query)', () => {
  const field = (overrides: Record<string, unknown>) => ({
    id: String(overrides.columnName),
    dataType: 'string',
    ...overrides,
  }) as any;
  const lineAxes = {
    xAxisFields: [field({ columnName: 'day', type: 'dimension', flavour: 'continuous' })],
    yAxisFields: [field({ columnName: 'sales', type: 'measure', flavour: 'continuous', aggregation: 'sum' })],
  };
  const lineStyleField = field({ columnName: 'channel', type: 'dimension', flavour: 'discrete' });
  const at = (state: typeof initialState, payload: any) =>
    overridesReducer(state, { type: 'SET_GLOBAL_CHART_TYPE', payload } as any);

  test('re-queries when an assigned line style field stops applying (line -> bar)', () => {
    const state = { ...initialState, ...lineAxes, lineStyleField, globalChartType: 'line' as const, queryVersion: 5 };
    expect(at(state, 'bar')!.queryVersion).toBe(6);
  });

  test('re-queries when it starts applying again (bar -> auto-detected line)', () => {
    const state = { ...initialState, ...lineAxes, lineStyleField, globalChartType: 'bar' as const, queryVersion: 5 };
    expect(at(state, null)!.queryVersion).toBe(6);
  });

  test('does not re-query when the line style stays active (auto line -> line)', () => {
    const state = { ...initialState, ...lineAxes, lineStyleField, globalChartType: null, queryVersion: 5 };
    expect(at(state, 'line')!.queryVersion).toBe(5);
  });

  test('does not re-query without a line style field', () => {
    const state = { ...initialState, ...lineAxes, globalChartType: 'line' as const, queryVersion: 5 };
    expect(at(state, 'bar')!.queryVersion).toBe(5);
  });
});

describe('overridesReducer UPDATE_MAP_PARAMS', () => {
  const update = (payload: any) =>
    overridesReducer({ ...initialState, queryVersion: 3 }, { type: 'UPDATE_MAP_PARAMS', payload });

  test('a binning change re-runs the query', () => {
    const next = update({ binning: 'points' })!;
    expect(next.chartTypeParams.map).toEqual({ ...DEFAULT_MAP_PARAMS, binning: 'points' });
    expect(next.queryVersion).toBe(4);
    expect(update({ binWidth: 0.5 })!.queryVersion).toBe(4);
  });

  test('a basemap change redraws without re-running the query', () => {
    const next = update({ basemap: 'outlines' })!;
    expect(next.chartTypeParams.map.basemap).toBe('outlines');
    expect(next.queryVersion).toBe(3);
  });

  test('a region field or level change redraws without re-running the query', () => {
    const field = update({ regionField: 'country' })!;
    expect(field.chartTypeParams.map.regionField).toBe('country');
    expect(field.queryVersion).toBe(3);
    const level = update({ regionLevel: 'admin1' })!;
    expect(level.chartTypeParams.map.regionLevel).toBe('admin1');
    expect(level.queryVersion).toBe(3);
  });

  test('an unchanged value leaves the state alone', () => {
    const state = { ...initialState, queryVersion: 3 };
    expect(overridesReducer(state, { type: 'UPDATE_MAP_PARAMS', payload: { binning: 'auto' } })).toBe(state);
  });

  test('entering or leaving the map re-runs the query (its bins come and go)', () => {
    const enter = overridesReducer(
      { ...initialState, globalChartType: 'scatter', queryVersion: 3 },
      { type: 'SET_GLOBAL_CHART_TYPE', payload: 'map' },
    )!;
    expect(enter.queryVersion).toBe(4);
  });
});
