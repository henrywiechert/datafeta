// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import MeasureLayerControls, { LayerLook, layerLookWith } from './MeasureLayerControls';

const sheet: LayerLook = {
  chartType: 'line', lineVariant: 'line', areaFillOpacity: 0.28, manualLineStyle: 'solid',
  manualSize: 2, sizeRange: [4, 20], labelFontSize: 10,
};

describe('layerLookWith', () => {
  test('follows the sheet, then the group, then the member', () => {
    const group = layerLookWith(sheet, { manualSize: 4, manualLineStyle: 'dashed' });
    expect(group).toMatchObject({ chartType: 'line', manualSize: 4, manualLineStyle: 'dashed' });
    expect(layerLookWith(group, { manualLineStyle: 'dotted' })).toMatchObject({ manualSize: 4, manualLineStyle: 'dotted' });
  });

  test('another chart type starts from its own size', () => {
    expect(layerLookWith(sheet, { chartType: 'bar' }).manualSize).toBe(40);
    expect(layerLookWith(sheet, { chartType: 'bar', manualSize: 20 }).manualSize).toBe(20);
  });
});

describe('MeasureLayerControls', () => {
  const renderControls = (props: Partial<React.ComponentProps<typeof MeasureLayerControls>> = {}) => {
    const onUpdate = jest.fn();
    render(<MeasureLayerControls override={{}} base={sheet} sizeField={null} lineStyleField={null} onUpdate={onUpdate} {...props} />);
    return onUpdate;
  };

  test('offers only marks that can share a pane', () => {
    const onUpdate = renderControls();
    expect(screen.queryByLabelText('pie chart')).toBeNull();
    expect(screen.queryByLabelText('heatmap chart')).toBeNull();
    fireEvent.click(screen.getByLabelText('bar chart'));
    expect(onUpdate).toHaveBeenCalledWith({ chartType: 'bar' });
  });

  test('shows line settings for lines only, and the color and value axis where they apply', () => {
    renderControls({ override: { chartType: 'bar' } });
    expect(screen.queryByText('Line style')).toBeNull();
    expect(screen.queryByText('Color')).toBeNull();
    expect(screen.queryByText('Value axis')).toBeNull();
  });

  test('has them when given', () => {
    renderControls({ color: '#123456', sheetValueAxisStart: 'auto' });
    expect(screen.getByText('Line style')).toBeInTheDocument();
    expect(screen.getByText('Color')).toBeInTheDocument();
    expect(screen.getByText('Value axis')).toBeInTheDocument();
  });
});
