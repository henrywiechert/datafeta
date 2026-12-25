// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import AxisLabelStylePopover from './AxisLabelStylePopover';

const anchorEl = { getBoundingClientRect: () => new DOMRect(10, 10, 0, 0) };
const xStyle = { fontSize: 12, orientation: 'horizontal', categoryOrientation: 'vertical', heightPx: 40 } as const;
const yStyle = { fontSize: 12, orientation: 'vertical', widthPx: 40 } as const;
const section = () => within(screen.getByRole('group', { name: 'Category labels' }));

describe('AxisLabelStylePopover', () => {
  it('has a section for category labels only on an axis with categories', () => {
    const props = { anchorEl, onClose: jest.fn(), axis: 'x', style: xStyle, onChange: jest.fn() } as const;
    const { rerender } = render(<AxisLabelStylePopover {...props} />);
    expect(screen.queryByRole('group', { name: 'Category labels' })).toBeNull();
    rerender(<AxisLabelStylePopover {...props} hasCategories />);
    expect(section().getByText('Font Size: 10px')).toBeInTheDocument();
    expect(section().getByRole('button', { name: 'Angled' })).toBeInTheDocument();
  });

  it('changes the size of the category labels only, and keeps the size of the name row', () => {
    const onChange = jest.fn();
    render(
      <AxisLabelStylePopover
        anchorEl={anchorEl} onClose={jest.fn()} axis="y" hasCategories
        style={{ ...yStyle, categoryFontSize: 14 }} onChange={onChange}
      />,
    );
    expect(section().getByText('Font Size: 14px')).toBeInTheDocument();
    expect(section().queryByRole('button', { name: 'Vertical' })).toBeNull();
    fireEvent.change(section().getByRole('slider'), { target: { value: 18 } });
    expect(onChange.mock.calls).toEqual([[{ categoryFontSize: 18 }]]);
  });
});
