// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import FilterControl from './FilterControl';
import { convertFilterConfigsToFilters } from '../../../queryBuilder/queryBuilder';
import type {
  ContinuousFilterConfig,
  ContinuousFilterMetadata,
  DiscreteFilterConfig,
  DiscreteFilterMetadata,
  Field,
  MeasureFilterConfig,
} from '../../../types';

const field = {
  id: 'f1',
  columnName: 'region',
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
} as unknown as Field;

const metadata: DiscreteFilterMetadata = {
  fieldId: 'f1',
  columnName: 'region',
  type: 'discrete',
  loading: false,
  availableValues: ['EU', 'US', 'APAC'],
};

const baseConfig: DiscreteFilterConfig = {
  fieldId: 'f1',
  columnName: 'region',
  type: 'discrete',
  selectedValues: [],
};

const renderControl = (filterConfig: DiscreteFilterConfig, onConfigChange = jest.fn()) => {
  render(
    <FilterControl
      field={field}
      filterConfig={filterConfig}
      filterMetadata={metadata}
      onConfigChange={onConfigChange}
      onRefetchValues={jest.fn().mockResolvedValue(undefined)}
      onValueListModeChange={jest.fn()}
    />,
  );
  return onConfigChange;
};

describe('FilterControl discrete exclude mode', () => {
  test('ticking a value in exclude mode stores an exclusion list and an empty selection', () => {
    const onConfigChange = renderControl({ ...baseConfig, selectionMode: 'exclude', excludedValues: ['EU'] });

    fireEvent.click(screen.getByLabelText('US'));

    const config = onConfigChange.mock.calls[0][0] as DiscreteFilterConfig;
    expect(config).toMatchObject({
      selectedValues: [],
      excludedValues: ['EU', 'US'],
      selectionMode: 'exclude',
    });
    expect(convertFilterConfigsToFilters({ f1: config })).toEqual([
      { field: 'region', operator: 'not in', value: ['EU', 'US'] },
    ]);
  });

  test('exclude mode shows the exclusion list as ticked', () => {
    renderControl({ ...baseConfig, selectionMode: 'exclude', excludedValues: ['EU'] });

    expect(screen.getByLabelText('EU')).toBeChecked();
    expect(screen.getByLabelText('US')).not.toBeChecked();
  });

  test('switching to exclude keeps the ticked values and changes their meaning', () => {
    const onConfigChange = renderControl({ ...baseConfig, selectedValues: ['EU'] });

    fireEvent.click(screen.getByLabelText('Exclude ticked'));

    expect(onConfigChange.mock.calls[0][0]).toMatchObject({
      selectedValues: [],
      excludedValues: ['EU'],
      selectionMode: 'exclude',
    });
  });

  test('switching back to include turns the exclusion list into the selection', () => {
    const onConfigChange = renderControl({ ...baseConfig, selectionMode: 'exclude', excludedValues: ['EU'] });

    fireEvent.click(screen.getByLabelText('Exclude ticked'));

    const config = onConfigChange.mock.calls[0][0] as DiscreteFilterConfig;
    expect(config.selectedValues).toEqual(['EU']);
    expect(config.selectionMode).toBeUndefined();
  });

  test('unticking the last excluded value keeps exclude mode and applies no filter', () => {
    const onConfigChange = renderControl({ ...baseConfig, selectionMode: 'exclude', excludedValues: ['EU'] });

    fireEvent.click(screen.getByLabelText('EU'));

    const config = onConfigChange.mock.calls[0][0] as DiscreteFilterConfig;
    expect(config).toMatchObject({ selectedValues: [], excludedValues: [], selectionMode: 'exclude' });
    expect(convertFilterConfigsToFilters({ f1: config })).toEqual([]);
  });
});

describe('FilterControl on a table calculation', () => {
  const measure = {
    id: 'm1',
    columnName: 'weight',
    type: 'measure',
    flavour: 'continuous',
    dataType: 'float',
    aggregation: 'sum',
  } as unknown as Field;

  const renderMeasure = (measureField: Field, filterConfig?: MeasureFilterConfig) =>
    render(
      <FilterControl
        field={measureField}
        filterConfig={filterConfig}
        filterMetadata={undefined}
        onConfigChange={jest.fn()}
        onRefetchValues={jest.fn().mockResolvedValue(undefined)}
      />,
    );

  test('explains that it is not applied instead of offering a range', () => {
    renderMeasure({ ...measure, windowCalc: 'difference' });

    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.getByText(/not applied/i)).toBeInTheDocument();
  });

  test('without the calculation, a range saved for it does not show as active', () => {
    renderMeasure(measure, { fieldId: 'm1', columnName: 'DIFF(SUM(weight))', type: 'measure', min: 5, max: null });

    expect(screen.getAllByRole('spinbutton')[0]).toHaveValue(null);
  });
});

