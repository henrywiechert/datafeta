// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import DashboardFilterPanel from './DashboardFilterPanel';
import { DataSourceContextType, DataSourceProvider, useDataSource } from '../../contexts/DataSourceContext';
import { Field, FilterConfig, FilterMetadata } from '../../types';

const field = (columnName: string): Field => ({
  id: columnName,
  columnName,
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
});

const discrete = (fieldId: string, selectedValues: string[]): FilterConfig => ({
  fieldId, columnName: fieldId, type: 'discrete', selectedValues, scope: 'session',
});

const values = (fieldId: string, availableValues: string[]): FilterMetadata => ({
  fieldId, columnName: fieldId, type: 'discrete', availableValues, loading: false,
});

/** Renders the panel inside a real data source store and hands that store to the test. */
function renderPanel(seed: (context: DataSourceContextType) => void) {
  const store: { current: DataSourceContextType | null } = { current: null };
  const Probe = () => {
    store.current = useDataSource();
    return null;
  };
  render(
    <DataSourceProvider>
      <Probe />
      <DashboardFilterPanel />
    </DataSourceProvider>,
  );
  act(() => seed(store.current!));
  return () => store.current!.dataSource;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('shows a card for every global filter, without a hide button', () => {
  renderPanel((context) => {
    context.restoreSessionFilters([field('region'), field('channel')], {
      region: discrete('region', ['North']),
      channel: discrete('channel', ['Web']),
    });
    context.setSessionFilterMetadata('region', values('region', ['North', 'South']));
    context.setSessionFilterMetadata('channel', values('channel', ['Store', 'Web']));
  });

  expect(screen.getByText('region')).toBeInTheDocument();
  expect(screen.getByText('channel')).toBeInTheDocument();
  expect(screen.getByLabelText('South')).not.toBeChecked();
  expect(screen.queryByRole('button', { name: /Hide filter/ })).toBeNull();
});

test('applies only the edited filter and leaves another pending draft alone', () => {
  const dataSource = renderPanel((context) => {
    context.restoreSessionFilters([field('region'), field('channel')], {
      region: discrete('region', ['North', 'South']),
      channel: discrete('channel', ['Store', 'Web']),
    });
    context.setSessionFilterMetadata('region', values('region', ['North', 'South']));
    context.setSessionFilterMetadata('channel', values('channel', ['Store', 'Web']));
    // A draft left pending in a sheet's Properties panel.
    context.setSessionFilterConfiguration('channel', discrete('channel', ['Web']));
  });

  const south = screen.getByLabelText('South');
  fireEvent.pointerDown(south);
  fireEvent.click(south);

  // Written to the draft at once, applied after the quiet time.
  expect(dataSource().sessionFilterConfigurations.region).toMatchObject({ selectedValues: ['North'] });
  expect(dataSource().sessionAppliedFilterConfigurations.region).toMatchObject({ selectedValues: ['North', 'South'] });

  act(() => {
    jest.advanceTimersByTime(400);
  });

  expect(dataSource().sessionAppliedFilterConfigurations.region).toMatchObject({ selectedValues: ['North'] });
  expect(dataSource().sessionAppliedFilterConfigurations.channel).toMatchObject({ selectedValues: ['Store', 'Web'] });
  expect(dataSource().sessionFilterConfigurations.channel).toMatchObject({ selectedValues: ['Web'] });
});

test('explains how to make a global filter when there is none', () => {
  renderPanel(() => {});
  expect(screen.getByText(/No global filters yet/)).toBeInTheDocument();
});
