// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HelpMenu from './HelpMenu';
import { chartControls } from './chartControls';
import { useTabletUi } from '../hooks/useTabletUi';
import { useHelpPanelStore } from '../stores';

jest.mock('../hooks/useTabletUi', () => ({ useTabletUi: jest.fn() }));

const openItem = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'Help' }));
  await userEvent.click(await screen.findByRole('menuitem', { name }));
};

describe('HelpMenu', () => {
  beforeEach(() => (useTabletUi as jest.Mock).mockReturnValue({ isTablet: false, isPortrait: false }));

  it('opens the chart controls and closes them again', async () => {
    render(<HelpMenu />);
    await openItem('Chart controls');
    const dialog = await screen.findByRole('dialog', { name: 'Chart controls' });
    expect(within(dialog).getByText('Double-click')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('lists touch controls on a tablet', async () => {
    (useTabletUi as jest.Mock).mockReturnValue({ isTablet: true, isPortrait: false });
    render(<HelpMenu />);
    await openItem('Chart controls');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Tap it, then choose where it goes')).toBeInTheDocument();
    expect(within(dialog).queryByText(/scroll|right-click/i)).toBeNull();
  });

  it.each([
    ['Field basics', 'field-basics'],
    ['Build a chart', 'building-charts'],
    ['Filter your data', 'filtering'],
    ['Combine tables', 'combining-tables'],
    ['Calculate new columns', 'calculated-columns'],
    ['Sheets and dashboards', 'sheets-dashboards'],
    ['Save and share', 'saving-sharing'],
  ])('opens "%s" beside the chart', async (item, page) => {
    render(<HelpMenu />);
    await openItem(item);
    expect(useHelpPanelStore.getState().page).toBe(page);
    act(() => useHelpPanelStore.getState().close());
  });

  it('opens the user manual in a new tab', async () => {
    const open = jest.spyOn(window, 'open').mockReturnValue(null);
    render(<HelpMenu />);
    await openItem('User manual');
    expect(open).toHaveBeenCalledWith('/help/', '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });
});

it('names the keys of the platform', () => {
  const text = (isMac: boolean) => JSON.stringify(chartControls(isMac));
  expect(text(true)).toContain('⌘ or ⌥ + scroll');
  expect(text(true)).not.toMatch(/Ctrl|Alt/);
  expect(text(false)).toContain('Alt + scroll');
  expect(text(false)).not.toMatch(/⌘|⌥/);
});
