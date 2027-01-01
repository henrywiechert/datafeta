// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import FilterFieldChip from './FilterFieldChip';
import {
  ContinuousFilterMetadata,
  DiscreteFilterConfig,
  DiscreteFilterMetadata,
  Field,
  VirtualTableDefinition,
} from '../../../types';

const mockSheetDispatch = jest.fn();

jest.mock('../../../contexts/VisualizationContext', () => ({
  useVisualizationContext: () => ({ dispatch: mockSheetDispatch }),
  // The chip's context menu reads the shelves from the context itself, if there is one.
  VisualizationContext: jest.requireActual('react').createContext(undefined),
}));

let mockVirtualTable: VirtualTableDefinition | null = null;
let mockSessionFilterFields: Field[] = [];
const mockUpdateSessionFilterField = jest.fn();

jest.mock('../../../contexts/DataSourceContext', () => ({
  useDataSource: () => ({
    dataSource: {
      fieldDisplayAliases: {},
      virtualTable: mockVirtualTable,
      sessionFilterFields: mockSessionFilterFields,
    },
    updateSessionFilterField: mockUpdateSessionFilterField,
  }),
}));

// The chip's context menu reads the field list through the narrower hook.
jest.mock('../../../contexts/DataSourceContext/hooks', () => ({
  useDataSourceMetadata: () => ({ availableFields: [] }),
}));

// FieldChip's label truncation detection observes the DOM; jsdom has no ResizeObserver.
beforeAll(() => {
  (global as any).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const field: Field = {
  id: 'category',
  columnName: 'category',
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
};

const filterConfig: DiscreteFilterConfig = {
  fieldId: 'category',
  columnName: 'category',
  type: 'discrete',
  selectedValues: ['a'],
};

const buildMetadata = (
  overrides?: Partial<DiscreteFilterMetadata>,
): DiscreteFilterMetadata => ({
  fieldId: 'category',
  columnName: 'category',
  type: 'discrete',
  loading: false,
  availableValues: ['a', 'b', 'c'],
  ...overrides,
});

const renderChip = (metadata: DiscreteFilterMetadata) => {
  const onConfigChange = jest.fn();
  render(
    <FilterFieldChip
      field={field}
      filterConfig={filterConfig}
      filterMetadata={metadata}
      onConfigChange={onConfigChange}
      onRemove={jest.fn()}
      onRefetchValues={jest.fn().mockResolvedValue(undefined)}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Expand filter' }));
  return onConfigChange;
};

const clickValue = (valueLabel: string) => {
  const checkbox = screen.getByText(valueLabel).closest('label')?.querySelector('input');
  if (!checkbox) throw new Error(`No checkbox for value "${valueLabel}"`);
  fireEvent.click(checkbox);
};

describe('FilterFieldChip discrete cardinality hints', () => {
  test('derives totalAvailableCount and excludedValues from a complete list', () => {
    const onConfigChange = renderChip(buildMetadata());

    clickValue('b');

    expect(onConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedValues: ['a', 'b'],
        totalAvailableCount: 3,
        excludedValues: ['c'],
      }),
    );
  });

  test('omits them when the list is constrained by sibling filters (Relevant mode)', () => {
    const onConfigChange = renderChip(
      buildMetadata({ constrainedByOtherFilters: true }),
    );

    clickValue('b');

    // Deriving either field from a Relevant list makes the query builder treat
    // "all visible selected" as "all values selected" and drop the filter.
    expect(onConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedValues: ['a', 'b'],
        totalAvailableCount: undefined,
        excludedValues: undefined,
      }),
    );
  });

  test('omits them when the list is a partial sample', () => {
    const onConfigChange = renderChip(buildMetadata({ isPartial: true }));

    clickValue('b');

    expect(onConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({
        totalAvailableCount: undefined,
        excludedValues: undefined,
      }),
    );
  });
});

describe('FilterFieldChip stacked tables', () => {
  afterEach(() => {
    mockVirtualTable = null;
  });

  const rntiField: Field = {
    id: 'rnti',
    columnName: 'rnti',
    type: 'dimension',
    flavour: 'continuous',
    dataType: 'integer',
  };
  const rntiMetadata: ContinuousFilterMetadata = {
    fieldId: 'rnti',
    columnName: 'rnti',
    type: 'continuous',
    loading: false,
    min: 0,
    max: 65535,
  };

  const renderRntiChip = () => {
    render(
      <FilterFieldChip
        field={rntiField}
        filterConfig={{ fieldId: 'rnti', columnName: 'rnti', type: 'continuous', min: 1, max: 5 }}
        filterMetadata={rntiMetadata}
        onConfigChange={jest.fn()}
        onRemove={jest.fn()}
        onRefetchValues={jest.fn().mockResolvedValue(undefined)}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand filter' }));
  };

  test('offers each stacked table once, by table name', () => {
    mockVirtualTable = {
      primary_table: 'dlFdSchedData',
      mode: 'union',
      joined_tables: [],
      union_tables: [
        { table_name: 'dlLoadControlData' },
        { table_name: 'other_db/dlFdSchedData' },
      ],
    };

    renderRntiChip();
    fireEvent.click(screen.getByRole('button', { name: /^Tables:/ }));

    const group = screen.getByRole('group', { name: 'Apply to tables' });
    expect(Array.from(group.querySelectorAll('label')).map((l) => l.textContent)).toEqual([
      'dlFdSchedData',
      'dlLoadControlData',
    ]);
  });

  test('offers no table choice outside a union', () => {
    renderRntiChip();

    expect(screen.queryByRole('button', { name: /^Tables:/ })).not.toBeInTheDocument();
  });
});

describe('FilterFieldChip field menu', () => {
  const day: Field = {
    id: 'day',
    columnName: 'day',
    type: 'dimension',
    flavour: 'discrete',
    dataType: 'datetime',
  };

  const chooseContinuous = (scope: 'sheet' | 'session') => {
    render(
      <FilterFieldChip
        field={day}
        filterConfig={undefined}
        filterMetadata={undefined}
        filterScope={scope}
        onConfigChange={jest.fn()}
        onRemove={jest.fn()}
        onRefetchValues={jest.fn().mockResolvedValue(undefined)}
      />
    );
    fireEvent.contextMenu(screen.getByText('day'));
    fireEvent.click(screen.getByText('Continuous'));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockSessionFilterFields = [];
  });

  test('a change on a sheet filter goes to the sheet', () => {
    chooseContinuous('sheet');

    expect(mockSheetDispatch).toHaveBeenCalledWith({
      type: 'UPDATE_FIELD',
      payload: expect.objectContaining({ id: 'day', flavour: 'continuous' }),
    });
    expect(mockUpdateSessionFilterField).not.toHaveBeenCalled();
  });

  test('a change on a global filter goes to the session store, where its field lives', () => {
    mockSessionFilterFields = [day];

    chooseContinuous('session');

    expect(mockUpdateSessionFilterField).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'day', flavour: 'continuous' }),
    );
    expect(mockSheetDispatch).not.toHaveBeenCalled();
  });
});
