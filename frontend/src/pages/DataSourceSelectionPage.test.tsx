// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DataSourceSelectionPage from './DataSourceSelectionPage';
import { useAppConfig } from '../contexts/AppConfigContext';
import { useConnection } from '../contexts/ConnectionContext';
import { apiService } from '../apiService';
import { defaultAppConfig } from '../services/api/appConfigApi';

jest.mock('../contexts/AppConfigContext', () => ({
  useAppConfig: jest.fn(),
  useFileFormats: () => [],
}));
jest.mock('../contexts/ConnectionContext', () => ({ useConnection: jest.fn() }));
jest.mock('../contexts/DataSourceContext', () => ({
  useDataSource: () => ({ setHivePartitionFiles: jest.fn() }),
}));
jest.mock('../apiService', () => ({
  apiService: { listDemoDatasets: jest.fn(), loadSnapshot: jest.fn() },
}));

const configuration = { sheets: [] };
const penguins = { id: 'penguins', label: 'Penguins', description: 'Three species.', tags: ['Box plot'], database: '', table: 'penguins' };

function setup({ isDemoMode = false, connection = {}, connectResult = {} } = {}) {
  (useAppConfig as jest.Mock).mockReturnValue({
    appConfig: { ...defaultAppConfig, isDemoMode, demoDatasets: { enabled: true, available: true } },
    isLoading: false,
    isConnectorAllowed: () => true,
  });
  const connectDemoDataset = jest.fn().mockResolvedValue({ dataset: { id: 'penguins' }, configuration, ...connectResult });
  (useConnection as jest.Mock).mockReturnValue({
    isConnected: false, isLoading: false, error: null, message: null, connectionDetails: null,
    connect: jest.fn(), disconnect: jest.fn(), connectDemoDataset, ...connection,
  });
  (apiService.listDemoDatasets as jest.Mock).mockResolvedValue({ datasets: [penguins] });
  const onLoadConfiguration = jest.fn().mockResolvedValue(undefined);
  render(<MemoryRouter><DataSourceSelectionPage onLoadConfiguration={onLoadConfiguration} /></MemoryRouter>);
  return { connectDemoDataset, onLoadConfiguration };
}

const card = () => screen.findByRole('button', { name: /Penguins/ });
const headings = () => screen.getAllByRole('heading').map((heading) => heading.textContent);

describe('sample datasets on the start page', () => {
  let confirm: jest.SpyInstance;
  beforeEach(() => { confirm = jest.spyOn(window, 'confirm').mockReturnValue(false); });
  afterEach(() => confirm.mockRestore());

  it('come first in demo mode', async () => {
    setup({ isDemoMode: true });
    expect(await card()).toHaveTextContent('Three species.');
    expect(headings()).toEqual(['Explore a sample dataset', 'Or use your own file']);
  });

  it('come after the connection form otherwise', async () => {
    setup();
    await card();
    expect(headings()).toEqual(['Connect to a Data Source', 'Explore a sample dataset']);
  });

  it('open with their sheets', async () => {
    const { connectDemoDataset, onLoadConfiguration } = setup();
    await userEvent.click(await card());
    await waitFor(() => expect(onLoadConfiguration).toHaveBeenCalledWith(configuration, { preserveConnection: true }));
    expect(connectDemoDataset).toHaveBeenCalledWith('penguins');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('load the snapshot of a ClickHouse sample', async () => {
    const snapshotConfiguration = { sheets: ['from snapshot'] };
    (apiService.loadSnapshot as jest.Mock).mockResolvedValue({ configuration: snapshotConfiguration });
    const { onLoadConfiguration } = setup({
      connectResult: { dataset: { id: 'penguins', snapshotId: 's1' }, configuration: undefined },
    });
    await userEvent.click(await card());
    await waitFor(() => expect(onLoadConfiguration).toHaveBeenCalledWith(snapshotConfiguration, { preserveConnection: true }));
    expect(apiService.loadSnapshot).toHaveBeenCalledWith('s1');
  });

  it('ask before replacing the user\'s own data', async () => {
    const { connectDemoDataset } = setup({ connection: { isConnected: true, connectionDetails: { type: 'clickhouse' } } });
    await userEvent.click(await card());
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(connectDemoDataset).not.toHaveBeenCalled();
  });

  it('switch from another sample without asking', async () => {
    const { connectDemoDataset } = setup({
      connection: { isConnected: true, connectionDetails: { type: 'csv', demo_dataset: 'penguins' } },
    });
    expect(await card()).toHaveTextContent('Open again');
    await userEvent.click(await card());
    await waitFor(() => expect(connectDemoDataset).toHaveBeenCalled());
    expect(confirm).not.toHaveBeenCalled();
  });
});
