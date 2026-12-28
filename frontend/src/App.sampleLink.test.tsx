// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { ConnectionProvider } from './contexts/ConnectionContext';
import { DataSourceProvider } from './contexts/DataSourceContext';
import { VisualizationProvider } from './contexts/VisualizationContext';
import ThemeRoot from './theme/ThemeRoot';
import { defaultAppConfig } from './services/api/appConfigApi';
import { apiService } from './apiService';

const mockOpenSample = jest.fn();
jest.mock('./hooks/useOpenSampleDataset', () => ({ useOpenSampleDataset: () => mockOpenSample }));

const mockAppConfig = jest.fn();
jest.mock('./contexts/AppConfigContext', () => ({
  useAppConfig: () => mockAppConfig(),
  useFileFormats: () => [],
}));

const appAt = (url: string) => {
  window.history.pushState({}, '', url);
  return (
    <ThemeRoot>
      <DataSourceProvider>
        <VisualizationProvider>
          <ConnectionProvider>
            <App />
          </ConnectionProvider>
        </VisualizationProvider>
      </DataSourceProvider>
    </ThemeRoot>
  );
};
const configured = (isLoading: boolean) => ({
  appConfig: defaultAppConfig, isLoading, error: null, isConnectorAllowed: () => true,
});

describe('links to a sample dataset (?demo=)', () => {
  let alert: jest.SpyInstance;
  beforeEach(() => {
    mockOpenSample.mockReset().mockResolvedValue(undefined);
    mockAppConfig.mockReset().mockReturnValue(configured(false));
    alert = jest.spyOn(window, 'alert').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    window.history.pushState({}, '', '/');
  });

  it('open the sample once, when the app config has loaded', async () => {
    mockAppConfig.mockReturnValue(configured(true));
    const { rerender } = render(appAt('/?demo=flights'));
    await screen.findByText('Data Sources');
    expect(mockOpenSample).not.toHaveBeenCalled();

    mockAppConfig.mockReturnValue(configured(false));
    rerender(appAt('/?demo=flights'));
    await waitFor(() => expect(mockOpenSample).toHaveBeenCalledWith('flights'));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(mockOpenSample).toHaveBeenCalledTimes(1);
  });

  it('say so when the sample cannot be opened', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockOpenSample.mockRejectedValue(new Error('Unknown demo dataset'));
    render(appAt('/?demo=nope'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('Unknown demo dataset')));
    expect(window.location.search).toBe('');
  });

  it('give way to a snapshot link', async () => {
    const loadSnapshot = jest.spyOn(apiService, 'loadSnapshot').mockReturnValue(new Promise(() => undefined));
    render(appAt('/?snapshot=abc&demo=flights'));
    await waitFor(() => expect(loadSnapshot).toHaveBeenCalledWith('abc'));
    expect(mockOpenSample).not.toHaveBeenCalled();
  });
});
