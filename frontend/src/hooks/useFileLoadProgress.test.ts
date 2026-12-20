// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { act, renderHook } from '@testing-library/react';
import { connectionApi } from '../services/api';
import type { UploadProgressHandler } from '../services/api/apiClient';
import { useFileLoadProgress } from './useFileLoadProgress';

describe('useFileLoadProgress', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('shows the upload, then the server progress, and clears when done', async () => {
    const getLoadProgress = jest.spyOn(connectionApi, 'getLoadProgress').mockResolvedValue({
      file: 'big.csv', file_index: null, file_count: null, message: 'Converting for fast queries', percent: 40,
    });
    let reportUpload: UploadProgressHandler = () => undefined;
    let finish: () => void = () => undefined;
    const { result } = renderHook(() => useFileLoadProgress());

    let tracked: Promise<void>;
    act(() => {
      tracked = result.current.track((onUploadProgress) => {
        reportUpload = onUploadProgress;
        return new Promise<void>((resolve) => { finish = resolve; });
      });
    });
    expect(result.current.progress?.message).toBe('Starting');

    act(() => reportUpload(1024 ** 2, 4 * 1024 ** 2));
    expect(result.current.progress).toMatchObject({ message: 'Uploading 1.0 MB of 4.0 MB', percent: 25 });

    // No polling while the browser is still sending the file.
    await act(async () => { jest.advanceTimersByTime(600); });
    expect(getLoadProgress).not.toHaveBeenCalled();

    act(() => reportUpload(4 * 1024 ** 2, 4 * 1024 ** 2));
    await act(async () => { jest.advanceTimersByTime(600); });
    expect(getLoadProgress).toHaveBeenCalled();
    expect(result.current.progress).toMatchObject({ file: 'big.csv', message: 'Converting for fast queries', percent: 40 });

    await act(async () => {
      finish();
      await tracked;
    });
    expect(result.current.progress).toBeNull();
  });

  it('clears the progress when the request fails', async () => {
    jest.spyOn(connectionApi, 'getLoadProgress').mockResolvedValue(null);
    const { result } = renderHook(() => useFileLoadProgress());

    await act(async () => {
      await expect(result.current.track(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    });

    expect(result.current.progress).toBeNull();
  });
});
