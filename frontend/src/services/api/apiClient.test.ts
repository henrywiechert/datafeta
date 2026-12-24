// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, fetchWithErrorHandling, isCancelled, setUnauthorizedHandler } from './apiClient';
import { queryApi } from './queryApi';

/** A failed fetch response as the backend sends it. */
function failedResponse(status: number, body: unknown, contentType = 'application/json') {
  return {
    ok: false,
    status,
    statusText: 'Status Text',
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

const caught = (promise: Promise<unknown>): Promise<ApiError> =>
  promise.then(() => { throw new Error('expected a rejection'); }, (error) => error);

describe('ApiError: the one error of every request', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn() as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    setUnauthorizedHandler(null);
  });

  it('carries status, code and detail of a failed response', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      failedResponse(404, { detail: "Table 'orders' not found.", code: 'not_found' }),
    );

    const error = await caught(fetchWithErrorHandling('/api/v1/data/columns'));

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404, code: 'not_found', detail: "Table 'orders' not found.", message: "Table 'orders' not found.",
    });
    expect(isCancelled(error)).toBe(false);
  });

  it('uses its own code when the response has none', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(failedResponse(502, 'Bad Gateway', 'text/html'));

    const error = await caught(fetchWithErrorHandling('/api/v1/data/columns'));

    expect(error).toMatchObject({ status: 502, code: 'http_error', detail: null, message: 'Bad Gateway' });
  });

  it('turns a validation list into a readable message and keeps the list', async () => {
    const detail = [
      { loc: ['body', 'port'], msg: 'Input should be a valid integer', type: 'int_parsing' },
      { loc: ['body', 'host'], msg: 'Field required', type: 'missing' },
    ];
    (global.fetch as jest.Mock).mockResolvedValue(failedResponse(422, { detail, code: 'validation_error' }));

    const error = await caught(fetchWithErrorHandling('/api/v1/data/connect'));

    expect(error.message).toBe('body -> port: Input should be a valid integer; body -> host: Field required');
    expect(error).toMatchObject({ status: 422, code: 'validation_error', detail });
  });

  it('marks a request aborted by its caller as cancelled', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' }));

    const error = await caught(fetchWithErrorHandling('/api/v1/data/columns'));

    expect(error).toMatchObject({ status: 0, code: 'cancelled', message: 'Request was cancelled' });
    expect(isCancelled(error)).toBe(true);
  });

  it('marks an unreachable server as a network error and keeps the message', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await caught(fetchWithErrorHandling('/api/v1/data/columns'));

    expect(error).toMatchObject({ status: 0, code: 'network_error', message: 'Failed to fetch' });
    expect(isCancelled(error)).toBe(false);
  });

  it('calls the unauthorized handler for a 401, and for nothing else', async () => {
    const onUnauthorized = jest.fn();
    setUnauthorizedHandler(onUnauthorized);

    (global.fetch as jest.Mock).mockResolvedValue(failedResponse(403, { detail: 'Forbidden' }));
    await caught(fetchWithErrorHandling('/api/v1/data/columns'));
    expect(onUnauthorized).not.toHaveBeenCalled();

    (global.fetch as jest.Mock).mockResolvedValue(
      failedResponse(401, { detail: 'Authentication required', code: 'authentication_required' }),
    );
    const error = await caught(fetchWithErrorHandling('/api/v1/data/columns'));
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledWith(error);
  });

  it.each([
    ['executeQuery', () => queryApi.executeQuery({} as any)],
    ['executeQueryArrow', () => queryApi.executeQueryArrow({} as any)],
    ['executeQueryArrowRaw', () => queryApi.executeQueryArrowRaw({} as any)],
  ])('%s fails with the same error and sends the session headers', async (_name, run) => {
    (global.fetch as jest.Mock).mockResolvedValue(
      failedResponse(500, { detail: 'Query execution error: boom', code: 'query_execution_error' }),
    );

    const error = await caught(run());

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 500, code: 'query_execution_error', message: 'Query execution error: boom' });
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json', 'X-Tab-Id': expect.any(String) });
  });

  it('treats an abort while a query body is read as cancelled', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      headers: { get: () => null },
      arrayBuffer: async () => { throw Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' }); },
    });

    const error = await caught(queryApi.executeQueryArrow({} as any));

    expect(error).toMatchObject({ code: 'cancelled', message: 'Request was cancelled' });
  });
});
