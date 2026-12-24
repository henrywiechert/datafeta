// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { connectionApi } from './connectionApi';
import { metadataApi } from './metadataApi';

/**
 * A request is cancelled by the signal its caller passes and by nothing else.
 * There used to be one shared controller for every call without a signal, so
 * any such call aborted the previous one from any other module.
 */
describe('request cancellation', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ message: 'ok', count: 1 }),
    }) as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const signals = () =>
    (global.fetch as jest.Mock).mock.calls.map(([, init]) => init.signal as AbortSignal | undefined);

  it('does not tie calls without a signal to each other', async () => {
    await Promise.all([metadataApi.getRowCount('orders'), connectionApi.disconnect()]);

    expect(signals()).toEqual([undefined, undefined]);
  });

  it("forwards the caller's own signal", async () => {
    const controller = new AbortController();

    await metadataApi.getRowCount('orders', undefined, undefined, undefined, undefined, controller.signal);

    expect(signals()).toEqual([controller.signal]);
  });
});
