// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import SelectedTablesList from './SelectedTablesList';
import { metadataApi } from '../../../services/api/metadataApi';

// The list fetches a row count and a column count per selected table. Those are
// irrelevant here and would otherwise hit the network on every render.
jest.mock('../../../services/api/metadataApi', () => ({
  metadataApi: { getRowCount: jest.fn(), listColumns: jest.fn(), checkKeyUniqueness: jest.fn() },
}));

// react-scripts enables `resetMocks`, which drops any implementation set in the
// factory above — so the stubs have to be (re)installed per test.
beforeEach(() => {
  (metadataApi.getRowCount as jest.Mock).mockResolvedValue(0);
  (metadataApi.listColumns as jest.Mock).mockResolvedValue({ columns: [] });
  (metadataApi.checkKeyUniqueness as jest.Mock).mockResolvedValue({ total_rows: 1, unique_keys: 1, is_unique: true });
});

/** Let the per-row count fetches settle so they cannot update after a test. */
const flushStats = () =>
  waitFor(() => expect(metadataApi.getRowCount).toHaveBeenCalled());

const renderList = (
  overrides: Partial<React.ComponentProps<typeof SelectedTablesList>> = {}
) => {
  const onRemoveDatabase = jest.fn();
  const onRemoveUnionTable = jest.fn();
  const onRemovePrimary = jest.fn();
  render(
    <SelectedTablesList
      primaryDatabase="prod_us"
      primaryTable="orders"
      unionTables={[
        { database: 'prod_us', table_name: 'events' },
        { database: 'prod_eu', table_name: 'orders' },
        { database: 'prod_eu', table_name: 'events' },
      ]}
      onRemovePrimary={onRemovePrimary}
      onRemoveUnionTable={onRemoveUnionTable}
      onRemoveDatabase={onRemoveDatabase}
      {...overrides}
    />
  );
  return { onRemoveDatabase, onRemoveUnionTable, onRemovePrimary };
};

