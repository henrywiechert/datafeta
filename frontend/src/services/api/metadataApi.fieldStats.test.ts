// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { VirtualTableDefinition } from '../../types';
import { metadataApi } from './metadataApi';

describe('getFieldStats', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const respondWith = (row: Record<string, unknown>) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ rows: [row] }) }) as any;
  };
  const sentQuery = () => JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);

  it.each(['join', 'union'] as const)('covers the rows of a %s', async (mode) => {
    respondWith({ min_value: 20, max_value: 61, row_count: 100 });
    const virtualTable: VirtualTableDefinition = {
      primary_table: 'orders', mode, joined_tables: [], union_tables: [],
    };

    await expect(metadataApi.getFieldStats('orders', 'customers.age', undefined, virtualTable))
      .resolves.toEqual({ min: 20, max: 61, rowCount: 100 });
    expect(sentQuery().virtual_table).toEqual(virtualTable);
  });

  it('reads a single table without one', async () => {
    respondWith({ min_value: 0, max_value: 5, row_count: 10 });

    await expect(metadataApi.getFieldStats('orders', 'amount')).resolves.toEqual({ min: 0, max: 5, rowCount: 10 });
    expect(sentQuery()).not.toHaveProperty('virtual_table');
  });

  it('fails for a field without values', async () => {
    respondWith({ min_value: null, max_value: null, row_count: 0 });

    await expect(metadataApi.getFieldStats('orders', 'amount')).rejects.toThrow('The field has no values');
  });

  it('points to the join keys if a join has no values for the field', async () => {
    respondWith({ min_value: null, max_value: null, row_count: 0 });
    const join: VirtualTableDefinition = {
      primary_table: 'orders', mode: 'join', joined_tables: [], union_tables: [],
    };

    await expect(metadataApi.getFieldStats('orders', 'customers.age', undefined, join)).rejects.toThrow(/join keys/);
  });
});
