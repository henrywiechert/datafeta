// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ChartTypeControl from './ChartTypeControl';

test('the area button has a tooltip', async () => {
  render(<ChartTypeControl chartType={undefined} onChange={jest.fn()} />);

  // MUI attaches the tooltip to the child of the button, so that is what is hovered.
  // eslint-disable-next-line testing-library/no-node-access
  fireEvent.mouseOver(screen.getByRole('button', { name: 'area chart' }).firstElementChild!);

  expect(await screen.findByRole('tooltip')).toHaveTextContent('Area Chart');
});
