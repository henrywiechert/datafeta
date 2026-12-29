// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { TableJoinDefinition } from '../../../types';

export interface JoinKeyLabel {
  /** The table this join hangs off: the primary, or an earlier joined table. */
  parent: string | null;
  /** "customer_id", or "cust_id = id" when the two sides are named differently. */
  keys: string;
  /** The key columns of each side, in the same order. */
  parentColumns: string[];
  joinedColumns: string[];
}

/**
 * Strips the longest matching `table.` prefix. Column names may themselves
 * contain dots (ClickHouse), so splitting on '.' would cut them apart.
 */
function stripTable(side: string, tables: string[]): { table: string | null; column: string } {
  const match = tables
    .filter((t) => side.startsWith(`${t}.`))
    .sort((a, b) => b.length - a.length)[0];
  return match
    ? { table: match, column: side.slice(match.length + 1) }
    : { table: null, column: side };
}

/**
 * Reads the backend's `"<parent>.<col> = <joined>.<col>"` ON conditions back
 * into a short label. `tables` is every table that can be a parent (the
 * primary and the joined tables).
 */
export function describeJoinKeys(def: TableJoinDefinition, tables: string[]): JoinKeyLabel | null {
  if (!def.on_conditions?.length) return null;
  let parent: string | null = null;
  const parentColumns: string[] = [];
  const joinedColumns: string[] = [];
  const pairs = def.on_conditions.map((condition) => {
    const sep = condition.indexOf(' = ');
    if (sep < 0) return condition;
    const left = stripTable(condition.slice(0, sep), tables);
    const right = stripTable(condition.slice(sep + 3), [def.table_name]);
    parent = parent ?? left.table;
    parentColumns.push(left.column);
    joinedColumns.push(right.column);
    return left.column === right.column ? left.column : `${left.column} = ${right.column}`;
  });
  return { parent, keys: pairs.join(', '), parentColumns, joinedColumns };
}
