// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import FilterControl from './FilterControl';
import { convertFilterConfigsToFilters } from '../../../queryBuilder/queryBuilder';
import type { DiscreteFilterConfig, DiscreteFilterMetadata, Field } from '../../../types';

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
