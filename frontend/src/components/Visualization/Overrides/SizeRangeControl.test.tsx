// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import SizeRangeControl from './SizeRangeControl';
import { Field } from '../../../types';

const sales: Field = { id: 'sales-id', columnName: 'sales', type: 'measure', flavour: 'continuous', dataType: 'float' };

const renderControl = (sizeRange: [number, number]) => {
  const onSizeRangeChange = jest.fn();
  render(
    <SizeRangeControl
      sizeField={sales}
      sizeRange={sizeRange}
      manualSize={6}
      onSizeRangeChange={onSizeRangeChange}
      onManualSizeChange={jest.fn()}
    />,
  );
  return onSizeRangeChange;
};

describe('SizeRangeControl', () => {
  it('reverses the sizes: the larger size goes to the smallest value', () => {
    const onSizeRangeChange = renderControl([4, 20]);
    const reverse = screen.getByRole('button', { name: 'Reverse sizes' });
    expect(reverse).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(reverse);

    expect(onSizeRangeChange).toHaveBeenCalledWith([20, 4]);
  });

  it('shows a reversed range with the smaller size first and turns it back', () => {
    const onSizeRangeChange = renderControl([20, 4]);
    expect(screen.getByText('Range: 4 - 20')).toBeInTheDocument();
    const reverse = screen.getByRole('button', { name: 'Reverse sizes' });
    expect(reverse).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(reverse);

    expect(onSizeRangeChange).toHaveBeenCalledWith([4, 20]);
  });

  it('keeps the direction when the slider changes the sizes', () => {
    const onSizeRangeChange = renderControl([20, 4]);
    const [smaller] = screen.getAllByRole('slider');

    fireEvent.change(smaller, { target: { value: 5 } });

    expect(onSizeRangeChange).toHaveBeenLastCalledWith([20, 5]);
  });
});
