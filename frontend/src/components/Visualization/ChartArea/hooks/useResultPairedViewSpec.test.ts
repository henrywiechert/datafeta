// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { renderHook } from '@testing-library/react';
import { useResultPairedViewSpec } from './useResultPairedViewSpec';
import type { ViewSpec } from '../../../../viewPlanner';

const spec = (name: string) => ({ name } as unknown as ViewSpec);

describe('useResultPairedViewSpec', () => {
  const run = (initial: { viewSpec: ViewSpec | null; result: unknown; hash: string }) =>
    renderHook((p) => useResultPairedViewSpec(p.viewSpec, p.result, p.hash), { initialProps: initial });

  test('passes the spec through while the filters are unchanged', () => {
    const result = {};
    const { result: out, rerender } = run({ viewSpec: spec('a'), result, hash: 'f1' });
    const b = spec('b');
    rerender({ viewSpec: b, result, hash: 'f1' });
    expect(out.current).toBe(b);
  });

  test('keeps the old spec when only the filters changed, until new data arrives', () => {
    const oldResult = {};
    const a = spec('a');
    const { result: out, rerender } = run({ viewSpec: a, result: oldResult, hash: 'f1' });

    rerender({ viewSpec: spec('filtered'), result: oldResult, hash: 'f2' });
    expect(out.current).toBe(a);

    const filtered = spec('filtered-2');
    rerender({ viewSpec: filtered, result: {}, hash: 'f2' });
    expect(out.current).toBe(filtered);
  });

  test('once the new data is in, later spec changes (e.g. chart type) are not held', () => {
    const { result: out, rerender } = run({ viewSpec: spec('a'), result: {}, hash: 'f1' });
    const newResult = {};
    rerender({ viewSpec: spec('filtered'), result: newResult, hash: 'f2' });
    const chartType = spec('chart-type');
    rerender({ viewSpec: chartType, result: newResult, hash: 'f2' });
    expect(out.current).toBe(chartType);
  });
});
