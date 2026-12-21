// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { renderHook, waitFor } from '@testing-library/react';
import type { Field, FilterConfig } from '../../../../types';
import { apiService } from '../../../../apiService';
import { EVENT_LAYER_MAX_EVENTS, type EventLayerSpec } from '../../../../viewPlanner/eventLayer';
import { buildEventLayerQuery, useEventLayer } from './useEventLayer';
import { clearLayerQueryCache } from './useLayerQuery';

jest.mock('../../../../apiService', () => ({
  apiService: { executeQueryArrow: jest.fn() },
}));

const executeQueryArrow = apiService.executeQueryArrow as jest.Mock;

const ts: Field = { id: 'ts', columnName: 'ts', type: 'dimension', flavour: 'continuous', dataType: 'datetime' };
const name: Field = { id: 'name', columnName: 'name', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const device: Field = { id: 'device', columnName: 'device', type: 'dimension', flavour: 'discrete', dataType: 'string', axis: 'y' };
const layer: EventLayerSpec = { eventField: name, positionField: ts, axis: 'x', facetFields: [device] };
const filters: Record<string, FilterConfig> = {
  zoom: { fieldId: 'z', columnName: 'ts', type: 'continuous', min: 1, max: 9, isZoomFilter: true },
  sensor: { fieldId: 's', columnName: 'sensor', type: 'discrete', selectedValues: ['A'] },
  device: { fieldId: 'd', columnName: 'device', type: 'discrete', selectedValues: ['d1'] },
};
const args = { layer, selectedTable: 't', selectedDatabase: null, filterConfigurations: filters, virtualTable: null, virtualColumns: [] };

describe('buildEventLayerQuery', () => {
  const query = buildEventLayerQuery(args)!;

  it('selects position, event and facet fields, without measures', () => {
    expect(query.dimensions?.map((d) => d.field).sort()).toEqual(['device', 'name', 'ts']);
    expect(query.measures ?? []).toEqual([]);
  });

  it('keeps the rows with an event, under the filters on its own columns only', () => {
    expect(query.filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'name', operator: 'is not null' }),
    ]));
    const filteredFields = (query.filters ?? []).map((f) => f.field);
    expect(filteredFields).toContain('ts');
    expect(filteredFields).not.toContain('sensor');
    expect(filteredFields).not.toContain('device');
  });

  it('orders by position and asks for one more event than it draws', () => {
    expect(query.orderBy).toEqual([{ field: 'ts' }]);
    expect(query.limit).toBe(EVENT_LAYER_MAX_EVENTS + 1);
  });
});

describe('useEventLayer', () => {
  const rows = [{ ts: new Date(Date.UTC(2026, 0, 1)), name: 'warmup' }];

  beforeEach(() => {
    clearLayerQueryCache();
    executeQueryArrow.mockReset();
    executeQueryArrow.mockResolvedValue({ rows, columns: [], row_count: rows.length });
  });

  it('is null without a layer', () => {
    const { result } = renderHook(() => useEventLayer({ ...args, layer: undefined }));
    expect(result.current).toBeNull();
    expect(executeQueryArrow).not.toHaveBeenCalled();
  });

  it('loads the events over Arrow', async () => {
    const { result } = renderHook(() => useEventLayer(args));
    expect(result.current).toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current?.status).toBe('ready'));
    expect((result.current as any).rows).toEqual(rows);
  });
});
