// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect, useState } from 'react';
import { Box, Button, Popover, PopoverProps, TextField, Typography } from '@mui/material';
import { T } from '../../../theme/tokens';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

interface CategoryColorPickerProps {
  open: boolean;
  anchorEl?: PopoverProps['anchorEl'];
  /** Screen position to open at, when there is no anchor element (e.g. a context menu). */
  anchorPosition?: { top: number; left: number };
  /** The colors offered as swatches: the color field's scheme. */
  palette: readonly string[];
  /** The current color, marked among the swatches and prefilled as hex. */
  value?: string;
  /** Whether the value(s) have a manual color, which "Automatic" removes. */
  hasManual: boolean;
  /** A color, or null to go back to the automatic color. */
  onPick: (color: string | null) => void;
  onClose: () => void;
}

/** Pick a color for one or more values of a discrete color field. */
const CategoryColorPicker: React.FC<CategoryColorPickerProps> = ({
  open,
  anchorEl,
  anchorPosition,
  palette,
  value,
  hasManual,
  onPick,
  onClose,
}) => {
  const [hex, setHex] = useState(value ?? '');
  useEffect(() => {
    if (open) setHex(value ?? '');
  }, [open, value]);

  const hexValid = HEX_COLOR.test(hex.trim());
  const pick = (color: string | null) => {
    onPick(color);
    onClose();
  };

  return (
    <Popover
      open={open}
      onClose={onClose}
      anchorEl={anchorEl}
      anchorReference={anchorPosition ? 'anchorPosition' : 'anchorEl'}
      anchorPosition={anchorPosition}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      PaperProps={{ sx: { p: 1, width: 'fit-content' } }}
    >
      <Typography variant="caption" sx={{ display: 'block', mb: 0.5, fontWeight: 600, color: T.textMuted }}>
        Scheme colors
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(5, 24px)', gap: '6px', mb: 1 }}>
        {palette.map((color) => (
          <Box
            key={color}
            role="button"
            aria-label={color}
            onClick={() => pick(color)}
            sx={{
              width: 24,
              height: 24,
              borderRadius: '50%',
              backgroundColor: color,
              border: value?.toLowerCase() === color.toLowerCase()
                ? `2px solid ${T.accentRing}`
                : `1px solid ${T.borderAlpha}`,
              cursor: 'pointer',
              '&:hover': { transform: 'scale(1.15)', boxShadow: `0 2px 4px ${T.shadowMedium}` },
              transition: 'all 0.15s ease',
            }}
          />
        ))}
      </Box>
      <Box
        component="form"
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          if (hexValid) pick(hex.trim());
        }}
        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}
      >
        <input
          type="color"
          aria-label="Any color"
          value={hexValid ? hex.trim() : palette.find((c) => HEX_COLOR.test(c))}
          onChange={(e) => setHex(e.target.value)}
          style={{ width: 28, height: 28, padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}
        />
        <TextField
          size="small"
          value={hex}
          placeholder="#rrggbb"
          onChange={(e) => setHex(e.target.value)}
          error={hex.trim() !== '' && !hexValid}
          inputProps={{ 'aria-label': 'Hex color', style: { fontSize: 12, padding: '4px 6px', width: 70 } }}
        />
        <Button type="submit" size="small" disabled={!hexValid} sx={{ minWidth: 0, textTransform: 'none' }}>
          Set
        </Button>
      </Box>
      {hasManual && (
        <Button size="small" onClick={() => pick(null)} sx={{ textTransform: 'none', px: 0.5 }}>
          Back to automatic
        </Button>
      )}
    </Popover>
  );
};

export default CategoryColorPicker;
