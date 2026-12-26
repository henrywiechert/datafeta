// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render, screen } from '@testing-library/react';
import ChartRenderer from './ChartRenderer';
import { useRenderingCoordinator } from '../../../../hooks/useRenderingCoordinator';
import { useRenderingTracking } from '../hooks/useRenderingTracking';

jest.mock('../../ChartGrid/ChartGrid', () => ({
  __esModule: true,
  default: ({ grid }: any) => {
    if (grid?.broken) throw new Error('Cannot read cells');
    return <div>{grid ? 'chart' : 'No chart data available.'}</div>;
  },
}));
jest.mock('../../Table/TableViewRowsLazy', () => ({ __esModule: true, default: () => null }));
jest.mock('./BarSortControl', () => ({ __esModule: true, default: () => null }));

const gridOf = (id: string, broken = false) => ({ cells: [{ id, content: { kind: 'plot', options: {} } }], broken }) as any;
const NO_FIELDS: any[] = [];
const completeOperation = jest.fn();
const isRenderingActive = () => true;

/** The renderer with the real tracking of the loading state around it, as in the chart pipeline. */
const Chart = ({ grid, renderingError = null }: { grid: any; renderingError?: string | null }) => {
  const renderingCoordinator = useRenderingCoordinator();
  const { handlePlotRenderComplete } = useRenderingTracking({ grid, renderingCoordinator, completeOperation, isRenderingActive });
  return (
    <>
      <div>toolbar</div>
      <ChartRenderer
        grid={grid}
        renderingError={renderingError}
        cellSizeOverrides={undefined as any}
        queryResult={null}
        xAxisFields={NO_FIELDS}
        yAxisFields={NO_FIELDS}
        onPlotRenderComplete={handlePlotRenderComplete}
        labelStyles={undefined as any}
        globalChartType={null}
      />
    </>
  );
};

const MESSAGE = 'This chart could not be drawn';

beforeEach(() => {
  completeOperation.mockClear();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

test('a chart that crashes React leaves the rest of the page and ends the loading state', () => {
  render(<Chart grid={gridOf('a', true)} />);
  expect(screen.getByText('toolbar')).toBeInTheDocument();
  expect(screen.getByText(MESSAGE).closest('[title]')).toHaveAttribute('title', 'Cannot read cells');
  expect(completeOperation).toHaveBeenCalledTimes(1);
});

test('the next chart is tried again', () => {
  const { rerender } = render(<Chart grid={gridOf('a', true)} />);
  rerender(<Chart grid={gridOf('b', true)} />);
  expect(screen.getByText(MESSAGE)).toBeInTheDocument();
  expect(completeOperation).toHaveBeenCalledTimes(2);

  rerender(<Chart grid={gridOf('c')} />);
  expect(screen.getByText('chart')).toBeInTheDocument();
  expect(screen.queryByText(MESSAGE)).toBeNull();
});

test('a chart that could not be generated says so instead of "no data"', () => {
  const { rerender } = render(<Chart grid={null} renderingError="Chart generation failed: bad domain" />);
  expect(screen.getByText(MESSAGE).closest('[title]')).toHaveAttribute('title', 'Chart generation failed: bad domain');
  expect(screen.queryByText('No chart data available.')).toBeNull();

  rerender(<Chart grid={null} />);
  expect(screen.getByText('No chart data available.')).toBeInTheDocument();
});
