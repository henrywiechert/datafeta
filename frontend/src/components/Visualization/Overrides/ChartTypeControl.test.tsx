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

test('the distribution menu offers the beeswarm', async () => {
  const onDistributionVariantChange = jest.fn();
  render(
    <ChartTypeControl
      chartType="tick"
      onChange={jest.fn()}
      distributionVariant="box-plot"
      onDistributionVariantChange={onDistributionVariantChange}
    />
  );

  fireEvent.click(screen.getByTestId('ArrowDropDownIcon'));
  const items = await screen.findAllByRole('menuitem');
  expect(items.map((item) => item.textContent)).toEqual(['Tick-Strip', 'Box-Plot', 'Beeswarm']);

  fireEvent.click(items[2]);
  expect(onDistributionVariantChange).toHaveBeenCalledWith('beeswarm');
});
