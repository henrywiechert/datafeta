// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import ChartRenderer from './ChartRenderer';
import { useDataSource } from '../../../../contexts/DataSourceContext';
import { useTabletUi } from '../../../../hooks/useTabletUi';
import { useHelpPanelStore } from '../../../../stores';

jest.mock('../../ChartGrid/ChartGrid', () => ({ __esModule: true, default: () => <div>chart grid</div> }));
jest.mock('./BarSortControl', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../../contexts/DataSourceContext', () => ({ useDataSource: jest.fn() }));
jest.mock('../../../../hooks/useTabletUi', () => ({ useTabletUi: jest.fn() }));

const field = { id: 'f', columnName: 'city' };
const renderChart = (props: Partial<React.ComponentProps<typeof ChartRenderer>> = {}) => render(
  <ChartRenderer
    grid={null}
    cellSizeOverrides={undefined as any}
    queryResult={null}
    xAxisFields={[]}
    yAxisFields={[]}
    showStartHint
    labelStyles={undefined as any}
    globalChartType={null}
    {...props}
  />,
);

beforeEach(() => {
  (useDataSource as jest.Mock).mockReturnValue({ dataSource: { selectedTable: 'sales' } });
  (useTabletUi as jest.Mock).mockReturnValue({ isTablet: false });
});

it('says how to start on an empty sheet', () => {
  renderChart();
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Drag a field from Fields');
  expect(screen.queryByText('chart grid')).toBeNull();
});

it('opens the help on building a chart', () => {
  renderChart();
  fireEvent.click(screen.getByRole('button', { name: 'Build a chart' }));
  expect(useHelpPanelStore.getState().page).toBe('building-charts');
  act(() => useHelpPanelStore.getState().close());
});

it('speaks of tapping on a tablet', () => {
  (useTabletUi as jest.Mock).mockReturnValue({ isTablet: true });
  renderChart();
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Tap a field');
});

it('asks for a table first when none is selected', () => {
  (useDataSource as jest.Mock).mockReturnValue({ dataSource: { selectedTable: '' } });
  renderChart();
  expect(screen.getByText(/Choose a table/)).toBeInTheDocument();
  expect(screen.queryByRole('listitem')).toBeNull();
});

it('makes way for the first field, and stays out of dashboards', () => {
  const { unmount } = renderChart({ yAxisFields: [field] });
  expect(screen.getByText('chart grid')).toBeInTheDocument();
  unmount();
  renderChart({ showStartHint: false });
  expect(screen.getByText('chart grid')).toBeInTheDocument();
});
