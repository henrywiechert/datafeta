// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import {
  Box,
  Collapse,
  IconButton,
  List,
  ListItem,
  ListItemSecondaryAction,
  ListItemText,
  Tooltip,
  Typography,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import AddLinkIcon from '@mui/icons-material/AddLink';
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import type { Field, TableJoinDefinition } from '../../../types';
import { formatCompactCount } from '../../../utils/compactCount';
import { SOURCE_PROVENANCE_COLUMNS } from '../../../utils/syntheticFields';
import { joinsApplyToUnion } from '../../../utils/schemaValidation';
import ConfirmActionDialog, { PendingConfirm } from './ConfirmActionDialog';
import { describeFinding, JoinSides, sidesOfJoin, useJoinKeyCheck } from './joinKeyCheck';
import { describeJoinKeys } from './joinLabels';
import styles from './SelectedTablesList.module.css';

type UnionTableRef = { database: string; table_name: string };

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

interface SelectedTablesListProps {
  primaryDatabase: string;
  primaryTable: string;
  unionTables: UnionTableRef[];
  joinedTables?: string[];
  /** The active virtual table's joins; supplies each J row's key line. */
  joinDefinitions?: TableJoinDefinition[];
  /**
   * The "Join table…" picker. When given, the primary row gets a join button
   * that shows it as a row right after the joined tables; `close` hides it again.
   * `joinButton` is that button, for anchoring what the picker opens next.
   */
  joinPicker?: (close: () => void, joinButton: HTMLElement | null) => React.ReactNode;
  /** Edit a join's key. `parent` is the table the join hangs off. */
  onEditJoin?: (table: string, parent: string, anchorEl: HTMLElement) => void;
  availableFields?: Field[];
  onRemovePrimary: () => void;
  onRemoveUnionTable: (database: string, tableName: string) => void;
  onRemoveJoinedTable?: (tableName: string) => void;
  /**
   * Remove every selected table of one database in a single step. Omit to hide
   * the control. Never offered for the primary's own database: that would clear
   * the primary and reset joins, unions and relationships with it.
   */
  onRemoveDatabase?: (database: string, tables: UnionTableRef[]) => void;
}

// ── Shared types ──────────────────────────────────────────────────────

type StatValue = 'loading' | 'error' | number;
type RowTarget = { key: string; table: string; database?: string };

// ── Column counting from field attribution ────────────────────────────

/**
 * A column of the table itself. Excludes virtual columns, the synthetic
 * MeasureNames/MeasureValues pair and the `_source_*` provenance columns, so a
 * table counts the same whether that count comes from the fields or from
 * listColumns (which also appends the provenance columns).
 */
const isTableColumn = (f: Field) =>
  !f.is_virtual && !f.isSynthetic && !SOURCE_PROVENANCE_COLUMNS.has(f.columnName);

function countColumnsForTable(
  availableFields: Field[] | undefined,
  tableName: string,
  primaryTableName: string,
  hasSecondaryTables: boolean
): number | undefined {
  if (!availableFields?.length) return undefined;
  const physical = availableFields.filter(isTableColumn);
  if (physical.length === 0) return undefined;

  const tagged = physical.filter((f) => f.sourceTable);
  if (tagged.length > 0) {
    const n = physical.filter((f) => f.sourceTable === tableName).length;
    return n > 0 ? n : undefined;
  }

  // Untagged fields: only valid for true single-table mode.
  // In UNION mode fields are untagged but physical.length is the merged
  // superset — not any individual table's count — so we must fall through
  // to the per-table listColumns fetch.
  if (hasSecondaryTables) return undefined;
  return tableName === primaryTableName ? physical.length : undefined;
}

// ── Generic parallel-fetch hook (shared by row counts & column counts) ─

