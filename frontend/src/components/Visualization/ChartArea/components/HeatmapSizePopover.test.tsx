// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import HeatmapSizePopover from './HeatmapSizePopover';
import { HeatmapSizeToolbarState } from '../../ChartGrid/hooks/useHeatmapSizeToolbar';

function buildState(overrides: Partial<HeatmapSizeToolbarState> = {}): HeatmapSizeToolbarState {
  return {
    currentColumnWidth: 640,
    currentRowHeight: 320,
    canResize: true,
    hasOverrides: false,
    decreaseColumnWidth: jest.fn(),
    increaseColumnWidth: jest.fn(),
    decreaseRowHeight: jest.fn(),
    increaseRowHeight: jest.fn(),
    fitToView: jest.fn(),
    ...overrides,
  };
}

function renderPopover(state: HeatmapSizeToolbarState) {
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  render(<HeatmapSizePopover anchorEl={anchor} onClose={jest.fn()} toolbarState={state} />);
}

describe('HeatmapSizePopover', () => {
  test('shows the current size and steps width and height', () => {
    const state = buildState();
    renderPopover(state);

    expect(screen.getByText('640px')).toBeInTheDocument();
    expect(screen.getByText('320px')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Increase width' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease height' }));
    expect(state.increaseColumnWidth).toHaveBeenCalledTimes(1);
    expect(state.decreaseRowHeight).toHaveBeenCalledTimes(1);
  });

  test('enables Fit to view only once a manual size is set', () => {
    renderPopover(buildState());
    expect(screen.getByRole('button', { name: 'Fit to view' })).toBeDisabled();
  });

  test('Fit to view drops the manual size', () => {
    const state = buildState({ hasOverrides: true });
    renderPopover(state);

    fireEvent.click(screen.getByRole('button', { name: 'Fit to view' }));
    expect(state.fitToView).toHaveBeenCalledTimes(1);
  });
});
