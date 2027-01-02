// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { renderHook, waitFor } from '@testing-library/react';
import { generatePlot } from '../../../../observable-plot-generator/observablePlotGenerator';
import type { Field } from '../../../../types';
import { useChartGeneration } from './useChartGeneration';

jest.mock('../../../../observable-plot-generator/observablePlotGenerator', () => ({ generatePlot: jest.fn() }));
jest.mock('@observablehq/plot', () => ({}));
jest.mock('../../../../hooks/useFieldDisplayName', () => ({ useFieldAliasLookup: () => undefined }));

const field = (columnName: string, flavour: 'discrete' | 'continuous', type = 'dimension') =>
  ({ id: columnName, columnName, flavour, type }) as unknown as Field;
const distance = field('distance', 'continuous');
const fare = field('fare', 'continuous');
const rate = field('rate', 'discrete');
const result = (...rows: object[]) => ({ columns: [], rows, row_count: rows.length });

const channels = {
  color: {}, size: {}, shape: {}, lineStyle: {}, region: {}, label: { fields: [] }, tooltip: { fields: [] }, facetBackground: {},
} as any;
const stable = {
  channels, startOperation: jest.fn(), completeOperation: jest.fn(), showOperationModal: jest.fn(),
  fieldOverrides: {}, measureValuesSourceFields: [], yAxisFields: [fare],
};

describe('useChartGeneration', () => {
  const drawnWith = () => (generatePlot as jest.Mock).mock.calls.map(([context]) => context.xFields.map((f: Field) => f.columnName));
  const run = (xAxisFields: Field[], queryResult: unknown) =>
    renderHook((p) => useChartGeneration({ ...stable, ...p }), { initialProps: { xAxisFields, queryResult } });

  beforeEach(() => {
    (generatePlot as jest.Mock).mockReset().mockImplementation((context) => ({ cells: [], layout: {}, context }));
  });

  const old = result({ distance: 1, fare: 5 });

  it('keeps the chart when a facet is added, until its data arrives', async () => {
    const { result: hook, rerender } = run([distance], old);
    await waitFor(() => expect(hook.current.grid).not.toBeNull());
    const shown = hook.current.grid;

    rerender({ xAxisFields: [rate, distance], queryResult: old });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(hook.current.grid).toBe(shown);
    expect(drawnWith()).toEqual([['distance']]);

    rerender({ xAxisFields: [rate, distance], queryResult: result({ rate: null, distance: 1, fare: 5 }) });
    await waitFor(() => expect(drawnWith()).toEqual([['distance'], ['rate', 'distance']]));
  });

  it('draws at once when a field is removed, as the data still has the others', async () => {
    const data = result({ rate: 'JFK', distance: 1, fare: 5 });
    const { rerender } = run([rate, distance], data);
    await waitFor(() => expect(drawnWith()).toHaveLength(1));
    rerender({ xAxisFields: [distance], queryResult: data });
    await waitFor(() => expect(drawnWith()).toEqual([['rate', 'distance'], ['distance']]));
  });

  it('draws new data even if it lacks the field', async () => {
    const { rerender } = run([distance], old);
    await waitFor(() => expect(drawnWith()).toHaveLength(1));
    rerender({ xAxisFields: [rate, distance], queryResult: result({ distance: 2, fare: 6 }) });
    await waitFor(() => expect(drawnWith()).toHaveLength(2));
  });
});
