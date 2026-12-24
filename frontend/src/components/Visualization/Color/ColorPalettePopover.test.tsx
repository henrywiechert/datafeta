// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ColorPalettePopover from './ColorPalettePopover';

const open = (props: Partial<React.ComponentProps<typeof ColorPalettePopover>> = {}) => {
  render(<ColorPalettePopover fieldFlavour="discrete" currentSchemeId="tableau10" {...props} />);
  fireEvent.click(screen.getByRole('button'));
};

test('switches how discrete values get their colors', () => {
  const onColorOrderChange = jest.fn();
  open({ colorOrder: 'palette', onColorOrderChange });
  expect(screen.getByRole('button', { name: 'Palette order' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Stable' }));
  expect(onColorOrderChange).toHaveBeenCalledWith('stable');
});

test('has no switch where it has no effect', () => {
  open();
  expect(screen.queryByText('Color assignment')).toBeNull();
});