describe('FilterControl continuous Keep NULL', () => {
  const priceField = {
    id: 'p1',
    columnName: 'price',
    type: 'dimension',
    flavour: 'continuous',
    dataType: 'float',
  } as unknown as Field;

  const priceMetadata: ContinuousFilterMetadata = {
    fieldId: 'p1',
    columnName: 'price',
    type: 'continuous',
    loading: false,
    min: 0,
    max: 10,
  };

  const renderRange = (filterConfig: ContinuousFilterConfig, unionTableNames?: string[]) => {
    const onConfigChange = jest.fn();
    render(
      <FilterControl
        field={priceField}
        filterConfig={filterConfig}
        filterMetadata={priceMetadata}
        onConfigChange={onConfigChange}
        onRefetchValues={jest.fn().mockResolvedValue(undefined)}
        unionTableNames={unionTableNames}
      />,
    );
    return onConfigChange;
  };

  test('switching it on keeps the bounds and lets NULL rows through', () => {
    const onConfigChange = renderRange({ fieldId: 'p1', columnName: 'price', type: 'continuous', min: 2, max: 8 });

    fireEvent.click(screen.getByLabelText('Keep NULL'));

    const config = onConfigChange.mock.calls[0][0] as ContinuousFilterConfig;
    expect(config).toMatchObject({ min: 2, max: 8, includeNulls: true });
    expect(convertFilterConfigsToFilters({ p1: config })).toEqual([
      { field: 'price', operator: '>=', value: 2, include_nulls: true },
      { field: 'price', operator: '<=', value: 8, include_nulls: true },
    ]);
  });

  test('switching it off removes the flag instead of storing false', () => {
    const onConfigChange = renderRange({
      fieldId: 'p1', columnName: 'price', type: 'continuous', min: 2, max: 8, includeNulls: true,
    });

    fireEvent.click(screen.getByLabelText('Keep NULL'));

    const config = onConfigChange.mock.calls[0][0] as ContinuousFilterConfig;
    expect(config.includeNulls).toBeUndefined();
    expect(convertFilterConfigsToFilters({ p1: config })).toEqual([
      { field: 'price', operator: '>=', value: 2 },
      { field: 'price', operator: '<=', value: 8 },
    ]);
  });

  test('changing the bounds keeps the flag', () => {
    const onConfigChange = renderRange({
      fieldId: 'p1', columnName: 'price', type: 'continuous', min: 2, max: 8, includeNulls: true,
    });

    const maxInput = screen.getByLabelText('Max');
    fireEvent.change(maxInput, { target: { value: '6' } });
    fireEvent.blur(maxInput);

    expect(onConfigChange.mock.calls[0][0]).toMatchObject({ min: 2, max: 6, includeNulls: true });
  });
});

