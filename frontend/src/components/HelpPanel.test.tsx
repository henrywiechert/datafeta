// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HelpPanel from './HelpPanel';
import { useHelpPanelStore } from '../stores';
import { parseHelpPage } from '../utils/helpTopics';

const PAGE_URL = 'http://localhost/help/filtering/';
const MANUAL_PAGE = `<html><body><nav><h2>Not a topic</h2></nav><article>
  <h1 id="top">Filter your data<a class="headerlink" href="#top">¶</a></h1><p>Intro</p>
  <h2 id="values">Keep or remove values<a class="headerlink" href="#values">¶</a></h2>
  <video src="../assets/a.webm" poster="../assets/a.png" controls muted></video>
  <p onclick="alert(1)">Drag a field. <a href="discrete-filters/">More</a></p>
  <h2 id="date">Filter by date</h2><p>Set the start.</p>
</article></body></html>`;

const serve = (html: string, ok = true) => {
  global.fetch = jest.fn().mockResolvedValue({ ok, text: async () => html }) as unknown as typeof fetch;
};

describe('parseHelpPage', () => {
  it('splits the page into topics with absolute addresses', () => {
    const page = parseHelpPage(MANUAL_PAGE, PAGE_URL)!;
    expect(page.title).toBe('Filter your data');
    expect(page.topics.map((topic) => topic.title)).toEqual(['Keep or remove values', 'Filter by date']);
    const { html } = page.topics[0];
    expect(html).toContain('src="http://localhost/help/assets/a.webm"');
    expect(html).toContain('poster="http://localhost/help/assets/a.png"');
    expect(html).toContain('href="http://localhost/help/filtering/discrete-filters/"');
    expect(html).toContain('target="_blank"');
    expect(html).not.toMatch(/onclick|Set the start/);
  });

  it('rejects a page that is not from the manual', () => {
    expect(parseHelpPage('<html><body><div id="root"></div></body></html>', PAGE_URL)).toBeNull();
  });
});

describe('HelpPanel', () => {
  const originalFetch = global.fetch;
  beforeEach(() => {
    jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  });
  afterEach(() => {
    act(() => useHelpPanelStore.getState().close());
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('shows the topics of the page, one open at a time, and closes', async () => {
    serve(MANUAL_PAGE);
    render(<HelpPanel />);
    expect(screen.queryByRole('complementary')).toBeNull();
    act(() => useHelpPanelStore.getState().openPage('filtering'));
    const panel = screen.getByRole('complementary', { name: 'Help' });
    expect(await within(panel).findByText(/Drag a field/)).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('button', { name: 'Filter by date' }));
    expect(within(panel).getByText('Set the start.')).toBeInTheDocument();
    await waitFor(() => expect(within(panel).queryByText(/Drag a field/)).toBeNull());
    await userEvent.click(within(panel).getByRole('button', { name: 'Close help' }));
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('enlarges the clip', async () => {
    serve(MANUAL_PAGE);
    act(() => useHelpPanelStore.getState().openPage('filtering'));
    render(<HelpPanel />);
    await userEvent.click(await screen.findByRole('button', { name: 'Enlarge the clip: Keep or remove values' }));
    expect(await screen.findByRole('dialog', { name: 'Keep or remove values' })).toBeInTheDocument();
  });

  it('says so when the manual is not installed', async () => {
    serve('<html><body><div id="root"></div></body></html>');
    act(() => useHelpPanelStore.getState().openPage('filtering'));
    render(<HelpPanel />);
    expect(await screen.findByText(/not available on this server/)).toBeInTheDocument();
  });
});
