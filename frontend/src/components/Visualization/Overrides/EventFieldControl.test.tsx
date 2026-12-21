// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import EventFieldControl from './EventFieldControl';
import { DEFAULT_EVENT_LAYER_PARAMS } from '../../../observable-plot-generator/layers/types';

jest.mock('../FieldChip', () => () => null);

function renderControl(params = DEFAULT_EVENT_LAYER_PARAMS) {
  const onParamsChange = jest.fn();
  render(
    <EventFieldControl field={null} params={params} onDrop={jest.fn()} onRemove={jest.fn()} onParamsChange={onParamsChange} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'event settings' }));
  return onParamsChange;
}

describe('EventFieldControl', () => {
  test('shows the empty drop zone', () => {
    renderControl();
    expect(screen.getByText('Events (discrete only)')).toBeInTheDocument();
  });

  test('switches between lines and bands', () => {
    const onParamsChange = renderControl();
    fireEvent.click(screen.getByRole('button', { name: 'Bands (to next)' }));
    expect(onParamsChange).toHaveBeenCalledWith({ mode: 'bands' });
  });

  test('offers the dash setting for lines only', () => {
    renderControl();
    expect(screen.getByText('Dashed')).toBeInTheDocument();
  });

  test('hides the line settings for bands', () => {
    renderControl({ ...DEFAULT_EVENT_LAYER_PARAMS, mode: 'bands' });
    expect(screen.queryByText('Dashed')).not.toBeInTheDocument();
    expect(screen.getByText('Labels')).toBeInTheDocument();
  });
});
