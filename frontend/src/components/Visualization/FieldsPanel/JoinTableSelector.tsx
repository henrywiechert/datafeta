// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { TextField } from '@mui/material';
import Autocomplete from '@mui/material/Autocomplete';
import {
  compactAutocompleteClassName,
  compactAutocompleteListboxProps,
} from './sourcePickerShared';

interface JoinTableSelectorProps {
  primaryTable: string;
  /** Every table of the primary's database. */
  tables: string[];
  suggestedJoinableTables: string[];
  joinedTables: string[];
  /** A suggested table was picked: join it. */
  onJoin: (tableName: string) => void;
  /** A table without a known key was picked: define one before it can be joined. */
  onDefineJoin: (tableName: string) => void;
  /** Picked, dismissed with Escape, or left: hide the picker. */
  onClose: () => void;
}

type JoinOption = { table: string; suggested: boolean };

/**
 * The "Join table…" row Selected Tables shows from the primary row's join
 * button. Opens focused with the list showing. The backend only joins tables
 * it reaches through a relationship, so unsuggested tables go to `onDefineJoin`.
 */
const JoinTableSelector: React.FC<JoinTableSelectorProps> = ({
  primaryTable,
  tables,
  suggestedJoinableTables,
  joinedTables,
  onJoin,
  onDefineJoin,
  onClose,
}) => {
  const options = React.useMemo((): JoinOption[] => {
    const suggested = new Set(
      suggestedJoinableTables.filter((t) => t !== primaryTable && !joinedTables.includes(t))
    );
    const others = Array.from(new Set(tables))
      .filter((t) => t !== primaryTable && !joinedTables.includes(t) && !suggested.has(t))
      .sort();
    return [
      ...Array.from(suggested).sort().map((table) => ({ table, suggested: true })),
      ...others.map((table) => ({ table, suggested: false })),
    ];
  }, [suggestedJoinableTables, joinedTables, tables, primaryTable]);

  const handlePick = (_: unknown, option: JoinOption | null) => {
    if (!option) return;
    onClose();
    if (option.suggested) onJoin(option.table);
    else onDefineJoin(option.table);
  };

  return (
    <Autocomplete
      size="small"
      value={null}
      options={options}
      groupBy={(o) => (o.suggested ? 'Suggested' : 'Other tables — define keys first')}
      getOptionLabel={(o) => o.table}
      isOptionEqualToValue={(o, v) => o.table === v.table}
      onChange={handlePick}
      onBlur={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      openOnFocus
      autoHighlight
      className={compactAutocompleteClassName}
      ListboxProps={compactAutocompleteListboxProps}
      renderInput={(params) => (
        <TextField
          {...params}
          autoFocus
          placeholder="Join table…"
          size="small"
          inputProps={{ ...params.inputProps, 'aria-label': 'Join table' }}
        />
      )}
      noOptionsText="No other tables to join"
    />
  );
};

export default JoinTableSelector;
