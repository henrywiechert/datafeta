// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Alert } from '@mui/material';

interface TableRowsNoticeProps {
  error: string | null;
  /** See useTableRowsQuery. */
  skipsMeasureFilters: boolean;
}

/** One line above the data table: why it has no rows, or which filters it leaves out. */
const TableRowsNotice: React.FC<TableRowsNoticeProps> = ({ error, skipsMeasureFilters }) => {
  if (error) return <Alert severity="error">The rows could not be loaded: {error}</Alert>;
  if (!skipsMeasureFilters) return null;
  return (
    <Alert severity="info" sx={{ py: 0 }}>
      This table shows single rows, so filters on aggregated values such as a sum are not applied.
    </Alert>
  );
};

export default TableRowsNotice;
