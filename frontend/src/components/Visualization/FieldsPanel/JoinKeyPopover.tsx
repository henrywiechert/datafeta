// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box, Button, CircularProgress, Popover, Typography } from '@mui/material';
import { ForeignKeyRelationship } from '../../../types';
import { apiService } from '../../../apiService';
import { useDataSource } from '../../../contexts/DataSourceContext';
import {
  connects,
  fromPairs,
  hasHalfFilledPair,
  KeyPairsEditor,
  JoinKeyNote,
  normalizeRelationship,
  orientFrom,
  RelationshipTypePicker,
  replaceRelationship,
  toPairs,
  useRelationshipKeyCheck,
  useTableColumns,
} from './relationshipControls';

export interface JoinKeyTarget {
  /** The table being joined. */
  table: string;
  /** The table it hangs off: the primary or an earlier joined table. */
  parent: string;
  anchorEl: HTMLElement;
}

interface JoinKeyPopoverProps {
  target: JoinKeyTarget | null;
  onClose: () => void;
  joinedTables: string[];
  onToggleJoin: (tableName: string) => void;
}

const captionSx = { fontSize: '0.65rem', lineHeight: 1.2, color: 'text.secondary' } as const;

/**
 * Edits the key between one table and the table it hangs off, in place.
 * Writes the relationship set the backend joins on: manual relationships are
 * edited directly; in auto mode the detected set is copied first, so saving
 * switches to manual without losing a detected relationship. Saving a key for
 * a table that is not joined yet joins it.
 */
const JoinKeyPopover: React.FC<JoinKeyPopoverProps> = ({ target, onClose, joinedTables, onToggleJoin }) => {
  const { dataSource, setCustomRelationships } = useDataSource();
  const database = dataSource.selectedDatabase;
  const custom = dataSource.customRelationships;
  const { columns, loading, ensure } = useTableColumns(database);

  /** The relationship set this edit is applied to. null while it loads. */
  const [base, setBase] = React.useState<ForeignKeyRelationship[] | null>(null);
  const [draft, setDraft] = React.useState<ForeignKeyRelationship | null>(null);

  const table = target?.table;
  const parent = target?.parent;

  React.useEffect(() => {
    setBase(null);
    setDraft(null);
    if (!table || !parent) return;
    ensure(parent);
    ensure(table);

    const start = (set: ForeignKeyRelationship[]) => {
      setBase(set);
      const existing = set.find((r) => connects(r, parent, table));
      setDraft(
        existing
          ? orientFrom(existing, parent)
          : { from_table: parent, from_columns: [], to_table: table, to_columns: [], relationship_type: 'many_to_one' }
      );
    };
    if (custom !== null) {
      start(custom);
      return;
    }
    let cancelled = false;
    apiService
      .getTableRelationships(database)
      .then((r) => !cancelled && start(r.relationships || []))
      .catch((err) => {
        console.warn('Failed to fetch heuristic relationships:', err);
        if (!cancelled) start([]);
      });
    return () => {
      cancelled = true;
    };
  }, [table, parent, custom, database, ensure]);

  const keyCheck = useRelationshipKeyCheck(database, draft, parent ?? '');
  const complete = draft ? normalizeRelationship(draft) : null;
  const halfFilled = !!draft && hasHalfFilledPair(draft);

  const handleSave = () => {
    if (!base || !complete || halfFilled || !table) return;
    setCustomRelationships(replaceRelationship(base, complete));
    if (!joinedTables.includes(table)) onToggleJoin(table);
    onClose();
  };

  return (
    <Popover
      open={!!target}
      anchorEl={target?.anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      PaperProps={{
        role: 'dialog',
        'aria-label': table ? `Join key for ${table}` : undefined,
        // Wide enough for long column names side by side, but never off-screen.
        sx: {
          width: 'min(560px, calc(100vw - 32px))',
          p: 1.5,
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          // Set the popover apart from the equally-coloured panel behind it.
          border: '1px solid var(--df-border-strong)',
          boxShadow: '0 4px 16px var(--df-shadow-medium)',
        },
      }}
    >
      <Box>
        <Typography sx={{ fontSize: '0.75rem', fontWeight: 700 }}>Join key</Typography>
        <Typography noWrap sx={captionSx}>
          {parent} → {table}
        </Typography>
      </Box>

      {!draft ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 1 }}>
          <CircularProgress size={16} />
        </Box>
      ) : (
        <>
          <KeyPairsEditor
            leftTable={draft.from_table}
            rightTable={draft.to_table}
            pairs={toPairs(draft.from_columns, draft.to_columns)}
            onChange={(pairs) => {
              const { left, right } = fromPairs(pairs);
              setDraft({ ...draft, from_columns: left, to_columns: right });
            }}
            leftColumns={columns[draft.from_table] ?? []}
            rightColumns={columns[draft.to_table] ?? []}
            leftLoading={!!loading[draft.from_table]}
            rightLoading={!!loading[draft.to_table]}
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography sx={captionSx}>Rows</Typography>
            <RelationshipTypePicker
              value={draft.relationship_type}
              onChange={(relationship_type) => setDraft({ ...draft, relationship_type })}
              label="Rows per key"
            />
          </Box>
          <JoinKeyNote {...keyCheck} />
        </>
      )}

      {custom === null && (
        <Typography sx={captionSx}>
          Saving switches relationships to manual; the detected ones are kept.
        </Typography>
      )}
      {halfFilled && (
        <Typography sx={{ ...captionSx, color: 'error.main' }}>
          Pick both columns of each key pair, or remove it.
        </Typography>
      )}

      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 0.5 }}>
        <Button size="small" onClick={onClose}>Cancel</Button>
        <Button
          size="small"
          variant="contained"
          onClick={handleSave}
          disabled={!base || !complete || halfFilled}
        >
          Save
        </Button>
      </Box>
    </Popover>
  );
};

export default JoinKeyPopover;
