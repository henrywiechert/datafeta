// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import CompactMetadataSelector from './CompactMetadataSelector';
import { DataSourceProvider } from '../../../contexts/DataSourceContext';
import { metadataApi } from '../../../services/api/metadataApi';

// Selected Tables fetches a row count and a column count per table; keep those
// off the network.
jest.mock('../../../services/api/metadataApi', () => ({
  metadataApi: {
    getRowCount: jest.fn(),
    listColumns: jest.fn(),
    getTableRelationships: jest.fn(),
    checkKeyUniqueness: jest.fn(),
  },
}));

/*
 * These cases used to live in FieldsPanel.test.tsx, which reached the Data
 * Source header through FieldsPanel. The selector is its own card in the
 * Fields well now, so they render it directly.
 */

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
  // react-scripts' `resetMocks` drops factory implementations between tests.
  // Left pending by default: a resolved count would update the list after the
  // test's last assertion, outside act(). Tests about the counts resolve them.
  (metadataApi.getRowCount as jest.Mock).mockReturnValue(new Promise(() => {}));
  (metadataApi.listColumns as jest.Mock).mockReturnValue(new Promise(() => {}));
});

const renderSelector = (
  overrides: Partial<React.ComponentProps<typeof CompactMetadataSelector>> = {}
) =>
  render(
    <CompactMetadataSelector
      connectionType="csv"
      selectedDatabase=""
      selectedTable="sample.csv"
      databases={[]}
      tables={[{ name: 'sample.csv' }]}
      isLoadingMetadata={false}
      metadataError={null}
      onDatabaseSelect={jest.fn()}
      onTableSelect={jest.fn()}
      {...overrides}
    />
  );

