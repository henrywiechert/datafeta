// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { ValueAxisStart } from '../../../types';
import { T } from '../../../theme/tokens';

interface AxisStartOption<V extends string> {
  value: V;
  label: string;
  hint: string;
}

const OPTIONS: AxisStartOption<ValueAxisStart>[] = [
  { value: 'auto', label: 'Auto', hint: 'Bars, areas, filled lines and charts over a discrete field start at zero; other lines and points fit the data.' },
  { value: 'zero', label: 'From zero', hint: 'Lines and points start at zero too.' },
  { value: 'fit', label: 'Fit to data', hint: 'Bars fit the data too. Stacked bars, areas and filled lines keep zero.' },
];

interface AxisStartButtonsProps<V extends string> {
  options: AxisStartOption<V>[];
  value: V;
  onChange: (value: V) => void;
}

const AxisStartButtons = <V extends string>({ options, value, onChange }: AxisStartButtonsProps<V>) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
    <Typography variant="caption" color="text.secondary">
      Value axis
    </Typography>
    <ToggleButtonGroup
      exclusive
      size="small"
      value={value}
      onChange={(_e, next: V | null) => {
        if (next) onChange(next);
      }}
      fullWidth
    >
      {options.map((option) => (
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
      {options.find((option) => option.value === value)?.hint}
    </Typography>
  </Box>
);

interface ValueAxisStartControlProps {
  value: ValueAxisStart;
  onChange: (value: ValueAxisStart) => void;
}

/**
 * Where the value axis starts (bar, line and scatter charts): as the chart
 * type does by itself, at zero, or fitted to the data.
 */
const ValueAxisStartControl: React.FC<ValueAxisStartControlProps> = ({ value, onChange }) => (
  <AxisStartButtons options={OPTIONS} value={value} onChange={onChange} />
);

interface FieldValueAxisStartControlProps {
  /** The measure's own choice; unset when it follows the sheet. */
  value: ValueAxisStart | undefined;
  sheetValue: ValueAxisStart;
  onChange: (value: ValueAxisStart | undefined) => void;
}

/** The same choice for one measure, which can also follow the sheet setting. */
export const FieldValueAxisStartControl: React.FC<FieldValueAxisStartControlProps> = ({ value, sheetValue, onChange }) => {
  const sheetLabel = OPTIONS.find((option) => option.value === sheetValue)?.label;
  return (
    <AxisStartButtons<ValueAxisStart | 'sheet'>
      options={[{ value: 'sheet', label: 'Sheet', hint: `As set for the sheet: ${sheetLabel}.` }, ...OPTIONS]}
      value={value ?? 'sheet'}
      onChange={(next) => onChange(next === 'sheet' ? undefined : next)}
    />
  );
};

export default ValueAxisStartControl;
