// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { renderHook } from '@testing-library/react';
import { useSessionFilterRefresh } from './useSessionFilterRefresh';
import { useDataSource } from '../contexts/DataSourceContext';
import { useVisualizationContext } from '../contexts/VisualizationContext';
import { FilterConfig, FilterMetadata } from '../types';

jest.mock('../contexts/DataSourceContext', () => ({ useDataSource: jest.fn() }));
jest.mock('../contexts/VisualizationContext', () => ({ useVisualizationContext: jest.fn() }));

const dispatch = jest.fn();

const region = (selectedValues: string[]): FilterConfig => ({
  fieldId: 'region', columnName: 'region', type: 'discrete', selectedValues, scope: 'session',
});
const channel = (selectedValues: string[]): FilterConfig => ({
  fieldId: 'channel', columnName: 'channel', type: 'discrete', selectedValues, scope: 'session',
});

interface Inputs {
  applied: Record<string, FilterConfig>;
  draft?: Record<string, FilterConfig>;
  metadata?: Record<string, FilterMetadata>;
  disabledFilterIds?: string[];
}

function setup(initial: Inputs) {
  const mockInputs = (inputs: Inputs) => {
    (useDataSource as jest.Mock).mockReturnValue({
      dataSource: {
        sessionAppliedFilterConfigurations: inputs.applied,
        sessionFilterConfigurations: inputs.draft ?? inputs.applied,
        sessionFilterMetadata: inputs.metadata ?? {},
      },
    });
    (useVisualizationContext as jest.Mock).mockReturnValue({
      state: { disabledFilterIds: inputs.disabledFilterIds ?? [] },
      dispatch,
    });
  };
  mockInputs(initial);
  const hook = renderHook(() => useSessionFilterRefresh());
  return (next: Inputs) => {
    mockInputs(next);
    hook.rerender();
  };
}

const refreshes = () => dispatch.mock.calls.filter(([action]) => action.type === 'FORCE_QUERY_REFRESH').length;

beforeEach(() => jest.clearAllMocks());

test('does not refresh on mount', () => {
  setup({ applied: { region: region(['North']) } });
  expect(refreshes()).toBe(0);
});

test('refreshes once when an applied global filter changes', () => {
  const update = setup({ applied: { region: region(['North']) } });

  update({ applied: { region: region(['North', 'South']) } });
  expect(refreshes()).toBe(1);

  // The same applied value in a new object is no change.
  update({ applied: { region: region(['South', 'North']) } });
  expect(refreshes()).toBe(1);
});

test('ignores a filter disabled on the sheet', () => {
  const update = setup({ applied: { region: region(['North']) }, disabledFilterIds: ['region'] });

  update({ applied: { region: region(['South']) }, disabledFilterIds: ['region'] });
  expect(refreshes()).toBe(0);
});

test('ignores draft edits and metadata', () => {
  const applied = { region: region(['North']) };
  const update = setup({ applied });

  update({ applied, draft: { region: region(['South']) } });
  update({ applied, metadata: { region: { fieldId: 'region', columnName: 'region', type: 'discrete' } as FilterMetadata } });
  expect(refreshes()).toBe(0);
});

test('refreshes for another enabled filter while one is disabled', () => {
  const update = setup({
    applied: { region: region(['North']), channel: channel(['Web']) },
    disabledFilterIds: ['region'],
  });

  update({ applied: { region: region(['North']), channel: channel(['Store']) }, disabledFilterIds: ['region'] });
  expect(refreshes()).toBe(1);
});
