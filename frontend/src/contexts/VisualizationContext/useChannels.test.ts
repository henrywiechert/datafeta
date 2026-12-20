// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { renderHook } from '@testing-library/react';
import { useChannels } from './useChannels';
import { initialState } from './initialState';

let mockState: any;
jest.mock('./useVisualizationContext', () => ({
  useVisualizationContext: () => ({ state: mockState }),
}));

const country = { id: 'country-id', columnName: 'country', type: 'dimension', flavour: 'discrete', dataType: 'string' } as any;

describe('useChannels region field', () => {
  it('reaches the channels while the sheet renders as a map', () => {
    mockState = { ...initialState, globalChartType: 'map', regionField: country };
    expect(renderHook(() => useChannels()).result.current.region.field).toBe(country);
  });

  it('stays in state but is not applied by other chart types', () => {
    mockState = { ...initialState, globalChartType: 'bar', regionField: country };
    expect(renderHook(() => useChannels()).result.current.region.field).toBeNull();
  });
});
