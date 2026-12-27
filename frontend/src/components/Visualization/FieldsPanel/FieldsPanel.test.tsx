// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import FieldsPanel from './FieldsPanel';
import { Field, VirtualTableDefinition } from '../../../types';
import { fetchBinCounts, fetchFieldStats } from '../../../apiService';
import { createBinnedFieldDefinition } from '../../../utils/binningUtils';

jest.mock('./FieldCategory', () => ({
  __esModule: true,
  default: ({ title, fields, onCreateBins, onShowAsHistogram }: {
    title: string;
    fields: Field[];
    onCreateBins?: (field: Field) => void;
    onShowAsHistogram?: (field: Field) => void;
  }) => (
    <div>
      {title}
      {onShowAsHistogram && fields.map((field) => (
        <button key={field.id} onClick={() => onShowAsHistogram(field)}>{`Histogram ${field.columnName}`}</button>
      ))}
      {onCreateBins && fields.map((field) => (
        <button key={field.id} onClick={() => onCreateBins(field)}>{`Bin ${field.columnName}`}</button>
      ))}
    </div>
  ),
}));

jest.mock('../../../apiService', () => ({ fetchFieldStats: jest.fn(), fetchBinCounts: jest.fn() }));

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeAll(() => {
  (global as any).ResizeObserver = ResizeObserverMock;
});

beforeEach(() => {
  window.localStorage.clear();
});

const sampleField = (overrides: Partial<Field> = {}): Field => ({
  id: 'f1',
  columnName: 'amount',
  type: 'measure',
  flavour: 'continuous',
  dataType: 'float',
  ...overrides,
});

const renderPanel = (overrides: Partial<React.ComponentProps<typeof FieldsPanel>> = {}) =>
  render(
    <FieldsPanel
      availableFields={[sampleField()]}
      fieldsSearch=""
      onFieldsSearchChange={jest.fn()}
      onFieldUpdate={jest.fn()}
      onRemoveFromZone={jest.fn()}
      selectedDatabase=""
      selectedTable="sample.csv"
      {...overrides}
    />
  );

describe('FieldsPanel collapsible sections', () => {
  it('collapses Fields and hides search plus field lists', async () => {
    renderPanel();

    expect(screen.getByLabelText('Search fields')).toBeVisible();
    expect(screen.getByText('Measures')).toBeVisible();

    fireEvent.click(screen.getByLabelText('Collapse fields'));

    expect(screen.getByLabelText('Expand fields')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Search fields')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Regex' })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('Measures')).not.toBeVisible();
    });
    expect(window.localStorage.getItem('fieldsPanel.fields.expanded')).toBe('false');
  });

  it('no longer renders the Data Source section, which is its own card', () => {
    renderPanel();

    expect(screen.queryByLabelText('Collapse data source')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Search Table')).not.toBeInTheDocument();
  });
});

describe('FieldsPanel "Create Bins..."', () => {
  const mockFetchFieldStats = fetchFieldStats as jest.Mock;
  const join: VirtualTableDefinition = {
    primary_table: 'orders',
    mode: 'join',
    joined_tables: [{ table_name: 'customers', join_type: 'LEFT', on_conditions: ['orders.customer_id = customers.id'] }],
    union_tables: [],
  };
  const fields = [
    sampleField({ id: 'f1', columnName: 'orders.amount' }),
    sampleField({ id: 'f2', columnName: 'customers.age' }),
  ];
  const props = { availableFields: fields, selectedTable: 'orders', onAddVirtualColumn: jest.fn() };
  const openFor = (name: string) => fireEvent.click(screen.getByText(`Bin ${name}`));

  beforeEach(() => {
    mockFetchFieldStats.mockReset();
    (fetchBinCounts as jest.Mock).mockReset().mockResolvedValue(new Map([[2, 60], [6, 40]]));
    props.onAddVirtualColumn.mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    (console.error as jest.Mock).mockRestore();
  });

  it('asks for the statistics of the joined rows, also when the join is added later', async () => {
    mockFetchFieldStats.mockResolvedValue({ min: 20, max: 61, rowCount: 100 });
    const panel = (virtualTable: VirtualTableDefinition | null) => (
      <FieldsPanel
        {...props}
        fieldsSearch=""
        onFieldsSearchChange={jest.fn()}
        onFieldUpdate={jest.fn()}
        onRemoveFromZone={jest.fn()}
        selectedDatabase=""
        virtualTable={virtualTable}
      />
    );
    const { rerender } = render(panel(null));
    rerender(panel(join));
    openFor('customers.age');

    expect(await screen.findByText(/100 rows from 20 to 61/)).toBeInTheDocument();
    expect(mockFetchFieldStats).toHaveBeenCalledWith('orders', 'customers.age', undefined, join, expect.any(AbortSignal));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled());
    expect(fetchBinCounts).toHaveBeenCalledWith('orders', 'customers.age', 0.1, undefined, join, expect.any(AbortSignal));
  });

  it('edits bins in their own dialog instead of the SQL editor', async () => {
    mockFetchFieldStats.mockResolvedValue({ min: 0, max: 100, rowCount: 100 });
    const onUpdateVirtualColumn = jest.fn();
    const other = { name: 'double', expression: 'amount * 2' };
    renderPanel({
      ...props,
      virtualColumns: [other, createBinnedFieldDefinition('orders.amount', 20, 'amount_bins')],
      onUpdateVirtualColumn,
      onRemoveVirtualColumn: jest.fn(),
    });
    fireEvent.click(screen.getByText('amount_bins'));

    expect(screen.queryByText('Edit Virtual Column')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Width' }), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onUpdateVirtualColumn).toHaveBeenCalledWith(1, createBinnedFieldDefinition('orders.amount', 50, 'amount_bins'));
    expect(props.onAddVirtualColumn).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByText('double'));
    expect(screen.getByText('Edit Virtual Column')).toBeInTheDocument();
  });

  it('asks for a width in the dialog if a histogram gets no suggestion', async () => {
    mockFetchFieldStats.mockRejectedValue(new Error('The field has no values'));
    const onShowAsHistogram = jest.fn().mockRejectedValueOnce(new Error('The field has no values')).mockResolvedValue(undefined);
    renderPanel({ ...props, onShowAsHistogram });
    fireEvent.click(screen.getByText('Histogram customers.age'));

    expect(await screen.findByText(/The field has no values/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Width' }), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(onShowAsHistogram).toHaveBeenLastCalledWith(fields[1], createBinnedFieldDefinition('customers.age', 5));
    expect(props.onAddVirtualColumn).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('ignores a late answer for a field whose dialog is closed', async () => {
    let answerFirst: (stats: unknown) => void = () => {};
    mockFetchFieldStats
      .mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve; }))
      .mockReturnValueOnce(new Promise(() => {}));
    renderPanel(props);
    openFor('orders.amount');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByText('Bin customers.age'));

    await act(async () => answerFirst({ min: 1, max: 2, rowCount: 3 }));

    expect(screen.getByText(/Loading preview/)).toBeInTheDocument();
    expect(mockFetchFieldStats.mock.calls[0][4].aborted).toBe(true);
  });
});
