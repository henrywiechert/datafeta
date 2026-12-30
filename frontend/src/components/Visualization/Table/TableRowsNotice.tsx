// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Alert } from '@mui/material';

interface TableRowsNoticeProps {
  error: string | null;
  /** See useTableRowsQuery. */
  skipsMeasureFilters: boolean;
  /** Why the CSV export failed. The rows on screen are still valid. */
  exportError?: string | null;
}

/** One line above the data table: why it has no rows, why its export failed, or which filters it leaves out. */
const TableRowsNotice: React.FC<TableRowsNoticeProps> = ({ error, skipsMeasureFilters, exportError }) => {
  if (error) return <Alert severity="error">The rows could not be loaded: {error}</Alert>;
  if (exportError) return <Alert severity="error" sx={{ py: 0 }}>The export failed: {exportError}</Alert>;
  if (!skipsMeasureFilters) return null;
  return (
    <Alert severity="info" sx={{ py: 0 }}>
      This table shows single rows, so filters on aggregated values such as a sum are not applied.
    </Alert>
  );
};

export default TableRowsNotice;
