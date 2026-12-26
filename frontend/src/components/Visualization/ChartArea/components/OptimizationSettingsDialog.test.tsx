// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import OptimizationSettingsDialog from './OptimizationSettingsDialog';
import { initialState } from '../../../../contexts/VisualizationContext/initialState';

it('shows and changes the limit for beeswarm charts', () => {
  const settings = initialState.optimizationSettings;
  const onSettingsChange = jest.fn();
  render(
    <OptimizationSettingsDialog
      open
      settings={settings}
      onSettingsChange={onSettingsChange}
      onCancel={jest.fn()}
      onApply={jest.fn()}
    />
  );

  const input = screen.getByLabelText('Max points (beeswarm cap)');
  expect(input).toHaveValue(10_000);

  fireEvent.change(input, { target: { value: '25000' } });
  expect(onSettingsChange).toHaveBeenCalledWith({ ...settings, maxPointsBeeswarm: 25_000 });
});
