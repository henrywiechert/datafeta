// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Building blocks shared by the per-join key popover (JoinKeyPopover) and the
 * Manage relationships dialog (RelationshipEditor).
 */
import React from 'react';
import { Box, Button, CircularProgress, IconButton, TextField, Typography } from '@mui/material';
import Autocomplete from '@mui/material/Autocomplete';
import Popper, { PopperProps } from '@mui/material/Popper';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { ForeignKeyRelationship } from '../../../types';
import { apiService } from '../../../apiService';
import { metadataApi } from '../../../services/api/metadataApi';
import { compactAutocompleteClassName, compactAutocompleteListboxProps } from './sourcePickerShared';

export type RelationshipType = ForeignKeyRelationship['relationship_type'];

export interface ColumnInfo {
  name: string;
  data_type: string;
}

/** One key column on each side; a composite key is several pairs. */
export type KeyPair = { left: string; right: string };

// ── Relationship helpers ──────────────────────────────────────────────

/**
 * The backend pairs `from_columns[i]` with `to_columns[i]`. Editing them as
 * pairs makes an unbalanced key impossible to enter; a row with one side left
 * empty is shown as half-filled instead.
 */
export function toPairs(left: string[], right: string[]): KeyPair[] {
  const n = Math.max(left.length, right.length, 1);
  return Array.from({ length: n }, (_, i) => ({ left: left[i] ?? '', right: right[i] ?? '' }));
}

export function fromPairs(pairs: KeyPair[]): { left: string[]; right: string[] } {
  return { left: pairs.map((p) => p.left), right: pairs.map((p) => p.right) };
}

export const isHalfFilled = (p: KeyPair) => !!p.left !== !!p.right;

export const hasHalfFilledPair = (r: ForeignKeyRelationship) =>
  toPairs(r.from_columns, r.to_columns).some(isHalfFilled);

/** The column named like `name` (exact, else ignoring case), or '' when there is none. */
export function findMatchingColumn(name: string, columns: ColumnInfo[]): string {
  const lower = name.toLowerCase();
  return (
    columns.find((c) => c.name === name)?.name ??
    columns.find((c) => c.name.toLowerCase() === lower)?.name ??
    ''
  );
}

/** Drops empty pairs; null when no complete pair (or a table) is left. */
export function normalizeRelationship(r: ForeignKeyRelationship): ForeignKeyRelationship | null {
  if (!r.from_table || !r.to_table) return null;
  const complete = toPairs(r.from_columns, r.to_columns).filter((p) => p.left && p.right);
  if (complete.length === 0) return null;
  const { left, right } = fromPairs(complete);
  return { ...r, from_columns: left, to_columns: right };
}

const FLIPPED_TYPE: Record<RelationshipType, RelationshipType> = {
  one_to_one: 'one_to_one',
  one_to_many: 'many_to_one',
  many_to_one: 'one_to_many',
  many_to_many: 'many_to_many',
};

/** The same relationship read from `table`'s side (swaps sides and flips the cardinality). */
export function orientFrom(r: ForeignKeyRelationship, table: string): ForeignKeyRelationship {
  if (r.from_table === table) return r;
  return {
    from_table: r.to_table,
    from_columns: r.to_columns,
    to_table: r.from_table,
    to_columns: r.from_columns,
    relationship_type: FLIPPED_TYPE[r.relationship_type],
  };
}

export const connects = (r: ForeignKeyRelationship, a: string, b: string) =>
  (r.from_table === a && r.to_table === b) || (r.from_table === b && r.to_table === a);

/** `set` with every relationship between the same two tables replaced by `rel`. */
export function replaceRelationship(
  set: ForeignKeyRelationship[],
  rel: ForeignKeyRelationship
): ForeignKeyRelationship[] {
  return [...set.filter((r) => !connects(r, rel.from_table, rel.to_table)), rel];
}

// ── Data hooks ────────────────────────────────────────────────────────

/** Column lists per table, fetched once each while the database stays the same. */
export function useTableColumns(database: string) {
  const [columns, setColumns] = React.useState<Record<string, ColumnInfo[]>>({});
  const [loading, setLoading] = React.useState<Record<string, boolean>>({});
  const requested = React.useRef(new Set<string>());

  React.useEffect(() => {
    requested.current = new Set();
    setColumns({});
    setLoading({});
  }, [database]);

  const ensure = React.useCallback(
    (table: string) => {
      if (!table || requested.current.has(table)) return;
      requested.current.add(table);
      setLoading((prev) => ({ ...prev, [table]: true }));
      apiService
        .listColumns(table, database || undefined)
        .then((response: { columns?: ColumnInfo[] }) => {
          const list = (response.columns || []).map((c) => ({ name: c.name, data_type: c.data_type }));
          setColumns((prev) => ({ ...prev, [table]: list }));
        })
        .catch((err: unknown) => {
          requested.current.delete(table);
          console.warn(`Failed to fetch columns for ${table}:`, err);
        })
        .finally(() => setLoading((prev) => ({ ...prev, [table]: false })));
    },
    [database]
  );

  return { columns, loading, ensure };
}

