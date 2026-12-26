// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Slider,
  TextField,
  Typography,
} from '@mui/material';
import { VirtualColumnDefinition } from '../../types';
import {
  BinCounts,
  binIndexOf,
  binStart,
  createBinnedFieldDefinition,
  generateBinFieldName,
} from '../../utils/binningUtils';
import { ColumnChart } from '../Visualization/FieldChip/QuickViewCharts';
import { formatCompact, formatInteger, formatNumber } from '../Visualization/FieldChip/quickViewFormat';
import { BinSource, FieldStats, MAX_PREVIEW_BINS, useBinPreview } from './useBinPreview';

interface BinConfigDialogProps {
  source: BinSource;
  /** The bins to edit; new ones are created without it. */
  column?: VirtualColumnDefinition | null;
  existingNames: string[];
  onSave: (column: VirtualColumnDefinition) => void;
  onCancel: () => void;
}

const PREVIEW_WIDTH = 376;
const PREVIEW_HEIGHT = 96;

const labelSx = { fontSize: '0.75rem', color: 'text.secondary', width: 44, flexShrink: 0 } as const;
const inputSx = {
  '& .MuiInputBase-input': { fontSize: '0.8125rem', py: 0.25 },
  '& .MuiFormHelperText-root': { fontSize: '0.7rem', mt: 0.25, mx: 0 },
} as const;

const BinPreview: React.FC<{ stats: FieldStats; width: number; counts: BinCounts }> = ({ stats, width, counts }) => {
  const bins = useMemo(() => {
    const first = binIndexOf(stats.min, width);
    const length = binIndexOf(stats.max, width) - first + 1;
    return Array.from({ length }, (_, i) => ({
      start: binStart(first + i, width),
      end: binStart(first + i + 1, width),
      count: counts.get(first + i) ?? 0,
    }));
  }, [stats, width, counts]);

  return (
    <ColumnChart
      counts={bins.map((bin) => bin.count)}
      titles={bins.map((bin) => `${formatNumber(bin.start)} – ${formatNumber(bin.end)}: ${formatInteger(bin.count)}`)}
      leftLabel={formatCompact(bins[0].start)}
      rightLabel={formatCompact(bins[bins.length - 1].end)}
      width={PREVIEW_WIDTH}
      height={PREVIEW_HEIGHT}
    />
  );
};

