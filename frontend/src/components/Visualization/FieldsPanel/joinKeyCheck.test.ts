// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { checkJoinKey, describeFinding, sidesOfJoin, sidesOfRelationship } from './joinKeyCheck';
import { metadataApi } from '../../../services/api/metadataApi';
import type { ForeignKeyRelationship } from '../../../types';

jest.mock('../../../services/api/metadataApi', () => ({
  metadataApi: { checkKeyUniqueness: jest.fn() },
}));

const check = metadataApi.checkKeyUniqueness as jest.Mock;

/** Rows and distinct keys per table. */
const withKeys = (counts: Record<string, [number, number]>) =>
  check.mockImplementation(async (_db: string, table: string) => {
    const [total_rows, unique_keys] = counts[table];
    return { total_rows, unique_keys, is_unique: total_rows === unique_keys };
  });

const sides = (relationship_type: ForeignKeyRelationship['relationship_type']) =>
  sidesOfRelationship({
    from_table: 'load', from_columns: ['frame'],
    to_table: 'sched', to_columns: ['frame_no'],
    relationship_type,
  });

const checkedTables = () => check.mock.calls.map(([, table]) => table);

describe('checkJoinKey', () => {
  it.each(['one_to_many', 'many_to_many'] as const)(
    'finds multiplied rows when the key of a %s join repeats in both tables',
    async (type) => {
      withKeys({ load: [205974, 22083], sched: [32729328, 22150] });

      const finding = await checkJoinKey('db', sides(type));

      // A row counts once per matching row of the other table.
      expect(describeFinding(finding)).toBe(
        'This key repeats in both tables: a sched row counts about 9.3 times and ' +
        'a load row counts about 1,478 times, so sums and counts are too high. ' +
        'Add a key column that tells the rows apart.'
      );
    }
  );

  it('is content with one unique side, and then skips the other table', async () => {
    withKeys({ load: [10, 10], sched: [100, 10] });

    expect(await checkJoinKey('db', sides('one_to_many'))).toEqual({ kind: 'unique', table: 'load' });
    expect(checkedTables()).toEqual(['load']);
  });

  it('accepts a key that is unique only in the joined table', async () => {
    withKeys({ load: [100, 10], sched: [10, 10] });

    expect(await checkJoinKey('db', sides('one_to_many'))).toEqual({ kind: 'unique', table: 'sched' });
  });

  it.each(['many_to_one', 'one_to_one'] as const)('reports rows left out of a %s join', async (type) => {
    withKeys({ load: [100, 10], sched: [100, 10] });

    expect(await checkJoinKey('db', sides(type))).toEqual({ kind: 'left-out', table: 'sched' });
    expect(checkedTables()).toEqual(['sched']);
  });

  it('gives no factor for a few repeated keys', async () => {
    withKeys({ load: [101, 100], sched: [300, 100] });

    expect(describeFinding(await checkJoinKey('db', sides('many_to_many'))))
      .toContain('some sched rows count more than once and a load row counts about 3 times');
  });
});

describe('sidesOfJoin', () => {
  it('reads both sides from the ON conditions, with dots in column names', () => {
    expect(sidesOfJoin(
      {
        table_name: 'sched',
        join_type: 'LEFT',
        on_conditions: ['load.frame = sched.frame_no', 'load.a.b = sched.sched.b'],
        enforce_unique_keys: false,
      },
      'load',
      ['load', 'sched']
    )).toEqual({
      parent: { table: 'load', columns: ['frame', 'a.b'] },
      joined: { table: 'sched', columns: ['frame_no', 'sched.b'] },
      leavesOutRepeated: false,
    });
  });
});
