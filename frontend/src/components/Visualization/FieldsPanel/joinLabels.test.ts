// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { describeJoinKeys } from './joinLabels';
import type { TableJoinDefinition } from '../../../types';

const join = (table_name: string, on_conditions: string[]): TableJoinDefinition => ({
  table_name,
  join_type: 'LEFT',
  on_conditions,
});

describe('describeJoinKeys', () => {
  it('names a key once when both sides share it', () => {
    expect(
      describeJoinKeys(join('customers', ['orders.customer_id = customers.customer_id']), ['orders'])
    ).toMatchObject({ parent: 'orders', keys: 'customer_id' });
  });

  it('shows both sides when they are named differently', () => {
    expect(
      describeJoinKeys(join('customers', ['orders.cust_id = customers.id']), ['orders'])
    ).toMatchObject({ parent: 'orders', keys: 'cust_id = id' });
  });

  it('lists every column of a composite key', () => {
    expect(
      describeJoinKeys(
        join('stock', ['orders.sku = stock.sku', 'orders.site = stock.site_id']),
        ['orders']
      )
    ).toMatchObject({ parent: 'orders', keys: 'sku, site = site_id' });
  });

  it('reports the joined table a transitive join hangs off', () => {
    expect(
      describeJoinKeys(
        join('regions', ['customers.region_id = regions.region_id']),
        ['orders', 'customers']
      )
    ).toMatchObject({ parent: 'customers', keys: 'region_id' });
  });

  // ClickHouse column names can contain dots.
  it('keeps dotted column names whole', () => {
    expect(
      describeJoinKeys(join('meta', ['orders.attrs.id = meta.attrs.id']), ['orders'])
    ).toMatchObject({ parent: 'orders', keys: 'attrs.id' });
  });

  it('prefers the longest table name that matches', () => {
    expect(
      describeJoinKeys(join('x', ['orders.v2.k = x.k']), ['orders', 'orders.v2'])
    ).toMatchObject({ parent: 'orders.v2', keys: 'k' });
  });

  it('returns null without conditions', () => {
    expect(describeJoinKeys(join('customers', []), ['orders'])).toBeNull();
  });
});
