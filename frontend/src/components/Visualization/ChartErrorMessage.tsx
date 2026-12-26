// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import { T } from '../../theme/tokens';

const STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  height: '100%',
  padding: 8,
  boxSizing: 'border-box',
  overflow: 'hidden',
  textAlign: 'center',
  fontSize: 12,
  color: T.textSecondary,
};

/** Shown in place of a chart that failed. The technical message is in the native tooltip. */
const ChartErrorMessage: React.FC<{ detail: string }> = ({ detail }) => (
  <div style={STYLE} title={detail}>
    <ErrorOutlineIcon sx={{ fontSize: 20, color: 'error.main' }} />
    <span>This chart could not be drawn</span>
  </div>
);

export default ChartErrorMessage;
