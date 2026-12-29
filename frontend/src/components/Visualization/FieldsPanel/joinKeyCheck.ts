// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Does a join key repeat, and what does that do to the joined rows?
 *
 * The backend leaves out rows with a repeated key where the relationship says that the
 * joined table has one row per key. Otherwise it joins every match, and a key that
 * repeats in both tables multiplies the rows of both.
 */
import React from 'react';
import type { ForeignKeyRelationship, TableJoinDefinition } from '../../../types';
import { metadataApi } from '../../../services/api/metadataApi';
import { describeJoinKeys } from './joinLabels';

interface KeySide {
  table: string;
  columns: string[];
}

export interface JoinSides {
  /** The table the join hangs off: the primary, or an earlier joined table. */
  parent: KeySide;
  joined: KeySide;
  /** The backend leaves out the rows of `joined` whose key repeats. */
  leavesOutRepeated: boolean;
}

export type JoinKeyFinding =
  | { kind: 'unique'; table: string }
  | { kind: 'left-out'; table: string }
  /** `times`: how often a row of the table counts on average, once it has a match. */
  | { kind: 'multiplied'; joined: { table: string; times: number }; parent: { table: string; times: number } };

/** The sides of a relationship that is already read from the parent's side. */
export function sidesOfRelationship(r: ForeignKeyRelationship): JoinSides {
  return {
    parent: { table: r.from_table, columns: r.from_columns },
    joined: { table: r.to_table, columns: r.to_columns },
    leavesOutRepeated: r.relationship_type === 'many_to_one' || r.relationship_type === 'one_to_one',
  };
}

/** The sides of an active join. `parents` is every table a join can hang off. */
export function sidesOfJoin(def: TableJoinDefinition, primaryTable: string, parents: string[]): JoinSides | null {
  const keys = describeJoinKeys(def, parents);
  // A condition that could not be read would make the rest of the key look less unique.
  if (!keys || keys.joinedColumns.length !== def.on_conditions.length) return null;
  return {
    parent: { table: keys.parent ?? primaryTable, columns: keys.parentColumns },
    joined: { table: def.table_name, columns: keys.joinedColumns },
    leavesOutRepeated: !!def.enforce_unique_keys,
  };
}

export async function checkJoinKey(
  database: string,
  { parent, joined, leavesOutRepeated }: JoinSides,
  signal?: AbortSignal
): Promise<JoinKeyFinding> {
  const check = (side: KeySide) => metadataApi.checkKeyUniqueness(database, side.table, side.columns, signal);

  if (leavesOutRepeated) {
    const { is_unique } = await check(joined);
    return { kind: is_unique ? 'unique' : 'left-out', table: joined.table };
  }
  // One unique side is enough. The parent is often the smaller table, so it goes first.
  const parentKeys = await check(parent);
  if (parentKeys.is_unique) return { kind: 'unique', table: parent.table };
  const joinedKeys = await check(joined);
  if (joinedKeys.is_unique) return { kind: 'unique', table: joined.table };
  return {
    kind: 'multiplied',
    joined: { table: joined.table, times: parentKeys.total_rows / parentKeys.unique_keys },
    parent: { table: parent.table, times: joinedKeys.total_rows / joinedKeys.unique_keys },
  };
}

function describeTimes({ table, times }: { table: string; times: number }): string {
  if (times < 1.5) return `some ${table} rows count more than once`;
  const rounded = times.toLocaleString('en-US', { maximumFractionDigits: times < 10 ? 1 : 0 });
  return `a ${table} row counts about ${rounded} times`;
}

export function describeFinding(finding: JoinKeyFinding): string {
  switch (finding.kind) {
    case 'unique':
      return `Keys unique in ${finding.table}`;
    case 'left-out':
      return `Keys repeat in ${finding.table}. All its rows with a repeated key are left out of the join.`;
    case 'multiplied':
      return (
        `This key repeats in both tables: ${describeTimes(finding.joined)} and ` +
        `${describeTimes(finding.parent)}, so sums and counts are too high. ` +
        'Add a key column that tells the rows apart.'
      );
  }
}

/** Checks the key after `delayMs` without a change. `sides` null: nothing to check. */
export function useJoinKeyCheck(database: string, sides: JoinSides | null, delayMs = 0) {
  const [finding, setFinding] = React.useState<JoinKeyFinding | null>(null);
  const [checking, setChecking] = React.useState(false);
  const sidesKey = sides ? JSON.stringify(sides) : '';

  React.useEffect(() => {
    setFinding(null);
    setChecking(false);
    if (!sidesKey) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setChecking(true);
      try {
        const result = await checkJoinKey(database, JSON.parse(sidesKey), controller.signal);
        if (!controller.signal.aborted) setFinding(result);
      } catch (err) {
        if (!controller.signal.aborted) console.warn('Join key check failed:', err);
      } finally {
        if (!controller.signal.aborted) setChecking(false);
      }
    }, delayMs);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [database, sidesKey, delayMs]);

  return { finding, checking };
}
