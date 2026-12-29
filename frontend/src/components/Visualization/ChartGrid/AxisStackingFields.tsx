// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState } from 'react';
import { LabelPopoverSection, ToggleRow } from './labelPopoverControls';

const OPTIONS = [
  { value: 'values', label: 'Values' },
  { value: 'percent', label: '100%' },
];

export interface AxisStackingFieldsProps {
  /** The parts show their shares of the total (100%) instead of their values. */
  percent: boolean;
  /** The chart has other value axes: the setting belongs to the sheet, so they follow. */
  forAllAxes?: boolean;
  onChange: (percent: boolean) => void;
}

/** Whether stacked bars and areas show values or each part's share of the total. */
const AxisStackingFields: React.FC<AxisStackingFieldsProps> = ({ percent, forAllAxes, onChange }) => {
  // The chart follows later than the click.
  const [chosen, setChosen] = useState(percent);

  return (
    <LabelPopoverSection title="Stacking">
      <ToggleRow
        label={forAllAxes ? 'For all axes' : undefined}
        value={chosen ? 'percent' : 'values'}
        options={OPTIONS}
        onChange={(next) => {
          setChosen(next === 'percent');
          onChange(next === 'percent');
        }}
      />
    </LabelPopoverSection>
  );
};

export default AxisStackingFields;