describe('CompactMetadataSelector', () => {
  it('collapses Data Source and shows the selected table hint', async () => {
    renderSelector();

    expect(screen.getByPlaceholderText('Search Table')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Collapse data source'));

    expect(screen.getByLabelText('Expand data source')).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Search Table')).not.toBeVisible();
    });
    // Scoped to the header: the table name is also a row in Selected Tables.
    const header = screen.getByLabelText('Expand data source').parentElement!;
    expect(within(header).getByText('sample.csv')).toBeInTheDocument();
    expect(window.localStorage.getItem('fieldsPanel.dataSource.expanded')).toBe('false');
  });

  describe('Selected Tables', () => {
    const primaryRow = () =>
      screen.getByRole('button', { name: /^Remove / }).closest('li') as HTMLElement;

    it('lists a lone file table with its dimensions, before any UNION', async () => {
      (metadataApi.getRowCount as jest.Mock).mockResolvedValue(1234);
      renderSelector({
        availableFields: [
          { columnName: 'a', type: 'dimension' },
          { columnName: 'b', type: 'measure' },
        ] as any,
      });

      expect(screen.getByText('Selected Tables')).toBeInTheDocument();
      expect(within(primaryRow()).getByText('sample.csv')).toBeInTheDocument();
      await waitFor(() => expect(within(primaryRow()).getByText('1.2K · 2')).toBeInTheDocument());
      expect(metadataApi.getRowCount).toHaveBeenCalledWith(
        'sample.csv', undefined, undefined, undefined, undefined, expect.anything()
      );
    });

    it('lists the table for connectors without UNION support', async () => {
      renderSelector({ connectionType: 'huggingface', selectedTable: 'train', tables: [{ name: 'train' }] });

      expect(within(primaryRow()).getByText('train')).toBeInTheDocument();
      await waitFor(() => expect(metadataApi.getRowCount).toHaveBeenCalled());
    });

    it('drops the database line for connectors without databases', async () => {
      renderSelector({ connectionType: 'sqlite', selectedDatabase: 'stale_db' });

      expect(within(primaryRow()).queryByText('stale_db')).not.toBeInTheDocument();
      await waitFor(() => expect(metadataApi.getRowCount).toHaveBeenCalled());
    });

    it('stays hidden until a table is selected', () => {
      renderSelector({ selectedTable: '' });

      expect(screen.queryByText('Selected Tables')).not.toBeInTheDocument();
      expect(metadataApi.getRowCount).not.toHaveBeenCalled();
    });
  });

  it('restores collapsed Data Source state from localStorage', () => {
    window.localStorage.setItem('fieldsPanel.dataSource.expanded', 'false');
    renderSelector();

    expect(screen.getByLabelText('Expand data source')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Search Table')).not.toBeVisible();
  });

  it('does not collapse Data Source when refresh is clicked', () => {
    const onRefreshMetadata = jest.fn();
    renderSelector({ onRefreshMetadata });

    fireEvent.click(screen.getByRole('button', { name: 'Refresh metadata' }));

    expect(onRefreshMetadata).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Collapse data source')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByPlaceholderText('Search Table')).toBeVisible();
  });

  it('opens the ClickHouse pattern picker from the header without collapsing Data Source', () => {
    renderSelector({
      connectionType: 'clickhouse',
      selectedDatabase: 'analytics',
      selectedTable: 'orders',
      databases: [{ name: 'analytics' }],
      tables: [{ name: 'orders' }],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Add tables by pattern' }));

    expect(screen.getByRole('dialog', { name: 'Add Tables By Pattern' })).toBeInTheDocument();
    expect(screen.getByLabelText('Collapse data source')).toHaveAttribute('aria-expanded', 'true');
  });

  it('portals the Kaggle table list so Fields cannot cover it', () => {
    renderSelector({
      connectionType: 'kaggle',
      selectedTable: 'train.csv',
      tables: [{ name: 'train.csv' }, { name: 'test.csv' }, { name: 'sample_submission.csv' }],
    });

    fireEvent.mouseDown(screen.getByPlaceholderText('Search Table'));

    const listbox = screen.getByRole('listbox');
    expect(listbox).toBeVisible();
    expect(screen.getByRole('option', { name: 'test.csv' })).toBeInTheDocument();
    expect(listbox.closest('#data-source-content')).toBeNull();
  });

  const renderJoinSelector = (
    overrides: Partial<React.ComponentProps<typeof CompactMetadataSelector>> = {}
  ) =>
    render(
      <DataSourceProvider>
        <CompactMetadataSelector
          connectionType="clickhouse"
          selectedDatabase="analytics"
          selectedTable="orders"
          databases={[{ name: 'analytics' }]}
          tables={[{ name: 'orders' }, { name: 'customers' }]}
          isLoadingMetadata={false}
          metadataError={null}
          onDatabaseSelect={jest.fn()}
          onTableSelect={jest.fn()}
          onToggleJoinedTable={jest.fn()}
          {...overrides}
        />
      </DataSourceProvider>
    );

  it('opens the relationship editor from the Data Source header', () => {
    renderJoinSelector({
      suggestedJoinableTables: [],
      joinedTables: [],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Manage relationships' }));

    expect(screen.getByRole('dialog', { name: 'Manage Table Relationships' })).toBeInTheDocument();
    expect(screen.getByText(/Auto — detect relationships from schema/)).toBeInTheDocument();
  });

  it('offers Add tables by pattern unconditionally now that there is no switch mode', () => {
    renderJoinSelector();

    expect(screen.getByRole('button', { name: 'Add tables by pattern' })).toBeEnabled();
  });

  describe('Join table picker', () => {
    const threeTables = [{ name: 'orders' }, { name: 'customers' }, { name: 'products' }];
    const joinButton = () => screen.getByRole('button', { name: 'Join a table to orders' });
    const openPicker = () => fireEvent.click(joinButton());
    const pick = (table: string) => {
      openPicker();
      fireEvent.click(screen.getByRole('option', { name: table }));
    };

    // Joins live in Selected Tables; the picker stays out of the way until asked for.
    it('stays hidden in Selected Tables until the primary row join button is clicked', () => {
      renderJoinSelector({ suggestedJoinableTables: ['customers'] });

      expect(screen.queryByText('Related Tables')).not.toBeInTheDocument();
      expect(screen.queryByRole('combobox', { name: 'Join table' })).not.toBeInTheDocument();

      openPicker();

      const input = screen.getByRole('combobox', { name: 'Join table' });
      expect(input.closest('#selected-tables-list')).not.toBeNull();
      expect(input).toHaveFocus();
      expect(screen.getByRole('listbox')).toBeInTheDocument();
    });

    it('hides again on Escape', () => {
      renderJoinSelector({ suggestedJoinableTables: ['customers'] });
      openPicker();

      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Join table' }), { key: 'Escape' });

      expect(screen.queryByRole('combobox', { name: 'Join table' })).not.toBeInTheDocument();
    });

    it('hides again after a pick', () => {
      renderJoinSelector({ tables: threeTables, suggestedJoinableTables: ['customers'] });

      pick('customers');

      expect(screen.queryByRole('combobox', { name: 'Join table' })).not.toBeInTheDocument();
    });

    it('lists suggested tables first, then the rest under "define keys"', () => {
      renderJoinSelector({ tables: threeTables, suggestedJoinableTables: ['products'] });

      openPicker();

      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['products', 'customers']);
      expect(screen.getByText('Suggested')).toBeInTheDocument();
      expect(screen.getByText('Other tables — define keys first')).toBeInTheDocument();
    });

    it('leaves out the primary and tables already joined', () => {
      renderJoinSelector({ tables: threeTables, joinedTables: ['customers'] });

      openPicker();

      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['products']);
    });

    it('joins a suggested table on pick', () => {
      const onToggleJoinedTable = jest.fn();
      renderJoinSelector({ tables: threeTables, suggestedJoinableTables: ['customers'], onToggleJoinedTable });

      pick('customers');

      expect(onToggleJoinedTable).toHaveBeenCalledWith('customers');
    });

    describe('a table without known keys', () => {
      beforeEach(() => {
        (metadataApi.getTableRelationships as jest.Mock).mockResolvedValue({
          relationships: [
            { from_table: 'orders', from_columns: ['customer_id'], to_table: 'customers', to_columns: ['customer_id'], relationship_type: 'many_to_one' },
          ],
        });
      });

      beforeEach(() => {
        (metadataApi.listColumns as jest.Mock).mockResolvedValue({
          columns: [
            { name: 'customer_id', data_type: 'UInt64' },
            { name: 'product_id', data_type: 'UInt64' },
          ],
        });
        (metadataApi.checkKeyUniqueness as jest.Mock).mockResolvedValue({
          total_rows: 1, unique_keys: 1, is_unique: true, duplicate_rows: 0,
        });
      });

      const chooseColumn = async (pickerLabel: string, column: string) => {
        fireEvent.mouseDown(await screen.findByRole('combobox', { name: pickerLabel }));
        fireEvent.click(await screen.findByRole('option', { name: new RegExp(`^${column}`) }));
      };

      it('opens a key popover at the join button, not the relationships dialog', async () => {
        renderJoinSelector({ tables: threeTables, suggestedJoinableTables: ['customers'] });

        pick('products');

        const popover = screen.getByRole('dialog', { name: 'Join key for products' });
        expect(within(popover).getByText('orders → products')).toBeInTheDocument();
        expect(within(popover).getByText(/Saving switches relationships to manual/)).toBeInTheDocument();
        expect(screen.queryByRole('dialog', { name: 'Manage Table Relationships' })).not.toBeInTheDocument();
        // Auto mode: the detected set is fetched to edit on top of.
        await waitFor(() => expect(metadataApi.getTableRelationships).toHaveBeenCalledTimes(1));
      });

      it('fills the other side with the same-named column', async () => {
        renderJoinSelector({ tables: threeTables, suggestedJoinableTables: ['customers'] });
        pick('products');
        const popover = screen.getByRole('dialog', { name: 'Join key for products' });

        await chooseColumn('orders key column 1', 'product_id');

        expect(within(popover).getByRole('combobox', { name: 'products key column 1' })).toHaveValue('product_id');
        await waitFor(() => expect(within(popover).getByRole('button', { name: 'Save' })).toBeEnabled());
      });

      it('keeps Save disabled until every key pair is complete', async () => {
        (metadataApi.listColumns as jest.Mock).mockImplementation((table: string) =>
          Promise.resolve({
            columns: table === 'products'
              ? [{ name: 'id', data_type: 'UInt64' }]
              : [{ name: 'customer_id', data_type: 'UInt64' }, { name: 'product_id', data_type: 'UInt64' }],
          })
        );
        renderJoinSelector({ tables: threeTables, suggestedJoinableTables: ['customers'] });
        pick('products');
        const popover = screen.getByRole('dialog', { name: 'Join key for products' });
        const save = () => within(popover).getByRole('button', { name: 'Save' });

        await waitFor(() => expect(save()).toBeDisabled());
        await chooseColumn('orders key column 1', 'product_id');

        expect(save()).toBeDisabled();
        expect(within(popover).getByText(/Pick both columns of each key pair/)).toBeInTheDocument();
      });

      it('joins the table on save, keeping the detected relationships', async () => {
        const onToggleJoinedTable = jest.fn();
        renderJoinSelector({ tables: threeTables, suggestedJoinableTables: ['customers'], onToggleJoinedTable });
        pick('products');
        const popover = screen.getByRole('dialog', { name: 'Join key for products' });

        await chooseColumn('orders key column 1', 'product_id');
        await chooseColumn('products key column 1', 'product_id');
        fireEvent.click(within(popover).getByRole('button', { name: 'Save' }));

        expect(onToggleJoinedTable).toHaveBeenCalledTimes(1);
        expect(onToggleJoinedTable).toHaveBeenCalledWith('products');

        // The relationship set is manual now: the detected one plus the new key.
        fireEvent.click(screen.getByRole('button', { name: 'Manage relationships' }));
        const dialog = await screen.findByRole('dialog', { name: 'Manage Table Relationships' });
        expect(within(dialog).getByText(/Manual — define relationships explicitly/)).toBeInTheDocument();
        expect(within(dialog).getByRole('combobox', { name: 'Relationship 1 to table' })).toHaveValue('customers');
        expect(within(dialog).getByRole('combobox', { name: 'Relationship 2 to table' })).toHaveValue('products');
      });
    });

    describe('editing a join key', () => {
      beforeEach(() => {
        (metadataApi.getTableRelationships as jest.Mock).mockResolvedValue({
          relationships: [
            // Stored from the joined table's side; the popover reads it from the parent's.
            { from_table: 'customers', from_columns: ['id'], to_table: 'orders', to_columns: ['customer_id'], relationship_type: 'one_to_many' },
          ],
        });
        (metadataApi.listColumns as jest.Mock).mockResolvedValue({ columns: [] });
        (metadataApi.checkKeyUniqueness as jest.Mock).mockResolvedValue({
          total_rows: 30, unique_keys: 10, is_unique: false, duplicate_rows: 20,
        });
      });

      it('warns when the key repeats in both tables and every match is joined', async () => {
        (metadataApi.getTableRelationships as jest.Mock).mockResolvedValue({
          relationships: [
            { from_table: 'orders', from_columns: ['customer_id'], to_table: 'customers', to_columns: ['id'], relationship_type: 'one_to_many' },
          ],
        });
        renderJoined();
        fireEvent.click(screen.getByRole('button', { name: 'Edit join key for customers' }));

        const popover = screen.getByRole('dialog', { name: 'Join key for customers' });
        expect(await within(popover).findByText(/^This key repeats in both tables/, {}, { timeout: 3000 })).toBeInTheDocument();
        expect(within(popover).queryByText(/left out/)).not.toBeInTheDocument();
      });

      const renderJoined = (onToggleJoinedTable = jest.fn()) =>
        renderJoinSelector({
          tables: threeTables,
          joinedTables: ['customers'],
          joinDefinitions: [
            { table_name: 'customers', join_type: 'LEFT', on_conditions: ['orders.customer_id = customers.id'] },
          ],
          onToggleJoinedTable,
        });

      it('opens prefilled from the joined row, read from the parent side', async () => {
        renderJoined();

        fireEvent.click(screen.getByRole('button', { name: 'Edit join key for customers' }));

        const popover = screen.getByRole('dialog', { name: 'Join key for customers' });
        expect(await within(popover).findByRole('combobox', { name: 'orders key column 1' }))
          .toHaveValue('customer_id');
        expect(within(popover).getByRole('combobox', { name: 'customers key column 1' })).toHaveValue('id');
        expect(within(popover).getByRole('combobox', { name: 'Rows per key' })).toHaveValue('many → one');
      });

      it('does not toggle a table that is already joined', async () => {
        const onToggleJoinedTable = jest.fn();
        renderJoined(onToggleJoinedTable);
        fireEvent.click(screen.getByRole('button', { name: 'Edit join key for customers' }));
        const popover = screen.getByRole('dialog', { name: 'Join key for customers' });
        await within(popover).findByRole('combobox', { name: 'orders key column 1' });

        fireEvent.click(within(popover).getByRole('button', { name: 'Save' }));

        expect(onToggleJoinedTable).not.toHaveBeenCalled();
      });
    });

    it('disables the join button while tables are unioned, and says why', () => {
      renderJoinSelector({
        tables: threeTables,
        suggestedJoinableTables: ['customers'],
        unionTables: [{ database: 'analytics', table_name: 'orders_2025' }],
      });

      expect(joinButton()).toBeDisabled();
      expect(screen.getByLabelText(/Joins are inactive while other tables are unioned/)).toBeInTheDocument();
    });

    it('offers no join button for sources without joins', () => {
      renderSelector();

      expect(screen.queryByRole('button', { name: /^Join a table/ })).not.toBeInTheDocument();
    });
  });

  describe('adding a union while tables are joined', () => {
    const addEventsAsUnion = () => {
      fireEvent.mouseDown(screen.getByPlaceholderText('Search table'));
      fireEvent.click(screen.getByRole('option', { name: 'events' }));
      fireEvent.click(screen.getByRole('button', { name: 'Add table' }));
    };

    const renderJoined = () => {
      const onAddUnionTable = jest.fn();
      renderJoinSelector({
        joinedTables: ['customers'],
        unionTables: [],
        tablesCache: { analytics: [{ name: 'orders' }, { name: 'customers' }, { name: 'events' }] },
        onLoadTablesForDatabase: jest.fn(),
        onAddUnionTable,
      });
      return { onAddUnionTable };
    };

    it('asks first, naming the joins that go inactive', () => {
      const { onAddUnionTable } = renderJoined();

      addEventsAsUnion();

      expect(screen.getByRole('dialog', { name: 'Add as union?' })).toBeInTheDocument();
      expect(screen.getByText(/The joined table customers stays listed but inactive/))
        .toBeInTheDocument();
      expect(onAddUnionTable).not.toHaveBeenCalled();
    });

    it('adds nothing on cancel', () => {
      const { onAddUnionTable } = renderJoined();

      addEventsAsUnion();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(onAddUnionTable).not.toHaveBeenCalled();
    });

    it('adds the union once on confirm', () => {
      const { onAddUnionTable } = renderJoined();

      addEventsAsUnion();
      fireEvent.click(screen.getByRole('button', { name: 'Add union' }));

      expect(onAddUnionTable).toHaveBeenCalledTimes(1);
      expect(onAddUnionTable).toHaveBeenCalledWith('analytics', 'events');
    });
  });
});

describe('CompactMetadataSelector — add files', () => {
  const pickFiles = (container: HTMLElement, files: File[]) => {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files } });
  };

  it('shows progress while files are being added and clears it when done', async () => {
    let resolve!: () => void;
    const onAddFiles = jest.fn(() => new Promise<void>((r) => { resolve = r; }));
    const { container } = renderSelector({ onAddFiles });

    pickFiles(container, [new File(['a,b\n1,2\n'], 'second.csv', { type: 'text/csv' })]);

    expect(onAddFiles).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Adding second\.csv/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add more files' })).toBeDisabled();

    await act(async () => { resolve(); });

    expect(screen.queryByText(/Adding second\.csv/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add more files' })).toBeEnabled();
  });

  it('summarises multiple files by count', async () => {
    const onAddFiles = jest.fn(() => new Promise<void>(() => {}));
    const { container } = renderSelector({ onAddFiles });

    pickFiles(container, [
      new File(['x'], 'a.csv', { type: 'text/csv' }),
      new File(['y'], 'b.json', { type: 'application/json' }),
    ]);

    expect(await screen.findByText(/Adding 2 files/)).toBeInTheDocument();
  });

  it('reports a failed upload instead of silently dropping it', async () => {
    const onAddFiles = jest.fn(() => Promise.reject(new Error('File too large')));
    const { container } = renderSelector({ onAddFiles });

    pickFiles(container, [new File(['x'], 'big.csv', { type: 'text/csv' })]);

    expect(await screen.findByRole('alert')).toHaveTextContent('File too large');
    expect(screen.queryByText(/Adding big\.csv/)).not.toBeInTheDocument();
  });
});

describe('CompactMetadataSelector — database mirror', () => {
  const ADD_DB_LABEL = 'Add matching tables from database';

  const renderMirrorSelector = (
    overrides: Partial<React.ComponentProps<typeof CompactMetadataSelector>> = {}
  ) => {
    const onAddUnionTables = jest.fn();
    const onRemoveUnionTables = jest.fn();
    const onAddUnionTable = jest.fn();
    render(
      <DataSourceProvider>
        <CompactMetadataSelector
          connectionType="clickhouse"
          selectedDatabase="prod_us"
          selectedTable="orders"
          databases={[{ name: 'prod_us' }, { name: 'prod_eu' }]}
          tables={[{ name: 'orders' }, { name: 'events' }]}
          tablesCache={{
            prod_us: [{ name: 'orders' }, { name: 'events' }],
            prod_eu: [{ name: 'orders' }, { name: 'events' }],
          }}
          unionTables={[{ database: 'prod_us', table_name: 'events' }]}
          isLoadingMetadata={false}
          metadataError={null}
          onDatabaseSelect={jest.fn()}
          onTableSelect={jest.fn()}
          onAddUnionTable={onAddUnionTable}
          onAddUnionTables={onAddUnionTables}
          onRemoveUnionTables={onRemoveUnionTables}
          onLoadTablesForDatabase={jest.fn()}
          {...overrides}
        />
      </DataSourceProvider>
    );
    return { onAddUnionTables, onRemoveUnionTables, onAddUnionTable };
  };

  const mirrorFromProdEu = () => {
    fireEvent.mouseDown(screen.getByPlaceholderText('Database'));
    fireEvent.click(screen.getByRole('option', { name: 'prod_eu' }));
    fireEvent.click(screen.getByRole('button', { name: ADD_DB_LABEL }));
  };

  // One dispatch, not one per table: the merged-columns effect keys on
  // `unionTables` identity, so N dispatches would cost N round trips.
  it('adds the whole mirrored set in a single batched call', () => {
    const { onAddUnionTables, onAddUnionTable } = renderMirrorSelector();

    mirrorFromProdEu();

    expect(onAddUnionTables).toHaveBeenCalledTimes(1);
    expect(onAddUnionTables).toHaveBeenCalledWith([
      { database: 'prod_eu', table_name: 'orders' },
      { database: 'prod_eu', table_name: 'events' },
    ]);
    expect(onAddUnionTable).not.toHaveBeenCalled();
  });

  // Tables that landed announce themselves by appearing in Selected Tables.
  it('says nothing when everything came over', () => {
    renderMirrorSelector();

    mirrorFromProdEu();

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('badges the tables the database did not have', () => {
    renderMirrorSelector({
      tablesCache: {
        prod_us: [{ name: 'orders' }, { name: 'events' }],
        prod_eu: [{ name: 'orders' }],
      },
    });

    mirrorFromProdEu();

    const badge = screen.getByRole('status');
    expect(badge).toHaveTextContent('1 table not in prod_eu');
    // The names themselves are in the tooltip, so a wide database cannot
    // stretch the panel.
    expect(badge).toHaveAttribute('title', 'events');
  });

  it('drops the badge on its own', async () => {
    jest.useFakeTimers();
    try {
      renderMirrorSelector({
        tablesCache: {
          prod_us: [{ name: 'orders' }, { name: 'events' }],
          prod_eu: [{ name: 'orders' }],
        },
      });

      mirrorFromProdEu();
      expect(screen.getByRole('status')).toBeInTheDocument();

      act(() => {
        jest.advanceTimersByTime(6000);
      });
      act(() => {
        jest.runOnlyPendingTimers();
      });

      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('offers no undo', () => {
    const { onRemoveUnionTables } = renderMirrorSelector();

    mirrorFromProdEu();

    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(onRemoveUnionTables).not.toHaveBeenCalled();
  });

  it('hides the add-database action when no batched setter is wired', () => {
    renderMirrorSelector({ onAddUnionTables: undefined });

    expect(screen.queryByRole('button', { name: ADD_DB_LABEL })).not.toBeInTheDocument();
  });

  // The same table of another database keeps the joins: that database repeats them.
  it('adds the primary table of another database without asking, once its joined tables are checked', async () => {
    const onCheckJoinedUnion = jest.fn().mockResolvedValue(undefined);
    const { onAddUnionTables } = renderMirrorSelector({
      joinedTables: ['customers', 'products'],
      unionTables: [],
      onCheckJoinedUnion,
    });

    mirrorFromProdEu();

    await waitFor(() => expect(onAddUnionTables).toHaveBeenCalledTimes(1));
    expect(onAddUnionTables).toHaveBeenCalledWith([{ database: 'prod_eu', table_name: 'orders' }]);
    expect(onCheckJoinedUnion).toHaveBeenCalledWith([{ database: 'prod_eu', table_name: 'orders' }]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('adds nothing and says why when the other database lacks the joined tables', async () => {
    const reason = 'The joins cannot be repeated in every database: prod_eu has no table customers';
    const { onAddUnionTables } = renderMirrorSelector({
      joinedTables: ['customers'],
      unionTables: [],
      onCheckJoinedUnion: jest.fn().mockRejectedValue(new Error(reason)),
    });

    mirrorFromProdEu();

    const notice = await screen.findByText('Not added: prod_eu has no table customers');
    expect(notice.closest('[role="status"]')).toHaveAttribute('title', reason);
    expect(onAddUnionTables).not.toHaveBeenCalled();
  });

  it('asks before a union of another table makes the joins inactive, then adds on confirm', () => {
    const { onAddUnionTables } = renderMirrorSelector({
      joinedTables: ['customers', 'products'],
      unionTables: [{ database: 'prod_eu', table_name: 'orders' }],
    });

    fireEvent.mouseDown(screen.getByPlaceholderText('Search table'));
    fireEvent.click(screen.getByRole('option', { name: 'events' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add table' }));

    expect(screen.getByText(/The 2 joined tables \(customers, products\) stay/)).toBeInTheDocument();
    expect(onAddUnionTables).not.toHaveBeenCalled();
  });

  // The joins are already inactive, so there is nothing left to warn about.
  it('does not ask again once tables are unioned', () => {
    const { onAddUnionTables } = renderMirrorSelector({ joinedTables: ['customers'] });

    mirrorFromProdEu();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onAddUnionTables).toHaveBeenCalledTimes(1);
  });
});
