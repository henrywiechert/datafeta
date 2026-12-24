// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import LineFillControl from './LineFillControl';

const setup = (variant: 'line' | 'filled' | 'stackedArea') => {
  const onVariantChange = jest.fn();
  const onOpacityChange = jest.fn();
  render(<LineFillControl variant={variant} opacity={0.3} onVariantChange={onVariantChange} onOpacityChange={onOpacityChange} />);
  fireEvent.click(screen.getByRole('button', { name: /fill/i }));
  return { onVariantChange, onOpacityChange };
};

describe('LineFillControl', () => {
  it('turns the fill of a line on; the opacity shows only with a fill', () => {
    const { onVariantChange } = setup('line');
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filled' }));
    expect(onVariantChange).toHaveBeenCalledWith('filled');
  });

  it('turns the fill off and changes its opacity', () => {
    const { onVariantChange, onOpacityChange } = setup('filled');
    fireEvent.change(screen.getByRole('slider'), { target: { value: 0.5 } });
    expect(onOpacityChange).toHaveBeenCalledWith(0.5);
    fireEvent.click(screen.getByRole('button', { name: 'Off' }));
    expect(onVariantChange).toHaveBeenCalledWith('line');
  });

  it('offers only the opacity for an area, which is always filled', () => {
    setup('stackedArea');
    expect(screen.getByRole('slider')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Off' })).toBeNull();
  });
});