export type UniquenessResult = { table: string; is_unique: boolean; duplicate_rows: number };

/**
 * The side whose key must be unique for the cardinality to hold. Duplicate
 * keys on that side are filtered out of the join by the backend.
 */
function uniqueSide(r: ForeignKeyRelationship | null): { table: string; columns: string[] } | null {
  if (!r) return null;
  if (r.relationship_type === 'many_to_one' || r.relationship_type === 'one_to_one') {
    return { table: r.to_table, columns: r.to_columns };
  }
  if (r.relationship_type === 'one_to_many') {
    return { table: r.from_table, columns: r.from_columns };
  }
  return null;
}

/** Debounced uniqueness check of the key on the "one" side of `relationship`. */
export function useKeyUniqueness(database: string, relationship: ForeignKeyRelationship | null) {
  const [result, setResult] = React.useState<UniquenessResult | null>(null);
  const [checking, setChecking] = React.useState(false);
  const side = uniqueSide(relationship ? normalizeRelationship(relationship) : null);
  const sideKey = side ? `${side.table}\0${side.columns.join('\0')}` : '';

  React.useEffect(() => {
    setResult(null);
    if (!side || !database) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setChecking(true);
      try {
        const r = await metadataApi.checkKeyUniqueness(database, side.table, side.columns);
        if (!cancelled) setResult({ table: side.table, is_unique: r.is_unique, duplicate_rows: r.duplicate_rows });
      } catch (err) {
        console.warn('Cardinality check failed:', err);
      } finally {
        if (!cancelled) setChecking(false);
      }
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  // REASON: `side` is a fresh object every render; sideKey is its stable summary.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [database, sideKey]);

  return { result, checking };
}

// ── Controls ──────────────────────────────────────────────────────────

const captionSx = { fontSize: '0.65rem', lineHeight: 1.2, color: 'text.secondary' } as const;

export const RELATIONSHIP_TYPES: Array<{ value: RelationshipType; label: string }> = [
  { value: 'many_to_one', label: 'many → one' },
  { value: 'one_to_one', label: 'one → one' },
  { value: 'one_to_many', label: 'one → many' },
  { value: 'many_to_many', label: 'many → many' },
];

/**
 * Autocomplete pins its list to the input's width. Column names are often
 * longer than a half-width input, so the list grows to its longest option
 * (never narrower than the input, never wider than the window).
 */
function ContentWidthPopper(props: PopperProps) {
  return (
    <Popper
      {...props}
      placement="bottom-start"
      style={{ ...props.style, width: 'fit-content', minWidth: props.style?.width, maxWidth: '90vw' }}
    />
  );
}

const nowrapListboxProps = { ...compactAutocompleteListboxProps, style: { whiteSpace: 'nowrap' as const } };

/** A single-value compact picker in the Data Source card's style. */
export function CompactPicker({
  value,
  options,
  onChange,
  label,
  placeholder,
  loading = false,
  disabled = false,
  getOptionLabel,
  renderOptionDetail,
  width,
}: {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  loading?: boolean;
  disabled?: boolean;
  getOptionLabel?: (option: string) => string;
  /** Muted text after an option (a column's type). */
  renderOptionDetail?: (option: string) => string | undefined;
  width?: number | string;
}) {
  return (
    <Box sx={{ minWidth: 0, width: width ?? '100%' }}>
      <Autocomplete
        size="small"
        value={value || null}
        options={options}
        onChange={(_, v) => onChange(v ?? '')}
        disabled={disabled}
        autoHighlight
        getOptionLabel={getOptionLabel}
        isOptionEqualToValue={(o, v) => o === v}
        className={compactAutocompleteClassName}
        ListboxProps={nowrapListboxProps}
        PopperComponent={ContentWidthPopper}
        renderOption={(props, option) => (
          <li {...props} key={option}>
            {getOptionLabel ? getOptionLabel(option) : option}
            {renderOptionDetail?.(option) && (
              <Box component="span" sx={{ ml: 0.75, color: 'text.disabled' }}>
                {renderOptionDetail(option)}
              </Box>
            )}
          </li>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            placeholder={placeholder}
            size="small"
            // Sunken fill so the field stands out from the dialog/popover surface,
            // like the fields-panel search input.
            sx={{
              '& .MuiOutlinedInput-root': { background: 'var(--df-surface-sunken)' },
              '& .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--df-border-strong)' },
              '& .MuiOutlinedInput-root:hover .MuiOutlinedInput-notchedOutline': {
                borderColor: 'var(--df-border-neutral-mid)',
              },
              '& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline': {
                borderColor: 'var(--df-border-accent)',
              },
            }}
            // The full name on hover: long column names are cut off in the field.
            inputProps={{ ...params.inputProps, 'aria-label': label, title: value || undefined }}
            InputProps={{
              ...params.InputProps,
              endAdornment: (
                <>
                  {loading ? <CircularProgress color="inherit" size={12} /> : null}
                  {params.InputProps.endAdornment}
                </>
              ),
            }}
          />
        )}
        noOptionsText={loading ? 'Loading…' : 'No matches'}
      />
    </Box>
  );
}

export function RelationshipTypePicker({
  value,
  onChange,
  label,
}: {
  value: RelationshipType;
  onChange: (value: RelationshipType) => void;
  label: string;
}) {
  const labels = Object.fromEntries(RELATIONSHIP_TYPES.map((t) => [t.value, t.label]));
  return (
    <CompactPicker
      value={value}
      options={RELATIONSHIP_TYPES.map((t) => t.value)}
      getOptionLabel={(o) => labels[o] ?? o}
      onChange={(v) => v && onChange(v as RelationshipType)}
      label={label}
      width={130}
    />
  );
}

/** Key columns as `[left] = [right]` rows, one per pair of a (composite) key. */
export function KeyPairsEditor({
  leftTable,
  rightTable,
  pairs,
  onChange,
  leftColumns,
  rightColumns,
  leftLoading = false,
  rightLoading = false,
}: {
  leftTable: string;
  rightTable: string;
  pairs: KeyPair[];
  onChange: (pairs: KeyPair[]) => void;
  leftColumns: ColumnInfo[];
  rightColumns: ColumnInfo[];
  leftLoading?: boolean;
  rightLoading?: boolean;
}) {
  const typeOf = (cols: ColumnInfo[]) => (name: string) => cols.find((c) => c.name === name)?.data_type;
  // Picking a column fills the still-empty other side with the same-named column, when it has one.
  const update = (i: number, side: keyof KeyPair, value: string) => {
    const other = side === 'left' ? 'right' : 'left';
    const otherColumns = side === 'left' ? rightColumns : leftColumns;
    onChange(
      pairs.map((p, j) => {
        if (j !== i) return p;
        const match = value && !p[other] ? findMatchingColumn(value, otherColumns) : '';
        return { ...p, [side]: value, ...(match && { [other]: match }) };
      })
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 12px 1fr 22px', gap: 0.5, alignItems: 'center' }}>
        <Typography noWrap sx={captionSx} title={leftTable}>{leftTable}</Typography>
        <span />
        <Typography noWrap sx={captionSx} title={rightTable}>{rightTable}</Typography>
        <span />
        {pairs.map((pair, i) => (
          <React.Fragment key={i}>
            <CompactPicker
              value={pair.left}
              options={leftColumns.map((c) => c.name)}
              onChange={(v) => update(i, 'left', v)}
              label={`${leftTable} key column ${i + 1}`}
              placeholder="Column"
              loading={leftLoading}
              renderOptionDetail={typeOf(leftColumns)}
            />
            <Typography sx={{ ...captionSx, textAlign: 'center' }}>=</Typography>
            <CompactPicker
              value={pair.right}
              options={rightColumns.map((c) => c.name)}
              onChange={(v) => update(i, 'right', v)}
              label={`${rightTable} key column ${i + 1}`}
              placeholder="Column"
              loading={rightLoading}
              renderOptionDetail={typeOf(rightColumns)}
            />
            {pairs.length > 1 ? (
              <IconButton
                size="small"
                aria-label={`Remove key column ${i + 1}`}
                onClick={() => onChange(pairs.filter((_, j) => j !== i))}
                sx={{ p: '2px' }}
              >
                <CloseIcon sx={{ fontSize: '0.9rem' }} />
              </IconButton>
            ) : <span />}
          </React.Fragment>
        ))}
      </Box>
      <Box>
        <Button
          size="small"
          startIcon={<AddIcon sx={{ fontSize: '0.9rem !important' }} />}
          onClick={() => onChange([...pairs, { left: '', right: '' }])}
          sx={{ fontSize: '0.68rem', py: 0, minHeight: 20, textTransform: 'none' }}
        >
          Key column
        </Button>
      </Box>
    </Box>
  );
}

/** Inline result of `useKeyUniqueness`. */
export function UniquenessNote({ result, checking }: { result: UniquenessResult | null; checking: boolean }) {
  if (checking) return <Typography sx={captionSx}>Checking key uniqueness…</Typography>;
  if (!result) return null;
  return result.is_unique ? (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <CheckCircleOutlineIcon color="success" sx={{ fontSize: '0.9rem' }} />
      <Typography sx={{ ...captionSx, color: 'success.main' }}>Keys unique in {result.table}</Typography>
    </Box>
  ) : (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <WarningAmberIcon color="warning" sx={{ fontSize: '0.9rem' }} />
      <Typography sx={{ ...captionSx, color: 'warning.main' }}>
        {result.duplicate_rows} duplicate-key rows in {result.table} will be left out of the join
      </Typography>
    </Box>
  );
}
