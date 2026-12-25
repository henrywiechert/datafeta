// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState } from 'react';
import { Button, Typography } from '@mui/material';
import type { ValueAxisStart } from '../../../types';
import { LabelPopoverSection, ToggleRow } from './labelPopoverControls';

const OPTIONS: Array<{ value: ValueAxisStart; label: string; hint: string }> = [
  { value: 'auto', label: 'Auto', hint: 'Bars and charts over a discrete field start at zero; other lines and points fit the data.' },
  { value: 'zero', label: 'From zero', hint: 'Lines and points start at zero too.' },
  { value: 'fit', label: 'Fit to data', hint: 'Bars fit the data too, unless they stack.' },
];

export interface AxisStartFieldsProps {
  value: ValueAxisStart;
  onChange: (value: ValueAxisStart) => void;
  /** Given if the chart has several value axes. */
  onApplyToAll?: (value: ValueAxisStart) => void;
}

/** Where a value axis starts while that end is not fixed. */
const AxisStartFields: React.FC<AxisStartFieldsProps> = ({ value, onChange, onApplyToAll }) => {
  // The chart follows later than the click.
  const [chosen, setChosen] = useState(value);
  const [appliedToAll, setAppliedToAll] = useState(false);

  return (
    <LabelPopoverSection title="Axis start">
      <ToggleRow
        label="While that end is automatic"
        value={chosen}
        options={OPTIONS}
        onChange={(next) => {
          setChosen(next as ValueAxisStart);
          setAppliedToAll(false);
          onChange(next as ValueAxisStart);
        }}
      />
      <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: '0.65rem', lineHeight: 1.3, minHeight: '2.6em' }}>
        {OPTIONS.find((option) => option.value === chosen)?.hint}
      </Typography>
      {onApplyToAll && (
        <Button
          size="small"
          disabled={appliedToAll}
          onClick={() => {
            setAppliedToAll(true);
            onApplyToAll(chosen);
          }}
          sx={{ alignSelf: 'flex-start', py: 0, px: 0.5, fontSize: '0.65rem', textTransform: 'none', lineHeight: 1.6 }}
        >
          Apply to all axes
        </Button>
      )}
    </LabelPopoverSection>
  );
};

export default AxisStartFields;