describe('FilterControl continuous Apply to tables', () => {
  const rntiField = {
    id: 'r1',
    columnName: 'rnti',
    type: 'dimension',
    flavour: 'continuous',
    dataType: 'integer',
  } as unknown as Field;

  const rntiMetadata: ContinuousFilterMetadata = {
    fieldId: 'r1',
    columnName: 'rnti',
    type: 'continuous',
    loading: false,
    min: 0,
    max: 65535,
  };

  const tables = ['dlFdSchedData', 'ulFdSchedData', 'dlLoadControlData'];
  const baseRange: ContinuousFilterConfig = {
    fieldId: 'r1', columnName: 'rnti', type: 'continuous', min: 100, max: 200,
  };

  test('unticking a table limits the filter to the remaining tables', () => {
    const onConfigChange = jest.fn();
    render(
      <FilterControl
        field={rntiField}
        filterConfig={{ ...baseRange, includeNulls: true }}
        filterMetadata={rntiMetadata}
        onConfigChange={onConfigChange}
        onRefetchValues={jest.fn().mockResolvedValue(undefined)}
        unionTableNames={tables}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Tables:/ }));
    fireEvent.click(screen.getByLabelText('dlLoadControlData'));

    const config = onConfigChange.mock.calls[0][0] as ContinuousFilterConfig;
    expect(config).toMatchObject({
      min: 100, max: 200, includeNulls: true, unionTables: ['dlFdSchedData', 'ulFdSchedData'],
    });
    expect(convertFilterConfigsToFilters({ r1: config })).toEqual([
      { field: 'rnti', operator: '>=', value: 100, include_nulls: true, tables: ['dlFdSchedData', 'ulFdSchedData'] },
      { field: 'rnti', operator: '<=', value: 200, include_nulls: true, tables: ['dlFdSchedData', 'ulFdSchedData'] },
    ]);
  });

  test('changing the bounds keeps the table limit', () => {
    const onConfigChange = jest.fn();
    render(
      <FilterControl
        field={rntiField}
        filterConfig={{ ...baseRange, unionTables: ['dlFdSchedData'] }}
        filterMetadata={rntiMetadata}
        onConfigChange={onConfigChange}
        onRefetchValues={jest.fn().mockResolvedValue(undefined)}
        unionTableNames={tables}
      />,
    );

    const maxInput = screen.getByLabelText('Max');
    fireEvent.change(maxInput, { target: { value: '150' } });
    fireEvent.blur(maxInput);

    expect(onConfigChange.mock.calls[0][0]).toMatchObject({ max: 150, unionTables: ['dlFdSchedData'] });
  });

  test('the filter cards next to the chart do not offer the table choice', () => {
    render(
      <FilterControl
        field={rntiField}
        filterConfig={baseRange}
        filterMetadata={rntiMetadata}
        onConfigChange={jest.fn()}
        variant="list"
      />,
    );

    expect(screen.queryByRole('button', { name: /^Tables:/ })).not.toBeInTheDocument();
  });
});

describe('FilterControl for whole dates picked in the chart', () => {
  const dateField = { ...field, columnName: 'day', dataType: 'datetime' } as Field;
  const dateMetadata: DiscreteFilterMetadata = {
    ...metadata, columnName: 'day', availableValues: ['2025-01-01', '2025-01-02', '2025-01-03'],
  };
  const renderDates = (config: Partial<DiscreteFilterConfig>) => {
    const onConfigChange = jest.fn();
    render(
      <FilterControl
        field={dateField}
        filterConfig={{ ...baseConfig, columnName: 'day', ...config }}
        filterMetadata={dateMetadata}
        onConfigChange={onConfigChange}
        onRefetchValues={jest.fn().mockResolvedValue(undefined)}
      />,
    );
    return onConfigChange;
  };

  // In a saved sheet, a Date has become its ISO text.
  test.each([['a Date', new Date('2025-01-02T00:00:00Z')], ['saved text', '2025-01-02T00:00:00.000Z']])(
    'ticks an excluded date given as %s, and unticking it brings it back',
    (_name, value) => {
      const onConfigChange = renderDates({ selectionMode: 'exclude', excludedValues: [value] });

      expect(screen.getByLabelText('2025-01-02')).toBeChecked();
      expect(screen.getByLabelText('2025-01-01')).not.toBeChecked();
      fireEvent.click(screen.getByLabelText('2025-01-02'));
      expect(onConfigChange).toHaveBeenCalledWith(expect.objectContaining({ excludedValues: [], selectionMode: 'exclude' }));
    },
  );

  test('has no pattern mode, as databases cannot match dates with LIKE', () => {
    renderDates({ selectedValues: ['2025-01-02'] });
    expect(screen.getByText('Exclude ticked')).toBeInTheDocument();
    expect(screen.queryByText('Pattern mode')).not.toBeInTheDocument();
  });
});

describe('FilterControl for the periods of a timeline', () => {
  test('names the months, and ticks the one picked in the chart', () => {
    render(
      <FilterControl
        field={{ ...field, dataType: 'datetime', dateTimePart: 'month', dateTimeMode: 'timeline' } as Field}
        filterConfig={{
          ...baseConfig,
          selectedValues: [new Date(Date.UTC(2025, 0, 1))],
          dateTimePart: 'month',
          dateTimeMode: 'timeline',
        }}
        filterMetadata={{ ...metadata, availableValues: ['2024-01-01T00:00:00', '2025-01-01T00:00:00', null] }}
        onConfigChange={jest.fn()}
        onRefetchValues={jest.fn().mockResolvedValue(undefined)}
        onValueListModeChange={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('2025-01')).toBeChecked();
    expect(screen.getByLabelText('2024-01')).not.toBeChecked();
    expect(screen.getByLabelText('(null)')).not.toBeChecked();
  });
});
