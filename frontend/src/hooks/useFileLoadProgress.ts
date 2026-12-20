// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Progress of file uploads (stage, connect, add files): first the bytes the
 * browser sends, then what the server reports while it processes them
 * (saving, unpacking, detecting column types, converting).
 */
import { useCallback, useState } from 'react';
import { connectionApi } from '../services/api';
import type { UploadProgressHandler } from '../services/api/apiClient';
import { formatBytes } from '../utils/formatBytes';

const POLL_INTERVAL_MS = 500;

export interface FileLoadProgress {
  /** Date.now() when tracking started, for the elapsed time. */
  startedAt: number;
  message: string;
  /** 0-100 when the step is measurable, else null (indeterminate). */
  percent: number | null;
  file: string | null;
  fileIndex: number | null;
  fileCount: number | null;
}

type ProgressStep = Omit<FileLoadProgress, 'startedAt'>;

const step = (message: string, percent: number | null = null): ProgressStep => ({
  message,
  percent,
  file: null,
  fileIndex: null,
  fileCount: null,
});

export function useFileLoadProgress() {
  const [progress, setProgress] = useState<FileLoadProgress | null>(null);

  /**
   * Run upload requests, showing their progress until they finish. ``run``
   * passes ``onUploadProgress`` to each request; once a request's body is
   * sent, the server's progress is polled until the next upload starts.
   */
  const track = useCallback(async <T,>(
    run: (onUploadProgress: UploadProgressHandler) => Promise<T>,
  ): Promise<T> => {
    const startedAt = Date.now();
    let active = true;
    let uploading = false;
    const show = (update: ProgressStep) => {
      if (active) setProgress({ startedAt, ...update });
    };

    const onUploadProgress: UploadProgressHandler = (loaded, total) => {
      uploading = loaded < total;
      show(uploading
        ? step(`Uploading ${formatBytes(loaded)} of ${formatBytes(total)}`, (loaded * 100) / total)
        : step('Processing on the server'));
    };

    const poll = async () => {
      if (uploading) return;
      try {
        const server = await connectionApi.getLoadProgress();
        if (server && !uploading) {
          show({
            message: server.message,
            percent: server.percent,
            file: server.file,
            fileIndex: server.file_index,
            fileCount: server.file_count,
          });
        }
      } catch {
        // Keep the last state: the upload request itself reports real errors.
      }
    };

    show(step('Starting'));
    const timer = window.setInterval(poll, POLL_INTERVAL_MS);
    try {
      return await run(onUploadProgress);
    } finally {
      active = false;
      window.clearInterval(timer);
      setProgress(null);
    }
  }, []);

  return { progress, track };
}
