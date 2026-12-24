// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';

interface StackModeControlProps {
  percent: boolean;
  onChange: (percent: boolean) => void;
}

const buttonSx = { flex: 1, textTransform: 'none', fontSize: '0.7rem', py: 0.25 } as const;

/** Whether stacked bars and areas show values or each part's share of the total. */
const StackModeControl: React.FC<StackModeControlProps> = ({ percent, onChange }) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
    <Typography variant="caption" color="text.secondary">
      Stacking
    </Typography>
    <ToggleButtonGroup
      exclusive
      size="small"
      value={percent ? 'percent' : 'values'}
      onChange={(_e, next: 'values' | 'percent' | null) => {
        if (next) onChange(next === 'percent');
      }}
      fullWidth
    >
      <ToggleButton value="values" sx={buttonSx}>Values</ToggleButton>
      <ToggleButton value="percent" sx={buttonSx}>100%</ToggleButton>
    </ToggleButtonGroup>
  </Box>
);

export default StackModeControl;
