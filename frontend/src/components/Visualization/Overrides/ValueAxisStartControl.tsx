// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { ValueAxisStart } from '../../../types';
import { T } from '../../../theme/tokens';

interface ValueAxisStartControlProps {
  value: ValueAxisStart;
  onChange: (value: ValueAxisStart) => void;
}

const OPTIONS: { value: ValueAxisStart; label: string; hint: string }[] = [
  { value: 'auto', label: 'Auto', hint: 'Bars and areas start at zero; lines and points fit the data.' },
  { value: 'zero', label: 'From zero', hint: 'Lines and points start at zero too.' },
  { value: 'fit', label: 'Fit to data', hint: 'Bars fit the data too. Stacked bars and areas keep zero.' },
];

/**
 * Where the value axis starts (bar, line and scatter charts): as the chart
 * type does by itself, at zero, or fitted to the data.
 */
const ValueAxisStartControl: React.FC<ValueAxisStartControlProps> = ({ value, onChange }) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
    <Typography variant="caption" color="text.secondary">
      Value axis
    </Typography>
    <ToggleButtonGroup
      exclusive
      size="small"
      value={value}
      onChange={(_e, next: ValueAxisStart | null) => {
        if (next) onChange(next);
      }}
      fullWidth
    >
      {OPTIONS.map((option) => (
        <ToggleButton
          key={option.value}
          value={option.value}
          sx={{ flex: 1, textTransform: 'none', fontSize: '0.7rem', py: 0.25 }}
        >
          {option.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
    <Typography variant="caption" sx={{ color: T.textMuted, fontSize: '0.65rem', lineHeight: 1.3 }}>
      {OPTIONS.find((option) => option.value === value)?.hint}
    </Typography>
  </Box>
);

export default ValueAxisStartControl;
