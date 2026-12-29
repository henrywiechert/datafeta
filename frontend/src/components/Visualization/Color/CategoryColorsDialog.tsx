// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useMemo, useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import CloseIcon from '@mui/icons-material/Close';
import { useChannels, useVisualizationContext } from '../../../contexts/VisualizationContext';
import { useColorValueDomain } from '../../../hooks/useColorValueDomain';
import { useRecordUndoPoint } from '../../../hooks/useRecordUndoPoint';
import { getFieldDisplayName, normalizeTimelineData } from '../../../utils/fieldUtils';
import { deriveColorScaleInfo } from '../../../observable-plot-generator/utils/colorSchemeUtils';
import { categoryValueKey, NULL_CATEGORY_KEY } from '../../../observable-plot-generator/utils/categoryColors';
import { dateCategoryFormatOf } from '../../../observable-plot-generator/utils/dateFormatUtils';
import { DEFAULT_CATEGORICAL_SCHEME, PREDEFINED_COLORS, getSchemeById } from '../../../config/colorSchemes';
import { T } from '../../../theme/tokens';
import CategoryColorPicker from './CategoryColorPicker';

interface CategoryColorsDialogProps {
  open: boolean;
  onClose: () => void;
}

interface Entry {
  key: string;
  label: string;
  color: string;
  manual: boolean;
  /** False for a manual color whose value is not in the data (or not in the chart). */
  present: boolean;
}

const labelOf = (value: unknown, formatDate: (date: Date) => string) => {
  if (value === null || value === undefined) return 'NULL';
  return value instanceof Date ? formatDate(value) : String(value);
};

/**
 * All values of the sheet's discrete color field with their colors; each can
 * get a manual color or go back to its automatic one.
 */
const CategoryColorsDialog: React.FC<CategoryColorsDialogProps> = ({ open, onClose }) => {
  const { state, dispatch } = useVisualizationContext();
  const color = useChannels().color;
  const allValues = useColorValueDomain(state.categoryColorOrder === 'stable' ? color.field : null);
  // All values are listed only for stable colors, up to COLOR_VALUE_DOMAIN_MAX; else the chart's
  // values. In palette order a value has no color before it is shown.
  const listed = Array.isArray(allValues);
  const recordUndoPoint = useRecordUndoPoint();
  const [search, setSearch] = useState('');
  const [picker, setPicker] = useState<{ anchor: HTMLElement; entry: Entry } | null>(null);

  const { field, categories } = color;
  const palette = useMemo(
    () => getSchemeById(color.scheme || DEFAULT_CATEGORICAL_SCHEME)?.colors ?? PREDEFINED_COLORS,
    [color.scheme],
  );

  const entries = useMemo((): Entry[] => {
    if (!field || !categories) return [];
    const manual = categories.manual;
    const effective = { ...categories, allValues };
    const rows = state.queryResult?.rows ? normalizeTimelineData(state.queryResult.rows, [field]) : [];
    const scale = deriveColorScaleInfo(rows, { ...color, categories: effective });
    const visible = scale?.kind === 'categorical' ? (scale.domain as any[]) : [];
    const chartColor = new Map(visible.map((v, i) => [categoryValueKey(v), scale!.range[i % scale!.range.length]]));

    const values = Array.isArray(allValues) ? allValues : visible;
    const keys = new Set<string>();
    const formatDate = dateCategoryFormatOf(values, field);
    const list: Entry[] = values.map((value, slot) => {
      const key = categoryValueKey(value);
      keys.add(key);
      return {
        key,
        label: labelOf(value, formatDate),
        color: chartColor.get(key) ?? manual[key] ?? palette[slot % palette.length],
        manual: Boolean(manual[key]),
        present: true,
      };
    });
    for (const [key, manualColor] of Object.entries(manual)) {
      if (keys.has(key)) continue;
      list.push({
        key,
        label: key === NULL_CATEGORY_KEY ? 'NULL' : key,
        color: manualColor,
        manual: true,
        present: false,
      });
    }
    return list;
  }, [field, categories, allValues, color, state.queryResult, palette]);

  if (!field || !categories) return null;

  const setColor = (key: string, value: string | null) => {
    recordUndoPoint();
    dispatch({ type: 'SET_CATEGORY_COLORS', payload: { fieldKey: categories.fieldKey, colors: { [key]: value } } });
  };
  const resetAll = () => {
    recordUndoPoint();
    dispatch({ type: 'RESET_CATEGORY_COLORS', payload: { fieldKey: categories.fieldKey } });
  };

  const query = search.trim().toLowerCase();
  const shown = query ? entries.filter((e) => e.label.toLowerCase().includes(query)) : entries;
  const anyManual = entries.some((e) => e.manual);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontSize: 15, pb: 1 }}>Colors for “{getFieldDisplayName(field)}”</DialogTitle>
      <DialogContent sx={{ pb: 0 }}>
        <TextField
          size="small"
          fullWidth
          placeholder="Filter values…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ mb: 1 }}
          inputProps={{ 'aria-label': 'Filter values', style: { fontSize: 13 } }}
        />
        {!listed && (
          <Typography variant="caption" sx={{ display: 'block', mb: 1, color: T.textMuted }}>
            Showing the values in the chart.
          </Typography>
        )}
        <Box sx={{ maxHeight: 360, overflowY: 'auto' }}>
          {shown.map((entry) => (
            <Box key={entry.key} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.25 }}>
              <Tooltip title="Change color" enterDelay={600}>
                <Box
                  role="button"
                  aria-label={`Color of ${entry.label}`}
                  onClick={(e: React.MouseEvent<HTMLElement>) => setPicker({ anchor: e.currentTarget, entry })}
                  sx={{
                    width: 18,
                    height: 18,
                    flexShrink: 0,
                    borderRadius: '3px',
                    backgroundColor: entry.color,
                    border: `1px solid ${T.borderAlpha}`,
                    cursor: 'pointer',
                  }}
                />
              </Tooltip>
              <Typography
                sx={{ flex: 1, minWidth: 0, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                title={entry.label}
              >
                {entry.label}
              </Typography>
              <Typography variant="caption" sx={{ color: T.textMuted, whiteSpace: 'nowrap' }}>
                {entry.manual ? 'manual' : 'auto'}
                {!entry.present && (listed ? ' · not in data' : ' · not shown')}
              </Typography>
              <Box sx={{ width: 28, flexShrink: 0 }}>
                {entry.manual && (
                  <Tooltip title={entry.present ? 'Back to automatic' : 'Remove'}>
                    <IconButton size="small" onClick={() => setColor(entry.key, null)} sx={{ p: 0.5 }}>
                      {entry.present ? <RestartAltIcon sx={{ fontSize: 16 }} /> : <CloseIcon sx={{ fontSize: 16 }} />}
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            </Box>
          ))}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button size="small" onClick={resetAll} disabled={!anyManual} sx={{ textTransform: 'none', mr: 'auto' }}>
          Reset all
        </Button>
        <Button size="small" onClick={onClose} sx={{ textTransform: 'none' }}>
          Close
        </Button>
      </DialogActions>
      <CategoryColorPicker
        open={picker !== null}
        anchorEl={picker?.anchor}
        palette={palette}
        value={picker?.entry.color}
        hasManual={Boolean(picker?.entry.manual)}
        onPick={(picked) => picker && setColor(picker.entry.key, picked)}
        onClose={() => setPicker(null)}
      />
    </Dialog>
  );
};

export default CategoryColorsDialog;