/** Creates or edits the bins of a numeric field. Mount it to open it, so it always starts afresh. */
const BinConfigDialog: React.FC<BinConfigDialogProps> = ({ source, column, existingNames, onSave, onCancel }) => {
  const [name, setName] = useState(column?.name ?? generateBinFieldName(source.field));
  // null follows the suggestion, so statistics that arrive late never replace what was typed
  const [widthText, setWidthText] = useState<string | null>(
    column?.binConfig ? String(column.binConfig.binWidth) : null
  );
  const { stats, width, suggestedWidth, steps, binCount, counts, error } = useBinPreview(
    source,
    widthText === null ? null : Number(widthText)
  );

  const nameError = !name.trim()
    ? 'Name is required'
    : existingNames.includes(name.trim())
      ? 'A field with this name already exists'
      : null;
  const isRenamed = !!column && name.trim() !== column.name;
  const sliderIndex = width !== null ? Math.max(0, steps.filter((step) => step <= width).length - 1) : 0;

  const handleSave = () => {
    if (width !== null && !nameError) onSave(createBinnedFieldDefinition(source.field, width, name.trim()));
  };

  return (
    <Dialog
      open
      onClose={onCancel}
      aria-labelledby="bin-config-title"
      maxWidth={false}
      PaperProps={{ sx: { width: 400, maxWidth: 'calc(100vw - 32px)', borderRadius: 1 } }}
    >
      <DialogTitle
        id="bin-config-title"
        sx={{ px: 1.5, py: 1, fontSize: '0.875rem', fontWeight: 600, overflowWrap: 'anywhere' }}
      >
        {column ? 'Edit bins of' : 'Create bins of'} {source.field}
      </DialogTitle>
      <DialogContent
        sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 1.5, pb: 1, '&.MuiDialogContent-root': { pt: 0.5 } }}
      >
        {error && (
          <Alert severity="warning" sx={{ py: 0, fontSize: '0.75rem', overflowWrap: 'anywhere' }}>
            You can still enter a bin width. No preview available: {error}
          </Alert>
        )}
        {!error && (
          <Box
            sx={{
              minHeight: PREVIEW_HEIGHT + 18,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              '& svg': { width: '100%' },
            }}
          >
            {stats && width !== null && counts && binCount! <= MAX_PREVIEW_BINS ? (
              <BinPreview stats={stats} width={width} counts={counts} />
            ) : (
              <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary', textAlign: 'center' }}>
                {widthText !== null && width === null
                  ? 'Enter a width greater than 0'
                  : binCount !== null && binCount > MAX_PREVIEW_BINS
                    ? 'Too many bins for a preview'
                    : 'Loading preview...'}
              </Typography>
            )}
          </Box>
        )}

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography component="label" htmlFor="bin-width" sx={labelSx}>Width</Typography>
          <TextField
            id="bin-width"
            type="number"
            variant="standard"
            size="small"
            value={widthText ?? suggestedWidth ?? ''}
            onChange={(e) => setWidthText(e.target.value)}
            error={widthText !== null && width === null}
            inputProps={{ min: 0, step: 'any' }}
            sx={{ ...inputSx, width: 96, flexShrink: 0 }}
          />
          <Slider
            size="small"
            min={0}
            max={Math.max(1, steps.length - 1)}
            step={1}
            value={sliderIndex}
            onChange={(_, index) => setWidthText(String(steps[index as number]))}
            disabled={steps.length < 2}
            track={false}
            aria-label="Bin width"
            getAriaValueText={(index) => String(steps[index] ?? '')}
            sx={{ flex: 1, mx: 0.5 }}
          />
          <Typography sx={{ fontSize: '0.75rem', minWidth: 60, textAlign: 'right' }}>
            {binCount !== null && `${formatInteger(binCount)} ${binCount === 1 ? 'bin' : 'bins'}`}
          </Typography>
        </Box>
        {suggestedWidth !== null && width !== suggestedWidth && (
          <Button
            size="small"
            onClick={() => setWidthText(null)}
            sx={{ alignSelf: 'flex-start', ml: '52px', p: 0, minWidth: 0, textTransform: 'none', fontSize: '0.7rem' }}
          >
            Use suggested width {formatNumber(suggestedWidth)}
          </Button>
        )}

        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
          <Typography component="label" htmlFor="bin-name" sx={{ ...labelSx, pt: 0.5 }}>Name</Typography>
          <TextField
            id="bin-name"
            variant="standard"
            size="small"
            fullWidth
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={!!nameError}
            helperText={nameError ?? (isRenamed ? 'Charts keep the old name: replace the field there.' : undefined)}
            sx={inputSx}
          />
        </Box>

        <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>
          {stats && `${formatInteger(stats.rowCount)} rows from ${formatNumber(stats.min)} to ${formatNumber(stats.max)}, filters not applied. `}
          {column && 'Changes apply to all sheets that use these bins.'}
        </Typography>
      </DialogContent>
      <DialogActions sx={{ px: 1.5, py: 0.75, gap: 0.5 }}>
        <Button size="small" onClick={onCancel} sx={{ textTransform: 'none', fontSize: '0.75rem' }}>
          Cancel
        </Button>
        <Button
          size="small"
          variant="outlined"
          onClick={handleSave}
          disabled={width === null || !!nameError}
          sx={{ textTransform: 'none', fontSize: '0.75rem' }}
        >
          {column ? 'Save' : 'Create'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default BinConfigDialog;