describe('SelectedTablesList — remove a whole database', () => {
  it('offers the control on every row of a removable database', async () => {
    renderList();
    await flushStats();

    expect(screen.getAllByRole('button', { name: 'Remove all tables from prod_eu' })).toHaveLength(
      2
    );
  });

  it('keeps the per-table remove alongside it', async () => {
    renderList();
    await flushStats();

    // Labels are database-qualified: mirroring repeats table names across rows.
    expect(screen.getByRole('button', { name: 'Remove prod_eu.orders' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove prod_eu.events' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove prod_us.events' })).toBeInTheDocument();
  });

  // Removing every table of the primary's database would clear the primary,
  // which resets joins, unions and relationships with it.
  it('never offers it for the primary own database', async () => {
    renderList({
      unionTables: [
        { database: 'prod_us', table_name: 'events' },
        { database: 'prod_us', table_name: 'audit_log' },
      ],
    });
    await flushStats();

    expect(
      screen.queryByRole('button', { name: 'Remove all tables from prod_us' })
    ).not.toBeInTheDocument();
  });

  it('does not offer it for a database contributing a single table', async () => {
    renderList({ unionTables: [{ database: 'prod_eu', table_name: 'orders' }] });
    await flushStats();

    expect(
      screen.queryByRole('button', { name: 'Remove all tables from prod_eu' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove prod_eu.orders' })).toBeInTheDocument();
  });

  it('is hidden entirely when no handler is wired', async () => {
    renderList({ onRemoveDatabase: undefined });
    await flushStats();

    expect(
      screen.queryByRole('button', { name: 'Remove all tables from prod_eu' })
    ).not.toBeInTheDocument();
  });

  it('asks before removing, and removes nothing on cancel', async () => {
    const { onRemoveDatabase } = renderList();
    await flushStats();

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Remove all tables from prod_eu' })[0]
    );

    expect(
      screen.getByRole('dialog', { name: /Remove 2 tables from prod_eu\?/ })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onRemoveDatabase).not.toHaveBeenCalled();
  });

  it('removes exactly that database refs on confirm', async () => {
    const { onRemoveDatabase, onRemoveUnionTable } = renderList();
    await flushStats();

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Remove all tables from prod_eu' })[0]
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(onRemoveDatabase).toHaveBeenCalledTimes(1);
    expect(onRemoveDatabase).toHaveBeenCalledWith('prod_eu', [
      { database: 'prod_eu', table_name: 'orders' },
      { database: 'prod_eu', table_name: 'events' },
    ]);
    // The primary's database is untouched, and no per-table path was used.
    expect(onRemoveUnionTable).not.toHaveBeenCalled();
  });

  it('names the tables in the confirmation', async () => {
    renderList();
    await flushStats();

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Remove all tables from prod_eu' })[0]
    );

    expect(screen.getByText('orders, events')).toBeInTheDocument();
  });
});

describe('SelectedTablesList — removing the primary table', () => {
  const clickRemovePrimary = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Remove prod_us.orders' }));

  it('asks first, and removes nothing until confirmed', async () => {
    const { onRemovePrimary } = renderList();
    await flushStats();

    clickRemovePrimary();

    expect(screen.getByRole('dialog', { name: /Remove prod_us.orders\?/ })).toBeInTheDocument();
    expect(onRemovePrimary).not.toHaveBeenCalled();
  });

  it('removes it on confirm', async () => {
    const { onRemovePrimary } = renderList();
    await flushStats();

    clickRemovePrimary();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(onRemovePrimary).toHaveBeenCalledTimes(1);
  });

  it('keeps it on cancel', async () => {
    const { onRemovePrimary } = renderList();
    await flushStats();

    clickRemovePrimary();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onRemovePrimary).not.toHaveBeenCalled();
    // MUI keeps the paper mounted through the close transition.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  // SET_SELECTED_TABLE drops unions, joins, relationships and the virtual
  // table, so the dialog has to say so rather than just "are you sure".
  it('spells out everything else that goes with it', async () => {
    renderList({ joinedTables: ['customers'] });
    await flushStats();

    clickRemovePrimary();

    expect(
      screen.getByText(/3 union tables and 1 joined table go too/)
    ).toBeInTheDocument();
  });

  it('warns about the axes even with nothing else selected', async () => {
    renderList({ unionTables: [], joinedTables: [] });
    await flushStats();

    clickRemovePrimary();

    expect(screen.getByText('Fields currently on the axes become invalid.')).toBeInTheDocument();
  });
});

describe('SelectedTablesList — joined tables', () => {
  // With a secondary action MUI wraps the item in a container <li>; the item's
  // own className lands on the inner element.
  const isInactive = () =>
    !!screen
      .getByRole('button', { name: 'Remove prod_us.customers' })
      .closest('li')
      ?.querySelector('.inactive');

  it('labels a join as a left join that keeps every primary row', async () => {
    renderList({ unionTables: [], joinedTables: ['customers'], onRemoveJoinedTable: jest.fn() });
    await flushStats();

    expect(screen.getByLabelText('Left join — every orders row is kept')).toBeInTheDocument();
    expect(isInactive()).toBe(false);
  });

  // UNION mode drops the joins from the merged columns; the row must not look active.
  it('marks joins inactive while tables are unioned, and says how to restore them', async () => {
    renderList({ joinedTables: ['customers'], onRemoveJoinedTable: jest.fn() });
    await flushStats();

    expect(isInactive()).toBe(true);
    expect(screen.getByLabelText(/^Inactive join .* Remove those union tables to restore it\.$/))
      .toBeInTheDocument();
  });

  const joinDefinitions = [
    { table_name: 'customers', join_type: 'LEFT' as const, on_conditions: ['orders.customer_id = customers.customer_id'] },
    { table_name: 'regions', join_type: 'LEFT' as const, on_conditions: ['customers.region_id = regions.id'] },
  ];

  it('shows each join key under the table, and the table a chained join goes through', async () => {
    renderList({ unionTables: [], joinedTables: ['customers', 'regions'], joinDefinitions });
    await flushStats();

    expect(screen.getByText('on customer_id')).toBeInTheDocument();
    expect(screen.getByText('on region_id = id · via customers')).toBeInTheDocument();
  });

  it('warns on the row of a join whose key repeats in both tables', async () => {
    (metadataApi.checkKeyUniqueness as jest.Mock).mockResolvedValue({ total_rows: 30, unique_keys: 10, is_unique: false });
    renderList({ unionTables: [], joinedTables: ['customers'], joinDefinitions: joinDefinitions.slice(0, 1) });
    await flushStats();

    expect(await screen.findByLabelText(/^This key repeats in both tables/)).toBeInTheDocument();
  });

  it('runs no key check for a join that leaves out repeated keys', async () => {
    renderList({
      unionTables: [],
      joinedTables: ['customers'],
      joinDefinitions: [{ ...joinDefinitions[0], enforce_unique_keys: true }],
    });
    await flushStats();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(metadataApi.checkKeyUniqueness).not.toHaveBeenCalled();
  });

  it('offers to edit a join key, naming the table it hangs off', async () => {
    const onEditJoin = jest.fn();
    renderList({ unionTables: [], joinedTables: ['customers', 'regions'], joinDefinitions, onEditJoin });
    await flushStats();

    const edit = screen.getByRole('button', { name: 'Edit join key for regions' });
    fireEvent.click(edit);

    expect(onEditJoin).toHaveBeenCalledWith('regions', 'customers', edit);
  });

  it('falls back to the primary as parent before the join keys are known', async () => {
    const onEditJoin = jest.fn();
    renderList({ unionTables: [], joinedTables: ['customers'], onEditJoin });
    await flushStats();

    fireEvent.click(screen.getByRole('button', { name: 'Edit join key for customers' }));

    expect(onEditJoin).toHaveBeenCalledWith('customers', 'orders', expect.any(HTMLElement));
  });

  it('hides the edit action while the joins are inactive', async () => {
    renderList({ joinedTables: ['customers'], joinDefinitions, onEditJoin: jest.fn() });
    await flushStats();

    expect(screen.queryByRole('button', { name: 'Edit join key for customers' })).not.toBeInTheDocument();
  });

  it('drops the key line while the joins are inactive', async () => {
    renderList({ joinedTables: ['customers'], joinDefinitions });
    await flushStats();

    expect(screen.queryByText('on customer_id')).not.toBeInTheDocument();
  });

  // Each database repeats the joins with its own tables.
  it('keeps joins active when every union table is the primary table of another database', async () => {
    renderList({
      unionTables: [{ database: 'prod_eu', table_name: 'orders' }],
      joinedTables: ['customers'],
      joinDefinitions,
      onRemoveJoinedTable: jest.fn(),
      onEditJoin: jest.fn(),
    });
    await flushStats();

    expect(isInactive()).toBe(false);
    expect(screen.getByLabelText(/^Left join .* Each database joins its own tables\.$/)).toBeInTheDocument();
    expect(screen.getByText('on customer_id')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit join key for customers' })).toBeInTheDocument();
  });

});

describe('SelectedTablesList — join button', () => {
  const joinButton = () => screen.getByRole('button', { name: 'Join a table to orders' });
  const picker = (close: () => void) => (
    <button type="button" aria-label="Join table" onClick={close} />
  );

  it('keeps the picker hidden until the primary row join button is pressed', async () => {
    renderList({ unionTables: [], joinPicker: picker });
    await flushStats();

    expect(screen.queryByLabelText('Join table')).not.toBeInTheDocument();
    fireEvent.click(joinButton());
    expect(screen.getByLabelText('Join table')).toBeInTheDocument();
  });

  it('lets the picker close itself', async () => {
    renderList({ unionTables: [], joinPicker: picker });
    await flushStats();

    fireEvent.click(joinButton());
    fireEvent.click(screen.getByLabelText('Join table'));

    expect(screen.queryByLabelText('Join table')).not.toBeInTheDocument();
  });

  it('shows the picker right after the joined tables', async () => {
    renderList({
      unionTables: [],
      joinedTables: ['customers'],
      onRemoveJoinedTable: jest.fn(),
      joinPicker: picker,
    });
    await flushStats();

    fireEvent.click(joinButton());

    const rows = screen.getAllByRole('listitem');
    const indexOf = (el: HTMLElement) => rows.findIndex((row) => row.contains(el));
    expect(indexOf(screen.getByLabelText('Join table')))
      .toBe(indexOf(screen.getByRole('button', { name: 'Remove prod_us.customers' })) + 1);
  });

  it('is disabled while tables are unioned', async () => {
    renderList({ joinPicker: picker });
    await flushStats();

    expect(joinButton()).toBeDisabled();
  });

  it('is absent without a picker', async () => {
    renderList({ unionTables: [] });
    await flushStats();

    expect(screen.queryByRole('button', { name: /^Join a table/ })).not.toBeInTheDocument();
  });
});

describe('SelectedTablesList — column count', () => {
  const statOf = (name: RegExp) =>
    screen.getByRole('button', { name }).closest('li') as HTMLElement;

  // The fields carry MeasureNames/MeasureValues and the _source_* provenance
  // columns; listColumns appends the provenance columns too. Neither is a
  // column of the table, so both sources must agree on the table's own count.
  it('counts only the table own columns, from fields and from listColumns alike', async () => {
    (metadataApi.getRowCount as jest.Mock).mockResolvedValue(5);
    (metadataApi.listColumns as jest.Mock).mockResolvedValue({
      columns: [{ name: 'a' }, { name: 'b' }, { name: '_source_database' }, { name: '_source_table' }],
    });
    renderList({
      primaryDatabase: '',
      primaryTable: 'people',
      unionTables: [{ database: '', table_name: 'people_2' }],
      availableFields: [
        { columnName: 'a', type: 'dimension' },
        { columnName: 'b', type: 'measure' },
        { columnName: '_source_database', type: 'dimension' },
        { columnName: '_source_table', type: 'dimension' },
        { columnName: 'MeasureNames', type: 'dimension', isSynthetic: true },
        { columnName: 'MeasureValues', type: 'measure', isSynthetic: true },
        { columnName: 'vc', type: 'measure', is_virtual: true },
      ] as any,
    });

    // UNION fields are an untagged superset, so both rows go through listColumns.
    await waitFor(() => expect(within(statOf(/^Remove people_2$/)).getByText('5 · 2')).toBeInTheDocument());
    expect(within(statOf(/^Remove people$/)).getByText('5 · 2')).toBeInTheDocument();
  });

  it('counts a lone table from its fields without the synthetic ones', async () => {
    (metadataApi.getRowCount as jest.Mock).mockResolvedValue(5);
    renderList({
      primaryDatabase: '',
      primaryTable: 'people',
      unionTables: [],
      availableFields: [
        { columnName: 'a', type: 'dimension' },
        { columnName: 'b', type: 'measure' },
        { columnName: '_source_table', type: 'dimension' },
        { columnName: 'MeasureNames', type: 'dimension', isSynthetic: true },
      ] as any,
    });

    await waitFor(() => expect(within(statOf(/^Remove people$/)).getByText('5 · 2')).toBeInTheDocument());
    expect(metadataApi.listColumns).not.toHaveBeenCalled();
  });
});
