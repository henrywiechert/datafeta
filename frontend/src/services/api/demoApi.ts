// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { fetchWithErrorHandling, API_BASE_PREFIX } from './apiClient';
import type { SavedConfiguration } from '../../types';

export interface DemoDataset {
  id: string;
  label: string;
  description: string;
  /** Features the ready-made sheets show. */
  tags?: string[];
  database: string;
  table: string;
  snapshotId?: string;
}

export interface DemoDatasetConnectResponse {
  message: string;
  dataset: {
    id: string;
    type: 'csv' | 'clickhouse';
    database: string;
    table: string;
    snapshotId?: string | null;
  };
  /** The sheets of a sample that ships with the app. */
  configuration?: SavedConfiguration;
}

export const demoApi = {
  async listDemoDatasets(signal?: AbortSignal): Promise<{ datasets: DemoDataset[] }> {
    const response = await fetchWithErrorHandling(`${API_BASE_PREFIX}/demo/datasets`, {}, signal);
    return response.json();
  },

  async connectDemoDataset(datasetId: string, signal?: AbortSignal): Promise<DemoDatasetConnectResponse> {
    const response = await fetchWithErrorHandling(
      `${API_BASE_PREFIX}/demo/datasets/${encodeURIComponent(datasetId)}/connect`,
      { method: 'POST' },
      signal,
    );
    return response.json();
  },
};