// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { isCancelled } from './apiClient';
import { connectionApi } from './connectionApi';

/** Minimal XMLHttpRequest stand-in: the test drives upload events and the response. */
class FakeXhr {
  static last: FakeXhr;
  upload: { onprogress?: (e: any) => void; onload?: (e: any) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  method = '';
  url = '';
  headers: Record<string, string> = {};
  body: FormData | null = null;
  withCredentials = false;
  status = 0;
  statusText = '';
  responseText = '';
  responseHeaders: Record<string, string> = {};

  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  getResponseHeader(name: string) {
    return this.responseHeaders[name.toLowerCase()] ?? null;
  }
  send(body: FormData) {
    this.body = body;
  }
  abort() {
    this.onabort?.();
  }
  respond(status: number, body: unknown, contentType = 'application/json') {
    this.status = status;
    this.responseHeaders['content-type'] = contentType;
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body);
    this.onload?.();
  }
}

describe('connectionApi upload progress', () => {
  const originalXhr = global.XMLHttpRequest;
  const originalFetch = global.fetch;

  beforeEach(() => {
    (global as any).XMLHttpRequest = FakeXhr;
    global.fetch = jest.fn() as any;
  });

  afterEach(() => {
    global.XMLHttpRequest = originalXhr;
    global.fetch = originalFetch;
  });

  it('reports upload progress and resolves to the JSON response', async () => {
    const onUploadProgress = jest.fn();
    const result = connectionApi.connect({ type: 'csv' }, [new File(['id\n1\n'], 'a.csv')], undefined, undefined, onUploadProgress);

    const xhr = FakeXhr.last;
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toMatch(/\/connect$/);
    expect(xhr.withCredentials).toBe(true);
    expect(xhr.headers['X-Tab-Id']).toBeTruthy();
    expect(xhr.body?.getAll('uploaded_files')).toHaveLength(1);

    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 200 });
    xhr.upload.onload?.({ lengthComputable: true, loaded: 200, total: 200 });
    xhr.respond(200, { message: 'ok' });

    await expect(result).resolves.toEqual({ message: 'ok' });
    expect(onUploadProgress.mock.calls).toEqual([[50, 200], [200, 200]]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('rejects with the detail of a JSON error', async () => {
    const result = connectionApi.addFiles([new File(['x'], 'a.csv')], undefined, undefined, jest.fn());

    FakeXhr.last.respond(400, { detail: 'Uploaded CSV file is empty or unreadable.', code: 'invalid_input' });

    await expect(result).rejects.toThrow('Uploaded CSV file is empty or unreadable.');
    // The upload path fails with the same typed error as fetch.
    await expect(result).rejects.toMatchObject({ name: 'ApiError', status: 400, code: 'invalid_input' });
  });

  it('aborts the upload when the signal fires', async () => {
    const controller = new AbortController();
    const result = connectionApi.stageFiles([new File(['x'], 'a.zip')], controller.signal, jest.fn());

    controller.abort();

    await expect(result).rejects.toThrow('Request was cancelled');
    expect(isCancelled(await result.catch((error) => error))).toBe(true);
  });

  it('reads the server load progress', async () => {
    const progress = { file: 'a.csv', file_index: 1, file_count: 2, message: 'Unpacking', percent: null };
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ progress }) });

    await expect(connectionApi.getLoadProgress()).resolves.toEqual(progress);
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toMatch(/\/connect\/progress$/);
  });
});
