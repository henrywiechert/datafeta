// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  Typography,
  IconButton,
  Switch,
  FormControlLabel,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import AddIcon from '@mui/icons-material/Add';
import { ForeignKeyRelationship } from '../../../types';
import { apiService } from '../../../apiService';
import { useDataSource } from '../../../contexts/DataSourceContext';
import {
  ColumnInfo,
  CompactPicker,
  fromPairs,
  hasHalfFilledPair,
  JoinKeyNote,
  KeyPairsEditor,
  normalizeRelationship,
  RelationshipTypePicker,
  toPairs,
  useRelationshipKeyCheck,
  useTableColumns,
} from './relationshipControls';

interface RelationshipEditorProps {
  open: boolean;
  onClose: () => void;
  database: string;
  tables: string[];  // All available tables
  primaryTable: string;
  customRelationships: ForeignKeyRelationship[] | null;
  onSave: (relationships: ForeignKeyRelationship[] | null) => void;
}

const captionSx = { fontSize: '0.7rem', lineHeight: 1.3, color: 'text.secondary' } as const;

const RelationshipEditor: React.FC<RelationshipEditorProps> = ({
  open,
  onClose,
  database,
  tables,
  primaryTable,
  customRelationships,
  onSave,
}) => {
  const [manualMode, setManualMode] = useState(customRelationships !== null);
  const [relationships, setRelationships] = useState<ForeignKeyRelationship[]>(
    customRelationships ?? []
  );
  const [loadingHeuristic, setLoadingHeuristic] = useState(false);
  const { columns, loading, ensure } = useTableColumns(database);

  // Reset state when dialog opens
  useEffect(() => {
    if (open) {
      setManualMode(customRelationships !== null);
      setRelationships(customRelationships ?? []);
    }
  }, [open, customRelationships]);

  // Column lists for every table a relationship names
  useEffect(() => {
    if (!open) return;
    relationships.forEach((r) => {
      ensure(r.from_table);
      ensure(r.to_table);
    });
  }, [open, relationships, ensure]);

  // Switch to manual mode, pre-populating with heuristic relationships
  const handleSwitchToManual = async () => {
    if (!manualMode) {
      setLoadingHeuristic(true);
      try {
        const response = await apiService.getTableRelationships(database);
        setRelationships(response.relationships || []);
      } catch (err) {
        console.warn('Failed to fetch heuristic relationships:', err);
        setRelationships([]);
      } finally {
        setLoadingHeuristic(false);
      }
    }
    setManualMode(true);
  };

  const handleSwitchToAuto = () => {
    setManualMode(false);
    setRelationships([]);
  };

  const handleAddRelationship = () => {
    const defaultFromTable = tables[0] || '';
    const defaultToTable = tables.length > 1 ? tables[1] : tables[0] || '';
    setRelationships(prev => [
      ...prev,
      {
        from_table: defaultFromTable,
        from_columns: [],
        to_table: defaultToTable,
        to_columns: [],
        relationship_type: 'many_to_one',
      },
    ]);
  };

  const handleRemoveRelationship = (index: number) => {
    setRelationships(prev => prev.filter((_, i) => i !== index));
  };

  const handleUpdateRelationship = (index: number, updates: Partial<ForeignKeyRelationship>) => {
    setRelationships(prev => {
      const next = [...prev];
      next[index] = { ...next[index], ...updates };
      return next;
    });
  };

  const halfFilledCount = manualMode ? relationships.filter(hasHalfFilledPair).length : 0;

  const handleSave = () => {
    if (manualMode) {
      // Drop incomplete relationships and empty key pairs
      const valid = relationships
        .map(normalizeRelationship)
        .filter((r): r is ForeignKeyRelationship => r !== null);
      onSave(valid);
    } else {
      onSave(null); // Auto-detect mode
    }
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ fontSize: '0.9rem', pb: 1 }}>Manage Table Relationships</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box>
          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={manualMode}
                onChange={() => manualMode ? handleSwitchToAuto() : handleSwitchToManual()}
                disabled={loadingHeuristic}
              />
            }
            label={manualMode ? 'Manual — define relationships explicitly' : 'Auto — detect relationships from schema'}
            slotProps={{ typography: { sx: { fontSize: '0.75rem' } } }}
          />
          {!manualMode && (
            <Typography sx={captionSx}>
              Relationships are detected automatically from foreign key naming conventions.
              Switch to manual mode to define them explicitly.
            </Typography>
          )}
        </Box>

        {manualMode && (
          <>
            {relationships.length === 0 && (
              <Typography sx={captionSx}>No relationships defined. Add one below.</Typography>
            )}

            {relationships.map((rel, index) => (
              <RelationshipRow
                key={index}
                relationship={rel}
                index={index}
                tables={tables}
                primaryTable={primaryTable}
                database={database}
                columns={columns}
                loading={loading}
                onUpdate={handleUpdateRelationship}
                onRemove={handleRemoveRelationship}
              />
            ))}

            <Box>
              <Button
                startIcon={<AddIcon />}
                onClick={handleAddRelationship}
                size="small"
                sx={{ fontSize: '0.72rem', textTransform: 'none' }}
              >
                Add Relationship
              </Button>
            </Box>
          </>
        )}
      </DialogContent>
      <DialogActions>
        {halfFilledCount > 0 && (
          <Typography variant="caption" color="error" sx={{ mr: 'auto', ml: 1 }}>
            Pick both columns of each key pair, or remove it.
          </Typography>
        )}
        <Button size="small" onClick={onClose}>Cancel</Button>
        <Button size="small" onClick={handleSave} variant="contained" disabled={halfFilledCount > 0}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
};

