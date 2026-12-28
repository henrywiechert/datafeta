// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useConnection } from '../contexts/ConnectionContext';

type LoadConfiguration = (config: any, options?: { preserveConnection?: boolean }) => Promise<void>;

/**
 * Opens a sample dataset with its sheets, which also goes to the visualization
 * page. Rejects if the server cannot open it.
 */
export function useOpenSampleDataset(onLoadConfiguration: LoadConfiguration): (datasetId: string) => Promise<void> {
  const { connectDemoDataset } = useConnection();

  return async (datasetId) => {
    const { configuration } = await connectDemoDataset(datasetId);
    await onLoadConfiguration(configuration, { preserveConnection: true });
  };
}
