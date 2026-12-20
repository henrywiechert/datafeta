// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect, useState } from 'react';
import { Box, LinearProgress, Typography } from '@mui/material';
import type { FileLoadProgress } from '../hooks/useFileLoadProgress';

const formatElapsed = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

function useElapsedSeconds(startedAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

interface FileLoadProgressPanelProps {
  progress: FileLoadProgress;
  /** Optional headline, e.g. "Adding data.csv (3.04 GB)". */
  title?: string;
}

/** What a file upload is doing: file, step, a bar (indeterminate when unmeasurable) and elapsed time. */
export const FileLoadProgressPanel: React.FC<FileLoadProgressPanelProps> = ({ progress, title }) => {
  const elapsed = useElapsedSeconds(progress.startedAt);
  const { file, fileIndex, fileCount, message, percent } = progress;
  // Each text is one string in its own element (browser translation replaces bare text nodes).
  const fileLabel = file && fileCount && fileCount > 1 ? `${file} (${fileIndex} of ${fileCount})` : file;
  const stepLabel = percent == null ? message : `${message}: ${Math.round(percent)}%`;

  return (
    <Box
      role="status"
      aria-live="polite"
      sx={{
        width: '100%',
        boxSizing: 'border-box',
        maxWidth: 560,
        mx: 'auto',
        py: 0.75,
        px: 1,
        bgcolor: 'action.hover',
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'divider',
        textAlign: 'left',
      }}
    >
      {title && (
        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
          <span>{title}</span>
        </Typography>
      )}
      {fileLabel && (
        <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }} noWrap>
          <span>{fileLabel}</span>
        </Typography>
      )}
      <LinearProgress
        variant={percent == null ? 'indeterminate' : 'determinate'}
        value={percent ?? undefined}
        sx={{ my: 0.75 }}
      />
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        <Typography variant="caption" sx={{ flex: 1, minWidth: 0 }}>
          <span>{stepLabel}</span>
        </Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
          <span>{formatElapsed(elapsed)}</span>
        </Typography>
      </Box>
    </Box>
  );
};