// --- Relationship Row sub-component ---

interface RelationshipRowProps {
  relationship: ForeignKeyRelationship;
  index: number;
  tables: string[];
  primaryTable: string;
  database: string;
  columns: Record<string, ColumnInfo[]>;
  loading: Record<string, boolean>;
  onUpdate: (index: number, updates: Partial<ForeignKeyRelationship>) => void;
  onRemove: (index: number) => void;
}

const RelationshipRow: React.FC<RelationshipRowProps> = ({
  relationship,
  index,
  tables,
  primaryTable,
  database,
  columns,
  loading,
  onUpdate,
  onRemove,
}) => {
  const { from_table, to_table } = relationship;
  const parent = to_table === primaryTable ? to_table : from_table;
  const keyCheck = useRelationshipKeyCheck(database, relationship, parent);
  const n = index + 1;

  return (
    <Box
      sx={{
        p: 1,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        display: 'flex',
        flexDirection: 'column',
        gap: 0.75,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Typography sx={{ ...captionSx, fontWeight: 600, flexShrink: 0 }}>Relationship {n}</Typography>
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.5 }}>
          {/* Changing a table clears that side's key columns, which belonged to the old table. */}
          <CompactPicker
            value={from_table}
            options={tables}
            onChange={(v) => onUpdate(index, { from_table: v, from_columns: relationship.from_columns.map(() => '') })}
            label={`Relationship ${n} from table`}
          />
          <Typography sx={captionSx}>→</Typography>
          <CompactPicker
            value={to_table}
            options={tables}
            onChange={(v) => onUpdate(index, { to_table: v, to_columns: relationship.to_columns.map(() => '') })}
            label={`Relationship ${n} to table`}
          />
        </Box>
        <IconButton
          size="small"
          aria-label={`Remove relationship ${n}`}
          onClick={() => onRemove(index)}
          sx={{ p: '2px' }}
        >
          <DeleteOutlineIcon sx={{ fontSize: '1rem' }} />
        </IconButton>
      </Box>

      <KeyPairsEditor
        leftTable={from_table}
        rightTable={to_table}
        pairs={toPairs(relationship.from_columns, relationship.to_columns)}
        onChange={(pairs) => {
          const { left, right } = fromPairs(pairs);
          onUpdate(index, { from_columns: left, to_columns: right });
        }}
        leftColumns={columns[from_table] ?? []}
        rightColumns={columns[to_table] ?? []}
        leftLoading={!!loading[from_table]}
        rightLoading={!!loading[to_table]}
      />

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography sx={captionSx}>Rows</Typography>
        <RelationshipTypePicker
          value={relationship.relationship_type}
          onChange={(relationship_type) => onUpdate(index, { relationship_type })}
          label={`Relationship ${n} rows per key`}
        />
        <JoinKeyNote {...keyCheck} />
      </Box>
    </Box>
  );
};

interface RelationshipEditorHostProps {
  open: boolean;
  onClose: () => void;
  primaryTable: string;
  joinedTables: string[];
  /** Every table of the primary's database. */
  tables: string[];
}

/** The editor wired to the DataSource context, for the Data Source card. */
export const RelationshipEditorHost: React.FC<RelationshipEditorHostProps> = ({
  open,
  onClose,
  primaryTable,
  joinedTables,
  tables,
}) => {
  const { dataSource, setCustomRelationships } = useDataSource();

  const allTableNames = React.useMemo(
    () => Array.from(new Set([primaryTable, ...joinedTables, ...tables])).sort(),
    [primaryTable, joinedTables, tables]
  );

  return (
    <RelationshipEditor
      open={open}
      onClose={onClose}
      database={dataSource.selectedDatabase}
      tables={allTableNames}
      primaryTable={primaryTable}
      customRelationships={dataSource.customRelationships}
      onSave={setCustomRelationships}
    />
  );
};

export default RelationshipEditor;