function useParallelFetch<T>(
  targets: RowTarget[],
  fetchFn: (
    api: typeof import('../../../services/api/metadataApi')['metadataApi'],
    target: RowTarget,
    signal: AbortSignal
  ) => Promise<T>,
  /** Extra key that triggers re-fetch even if targets haven't changed. */
  extraKey: string = ''
): Record<string, StatValue> {
  const [state, setState] = React.useState<Record<string, StatValue>>({});

  const targetsKey = React.useMemo(
    () => JSON.stringify([...targets].sort((a, b) => a.key.localeCompare(b.key))),
    [targets]
  );

  React.useEffect(() => {
    if (targets.length === 0) {
      setState({});
      return;
    }

    const ac = new AbortController();
    const loading: Record<string, StatValue> = {};
    targets.forEach((t) => { loading[t.key] = 'loading'; });
    setState(loading);

    (async () => {
      const { metadataApi } = await import('../../../services/api/metadataApi');
      if (ac.signal.aborted) return;

      targets.forEach((target) => {
        fetchFn(metadataApi, target, ac.signal)
          .then((value) => {
            if (ac.signal.aborted) return;
            setState((prev) => ({ ...prev, [target.key]: value as number }));
          })
          .catch((err: Error) => {
            if (err.name === 'AbortError' || ac.signal.aborted) return;
            setState((prev) => ({ ...prev, [target.key]: 'error' }));
          });
      });
    })();

    return () => ac.abort();
    // targets mirrored by targetsKey; additional invalidation via extraKey
    // REASON: targets array reference changes every render but targetsKey is a stable string summary; depending on targets directly would refetch endlessly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetsKey, extraKey]);

  return state;
}

// ── Row-count and column-count hooks ──────────────────────────────────

function useTableRowStats(targets: RowTarget[]): Record<string, StatValue> {
  return useParallelFetch(targets, (api, { table, database }, signal) =>
    api.getRowCount(table, database || undefined, undefined, undefined, undefined, signal)
  );
}

function useColumnCounts(
  targets: RowTarget[],
  availableFields: Field[] | undefined,
  primaryTableName: string,
  hasSecondaryTables: boolean
): Record<string, StatValue> {
  /** Stable key that changes only when field-to-table attribution actually changes. */
  const fieldsKey = React.useMemo(() => {
    if (!availableFields?.length) return 'empty';
    const physical = availableFields.filter(isTableColumn);
    if (physical.length === 0) return 'empty';
    if (!physical.some((f) => f.sourceTable)) return 'untagged';
    return physical
      .map((f) => `${f.columnName}\0${f.sourceTable ?? ''}`)
      .sort()
      .join('\n');
  }, [availableFields]);

  const needFetch = React.useMemo(
    () => targets.filter(
      (t) => countColumnsForTable(availableFields, t.table, primaryTableName, hasSecondaryTables) === undefined
    ),
    // fieldsKey is a stable derivative of availableFields
    // REASON: availableFields excluded — fieldsKey already captures the only attribute that affects this memo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [targets, primaryTableName, hasSecondaryTables, fieldsKey]
  );

  return useParallelFetch(
    needFetch,
    (api, { table, database }, signal) =>
      api.listColumns(table, database || undefined, signal).then(
        (r) => r.columns?.filter((c) => !SOURCE_PROVENANCE_COLUMNS.has(c.name)).length ?? 0
      ),
    fieldsKey
  );
}

// ── Presentational helpers ────────────────────────────────────────────

function StatLabel({ rowStat, colCount, colLoading }: {
  rowStat?: StatValue;
  colCount?: number;
  colLoading?: boolean;
}) {
  const rowLabel = rowStat === 'loading' || rowStat === undefined ? '…'
    : rowStat === 'error' ? '—'
    : formatCompactCount(rowStat);
  const colLabel = colLoading ? '…' : colCount === undefined ? '—' : formatCompactCount(colCount);

  const colTitle = colLoading ? 'Loading…' : colCount !== undefined ? `${colCount} columns` : '— columns';
  const title = typeof rowStat === 'number'
    ? `${rowStat.toLocaleString()} rows · ${colTitle}`
    : rowStat === 'loading'
      ? `Loading… · ${colTitle}`
      : `— rows · ${colTitle}`;

  return (
    <Tooltip title={title} placement="left">
      <span className={styles.stats}>{rowLabel} · {colLabel}</span>
    </Tooltip>
  );
}

type BadgeVariant = 'P' | 'J' | 'U';
const badgeClasses: Record<BadgeVariant, string> = {
  P: styles.badgeP,
  J: styles.badgeJ,
  U: styles.badgeU,
};
const badgeTooltips: Record<BadgeVariant, string> = {
  P: 'Primary',
  J: 'Join',
  U: 'Union',
};

/**
 * Warns where a join multiplies rows. The backend leaves out repeated keys of the
 * other joins, so they need no check.
 */
function JoinKeyWarning({ database, sides }: { database: string; sides: JoinSides }) {
  const { finding } = useJoinKeyCheck(database, sides.leavesOutRepeated ? null : sides);
  if (finding?.kind !== 'multiplied') return null;
  const text = describeFinding(finding);
  return (
    <Tooltip title={text}>
      <WarningAmberIcon
        color="warning"
        role="img"
        aria-hidden={false}
        aria-label={text}
        sx={{ fontSize: '0.9rem', flexShrink: 0 }}
      />
    </Tooltip>
  );
}

function TableRow({
  badge,
  badgeTitle,
  inactive = false,
  nested = false,
  detail,
  joinSides,
  database,
  table,
  primaryTableName,
  hasSecondaryTables,
  availableFields,
  rowStat,
  statKey,
  fetchedCols,
  onRemove,
  onRemoveDatabase,
  removeDatabaseCount,
  onJoin,
  joinBlockedReason,
  joinButtonRef,
  onEdit,
}: {
  badge: BadgeVariant;
  badgeTitle?: string;
  /** Listed but not part of the query (a join while tables are unioned). */
  inactive?: boolean;
  /** Drawn under the primary. A joined table is in the primary's database, so no DB line. */
  nested?: boolean;
  /** Second line under the table name (a join's key). */
  detail?: string;
  /** The join's key, to warn if it repeats in both tables (joined rows only). */
  joinSides?: JoinSides | null;
  database: string;
  table: string;
  primaryTableName: string;
  hasSecondaryTables: boolean;
  availableFields?: Field[];
  rowStat?: StatValue;
  statKey: string;
  fetchedCols: Record<string, StatValue>;
  onRemove?: () => void;
  onRemoveDatabase?: () => void;
  removeDatabaseCount?: number;
  /** Shows the join picker (primary row only). */
  onJoin?: () => void;
  /** Disables the join action, with this as its tooltip. */
  joinBlockedReason?: string | null;
  joinButtonRef?: React.Ref<HTMLButtonElement>;
  /** Edit this join's key (joined rows only). */
  onEdit?: (anchorEl: HTMLElement) => void;
}) {
  const hasDb = !!database;
  const hasTwoActions = !!onRemove && (!!onRemoveDatabase || !!onJoin || !!onEdit);
  const fromFields = countColumnsForTable(availableFields, table, primaryTableName, hasSecondaryTables);
  const fetched = fetchedCols[statKey];
  const colCount = fromFields ?? (typeof fetched === 'number' ? fetched : undefined);
  const colLoading = fromFields === undefined && fetched === 'loading';

  return (
    <ListItem
      divider
      className={`${styles.listItem} ${hasTwoActions ? styles.listItemTwoActions : ''} ${inactive ? styles.inactive : ''}`}
    >
      <ListItemText
        disableTypography
        className={styles.listItemText}
        primary={
          <Box className={styles.row}>
            {nested && <span className={styles.connector} aria-hidden>└</span>}
            <Tooltip title={badgeTitle ?? badgeTooltips[badge]}>
              <span className={`${styles.badge} ${badgeClasses[badge]}`}>{badge}</span>
            </Tooltip>
            <Box className={styles.nameAndStats}>
              <Box className={styles.names}>
                {hasDb && !nested && (
                  <Typography component="span" className={styles.dbLine} noWrap title={database}>
                    {database}
                  </Typography>
                )}
                <Typography component="span" className={styles.tableLine} noWrap title={table}>
                  {table}
                </Typography>
                {detail && (
                  <Typography component="span" className={styles.dbLine} noWrap title={detail}>
                    {detail}
                  </Typography>
                )}
              </Box>
              {joinSides && <JoinKeyWarning database={database} sides={joinSides} />}
              <StatLabel rowStat={rowStat} colCount={colCount} colLoading={colLoading} />
            </Box>
          </Box>
        }
      />
      {(onRemove || onRemoveDatabase || onJoin || onEdit) && (
        <ListItemSecondaryAction className={styles.secondaryAction}>
          {onEdit && (
            <Tooltip title="Edit join key">
              <IconButton
                size="small"
                aria-label={`Edit join key for ${table}`}
                onClick={(e) => onEdit(e.currentTarget)}
                sx={{ padding: '2px' }}
              >
                <KeyOutlinedIcon sx={{ fontSize: '1rem' }} />
              </IconButton>
            </Tooltip>
          )}
          {onJoin && (
            <Tooltip title={joinBlockedReason ?? 'Join a table'}>
              <span>
                <IconButton
                  ref={joinButtonRef}
                  size="small"
                  aria-label={`Join a table to ${table}`}
                  onClick={onJoin}
                  disabled={!!joinBlockedReason}
                  sx={{ padding: '2px' }}
                >
                  <AddLinkIcon sx={{ fontSize: '1rem' }} />
                </IconButton>
              </span>
            </Tooltip>
          )}
          {onRemoveDatabase && (
            <Tooltip
              title={`Remove all ${removeDatabaseCount} tables from ${database}`}
            >
              <IconButton
                size="small"
                aria-label={`Remove all tables from ${database}`}
                onClick={onRemoveDatabase}
                sx={{ padding: '2px' }} 
              >
                <DeleteSweepIcon sx={{ fontSize: '1rem' }} />
              </IconButton>
            </Tooltip>
          )}
          {onRemove && (
            <Tooltip title={`Remove ${hasDb ? `${database}.` : ''}${table}`}>
              <IconButton
                size="small"
                edge="end"
                // Qualified: mirroring a database puts the same table name on
                // several rows, so the bare name is not a unique label.
                aria-label={hasDb ? `Remove ${database}.${table}` : `Remove ${table}`}
                onClick={onRemove}
                sx={{ padding: '2px' }}
              >
                <DeleteOutlineIcon sx={{ fontSize: '1rem' }} />
              </IconButton>
            </Tooltip>
          )}
        </ListItemSecondaryAction>
      )}
    </ListItem>
  );
}

// ── Main component ────────────────────────────────────────────────────

const SelectedTablesList: React.FC<SelectedTablesListProps> = ({
  primaryDatabase,
  primaryTable,
  unionTables,
  joinedTables = [],
  joinDefinitions,
  joinPicker,
  onEditJoin,
  availableFields,
  onRemovePrimary,
  onRemoveUnionTable,
  onRemoveJoinedTable,
  onRemoveDatabase,
}) => {
  const [expanded, setExpanded] = React.useState(true);
  const [pendingConfirm, setPendingConfirm] = React.useState<PendingConfirm | null>(null);
  const hasPrimary = !!primaryTable;
  const hasAny = hasPrimary || unionTables.length > 0 || joinedTables.length > 0;

  const sortedJoined = React.useMemo(
    () => [...joinedTables].sort((a, b) => a.localeCompare(b)),
    [joinedTables]
  );

  const joinKeys = React.useMemo(() => {
    const keys = new Map<string, { line: string; parent: string; sides: JoinSides | null }>();
    const parents = [primaryTable, ...joinedTables];
    joinDefinitions?.forEach((def) => {
      const label = describeJoinKeys(def, parents);
      if (!label) return;
      const parent = label.parent ?? primaryTable;
      const via = parent !== primaryTable ? ` · via ${parent}` : '';
      keys.set(def.table_name, {
        line: `on ${label.keys}${via}`,
        parent,
        sides: sidesOfJoin(def, primaryTable, parents),
      });
    });
    return keys;
  }, [joinDefinitions, primaryTable, joinedTables]);

  const rowTargets = React.useMemo((): RowTarget[] => {
    if (!hasAny) return [];
    const out: RowTarget[] = [];
    if (hasPrimary) {
      out.push({ key: 'primary', table: primaryTable, database: primaryDatabase || undefined });
    }
    sortedJoined.forEach((t) => {
      out.push({ key: `join:${t}`, table: t, database: primaryDatabase || undefined });
    });
    unionTables.forEach((u) => {
      out.push({ key: `union:${u.database}:${u.table_name}`, table: u.table_name, database: u.database || undefined });
    });
    return out;
  }, [hasAny, hasPrimary, primaryTable, primaryDatabase, sortedJoined, unionTables]);

  /**
   * Union members grouped by database, for the per-database remove.
   * The primary's own database is excluded (see the prop docs), and so is any
   * database contributing a single table — there the row's own remove icon
   * already does exactly this, without a confirmation step.
   */
  const removableDatabases = React.useMemo(() => {
    if (!onRemoveDatabase) return new Map<string, UnionTableRef[]>();
    const grouped = new Map<string, UnionTableRef[]>();
    unionTables.forEach((ut) => {
      if (!ut.database || ut.database === primaryDatabase) return;
      const existing = grouped.get(ut.database);
      if (existing) existing.push(ut);
      else grouped.set(ut.database, [ut]);
    });
    grouped.forEach((tables, database) => {
      if (tables.length < 2) grouped.delete(database);
    });
    return grouped;
  }, [onRemoveDatabase, unionTables, primaryDatabase]);

  /**
   * Clearing the primary is the most destructive action in the panel:
   * SET_SELECTED_TABLE also drops every union and join, the detected
   * relationships and the merged virtual table, and leaves axis fields invalid.
   */
  const requestRemovePrimary = React.useCallback(() => {
    const alsoLost = [
      unionTables.length > 0 ? plural(unionTables.length, 'union table') : '',
      joinedTables.length > 0 ? plural(joinedTables.length, 'joined table') : '',
    ].filter(Boolean);

    setPendingConfirm({
      title: `Remove ${primaryDatabase ? `${primaryDatabase}.` : ''}${primaryTable}?`,
      detail: alsoLost.length > 0
        ? `This clears the whole selection — ${alsoLost.join(' and ')} go too, along with table relationships. Fields on the axes become invalid.`
        : 'Fields currently on the axes become invalid.',
      onConfirm: onRemovePrimary,
    });
  }, [unionTables.length, joinedTables.length, primaryDatabase, primaryTable, onRemovePrimary]);

  const hasSecondaryTables = sortedJoined.length > 0 || unionTables.length > 0;
  // A union table other than the primary table of another database drops the
  // joins (see joinsApplyToUnion); they come back once it is removed.
  const joinsInactive = !joinsApplyToUnion(primaryTable, unionTables);
  const joinBadgeTitle = joinsInactive
    ? 'Inactive join — joins are ignored while other tables are unioned. Remove those union tables to restore it.'
    : unionTables.length > 0
      ? `Left join — every ${primaryTable} row is kept. Each database joins its own tables.`
      : `Left join — every ${primaryTable} row is kept`;

  const [joinPickerOpen, setJoinPickerOpen] = React.useState(false);
  const joinButtonRef = React.useRef<HTMLButtonElement>(null);
  const closeJoinPicker = React.useCallback(() => setJoinPickerOpen(false), []);
  // A picker left open must not survive into a different selection, or reopen
  // on its own once the unions that blocked it are removed.
  React.useEffect(() => {
    setJoinPickerOpen(false);
  }, [primaryTable, joinsInactive]);
  const rowStats = useTableRowStats(rowTargets);
  const fetchedCols = useColumnCounts(rowTargets, availableFields, primaryTable, hasSecondaryTables);

  if (!hasAny) return null;

  const entryCount = (hasPrimary ? 1 : 0) + sortedJoined.length + unionTables.length;

  return (
    <Box className={styles.container}>
      <Box className={styles.header}>
        <Typography
          variant="subtitle2"
          fontWeight="bold"
          align="left"
          className={styles.sectionTitle}
          component="span"
        >
          Selected Tables
          {!expanded && (
            <Typography component="span" variant="caption" className={styles.collapsedCount}>
              {' '}({entryCount})
            </Typography>
          )}
        </Typography>
        <IconButton
          size="small"
          onClick={() => setExpanded((e) => !e)}
          className={styles.expandButton}
          aria-expanded={expanded}
          aria-controls="selected-tables-list"
          aria-label={expanded ? 'Collapse selected tables' : 'Expand selected tables'}
        >
          {expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
        </IconButton>
      </Box>

      <Collapse in={expanded}>
        <List dense disablePadding className={styles.list} id="selected-tables-list">
          {hasPrimary && (
            <TableRow
              key="primary"
              badge="P"
              database={primaryDatabase}
              table={primaryTable}
              primaryTableName={primaryTable}
              hasSecondaryTables={hasSecondaryTables}
              availableFields={availableFields}
              rowStat={rowStats.primary}
              statKey="primary"
              fetchedCols={fetchedCols}
              onRemove={requestRemovePrimary}
              // Opens only: pressing it blurs an open picker, which already closes it.
              onJoin={joinPicker ? () => setJoinPickerOpen(true) : undefined}
              joinButtonRef={joinButtonRef}
              joinBlockedReason={
                joinsInactive
                  ? 'Joins are inactive while other tables are unioned. Remove those union tables to join.'
                  : null
              }
            />
          )}

          {sortedJoined.map((tableName) => (
            <TableRow
              key={`join:${tableName}`}
              badge="J"
              badgeTitle={joinBadgeTitle}
              inactive={joinsInactive}
              nested
              detail={joinsInactive ? undefined : joinKeys.get(tableName)?.line}
              joinSides={joinsInactive ? undefined : joinKeys.get(tableName)?.sides}
              onEdit={
                onEditJoin && !joinsInactive
                  ? (anchorEl) => onEditJoin(tableName, joinKeys.get(tableName)?.parent ?? primaryTable, anchorEl)
                  : undefined
              }
              database={primaryDatabase}
              table={tableName}
              primaryTableName={primaryTable}
              hasSecondaryTables={hasSecondaryTables}
              availableFields={availableFields}
              rowStat={rowStats[`join:${tableName}`]}
              statKey={`join:${tableName}`}
              fetchedCols={fetchedCols}
              onRemove={onRemoveJoinedTable ? () => onRemoveJoinedTable(tableName) : undefined}
            />
          ))}

          {hasPrimary && joinPicker && joinPickerOpen && !joinsInactive && (
            <ListItem divider className={`${styles.listItem} ${styles.pickerItem}`}>
              <Box className={styles.row}>
                <span className={styles.connector} aria-hidden>└</span>
                <Box sx={{ flex: 1, minWidth: 0 }}>{joinPicker(closeJoinPicker, joinButtonRef.current)}</Box>
              </Box>
            </ListItem>
          )}

          {unionTables.map((t) => {
            const key = `union:${t.database}:${t.table_name}`;
            const siblings = removableDatabases.get(t.database);
            return (
              <TableRow
                key={key}
                badge="U"
                database={t.database}
                table={t.table_name}
                primaryTableName={primaryTable}
                hasSecondaryTables={hasSecondaryTables}
                availableFields={availableFields}
                rowStat={rowStats[key]}
                statKey={key}
                fetchedCols={fetchedCols}
                onRemove={() => onRemoveUnionTable(t.database, t.table_name)}
                onRemoveDatabase={
                  siblings
                    ? () =>
                        setPendingConfirm({
                          title: `Remove ${plural(siblings.length, 'table')} from ${t.database}?`,
                          detail: siblings.map((u) => u.table_name).join(', '),
                          onConfirm: () => onRemoveDatabase?.(t.database, siblings),
                        })
                    : undefined
                }
                removeDatabaseCount={siblings?.length}
              />
            );
          })}
        </List>
      </Collapse>

      <ConfirmActionDialog pending={pendingConfirm} onClose={() => setPendingConfirm(null)} />
    </Box>
  );
};

export default SelectedTablesList;
