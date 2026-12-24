// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Typography } from '@mui/material';
import { T } from '../../../theme/tokens';

/** Names a setting that only takes a fixed value, where others have a drop zone for a field. */
const FixedSettingLabel: React.FC<{ children: string }> = ({ children }) => (
  <Typography variant="caption" sx={{ display: 'block', textAlign: 'left', color: T.textMuted }}>
    {children}
  </Typography>
);

export default FixedSettingLabel;
