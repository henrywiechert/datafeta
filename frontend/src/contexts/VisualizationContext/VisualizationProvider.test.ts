// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { resolveChartTypeParams, LegacyChartTypeParamFields, VisualizationProvider } from './VisualizationProvider';
import { useVisualizationContext } from './useVisualizationContext';
import { initialState } from './initialState';
import { createEmptyVisualizationState } from '../SheetContext';
import { DEFAULT_MAP_PARAMS } from '../../types';

describe('resolveChartTypeParams', () => {
  const base = initialState.chartTypeParams;

  it('returns defaults when source is undefined', () => {
    expect(resolveChartTypeParams(base, undefined)).toEqual(base);
  });

  it('returns defaults when source has neither grouped params nor legacy fields', () => {
    expect(resolveChartTypeParams(base, {})).toEqual(base);
  });

  it('uses grouped chartTypeParams when present', () => {
    const source: LegacyChartTypeParamFields = {
      chartTypeParams: {
        line: { variant: 'area', areaFillOpacity: 0.3, colorMode: 'alongPath', seriesLabels: 'off' },
        distribution: { variant: 'box-plot' },
        table: { page: 4 },
        density: base.density,
      },
    };

    const result = resolveChartTypeParams(base, source);

    expect(result.line).toEqual({ variant: 'stackedArea', areaFillOpacity: 0.3, colorMode: 'alongPath', seriesLabels: 'off' });
    expect(result.distribution.variant).toBe('box-plot');
    expect(result.table).toEqual({ page: 4 });
    expect(result.density).toEqual(base.density);
  });

  it('migrates legacy flat fields when grouped chartTypeParams is missing', () => {
    const source: LegacyChartTypeParamFields = {
      lineVariant: 'area',
      areaFillOpacity: 0.7,
      distributionVariant: 'box-plot',
      tablePage: 5,
    };

    const result = resolveChartTypeParams(base, source);

    expect(result.line).toEqual({ variant: 'stackedArea', areaFillOpacity: 0.7, colorMode: 'alongPath', seriesLabels: 'off' });
    expect(result.distribution.variant).toBe('box-plot');
    expect(result.table).toEqual({ page: 5 });
  });

  it('prefers grouped values over legacy flat fields when both are present', () => {
    const source: LegacyChartTypeParamFields = {
      chartTypeParams: {
        line: { variant: 'area', areaFillOpacity: 0.25, colorMode: 'alongPath', seriesLabels: 'off' },
        distribution: { variant: 'tick-strip' },
        table: { page: 0 },
        density: base.density,
      },
      lineVariant: 'line',
      areaFillOpacity: 0.9,
      distributionVariant: 'box-plot',
      tablePage: 7,
    };

    const result = resolveChartTypeParams(base, source);

    expect(result.line).toEqual({ variant: 'stackedArea', areaFillOpacity: 0.25, colorMode: 'alongPath', seriesLabels: 'off' });
    expect(result.distribution.variant).toBe('tick-strip');
    expect(result.table).toEqual({ page: 0 });
  });

  it('fills missing fields from defaults when partial grouped data is provided', () => {
    const source: LegacyChartTypeParamFields = {
      // Only `line` is supplied via grouped; everything else should default.
      chartTypeParams: { line: { variant: 'area', areaFillOpacity: 0.5, colorMode: 'alongPath', seriesLabels: 'off' } },
    };

    const result = resolveChartTypeParams(base, source);

    expect(result.line).toEqual({ variant: 'stackedArea', areaFillOpacity: 0.5, colorMode: 'alongPath', seriesLabels: 'off' });
    expect(result.distribution).toEqual(base.distribution);
    expect(result.table).toEqual(base.table);
    expect(result.density).toEqual(base.density);
  });

  it('falls back per-field when a grouped sub-object is partial', () => {
    // Edge case: grouped.line is present but missing `areaFillOpacity`.
    // Legacy `areaFillOpacity` is consulted next, then defaults.
    // Cast bypasses the structural type so we can simulate a sheet persisted
    // before the field existed.
    const source = {
      chartTypeParams: { line: { variant: 'area' } } as never,
      areaFillOpacity: 0.88,
    } as LegacyChartTypeParamFields;

    const result = resolveChartTypeParams(base, source);

    expect(result.line.variant).toBe('stackedArea');
    expect(result.line.areaFillOpacity).toBe(0.88);
  });

  it('does not mutate the base or the source', () => {
    const baseClone = JSON.parse(JSON.stringify(base));
    const source: LegacyChartTypeParamFields = {
      lineVariant: 'area',
    };
    const sourceClone = JSON.parse(JSON.stringify(source));

    resolveChartTypeParams(base, source);

    expect(base).toEqual(baseClone);
    expect(source).toEqual(sourceClone);
  });
});

describe('resolveChartTypeParams: map', () => {
  const base = initialState.chartTypeParams;

  it('defaults to automatic binning when a sheet has no map params', () => {
    expect(resolveChartTypeParams(base, {}).map).toEqual({ ...DEFAULT_MAP_PARAMS });
  });

  it('ignores the old extentMode and keeps saved binning', () => {
    const legacy = { chartTypeParams: { map: { extentMode: 'world' } } } as any;
    expect(resolveChartTypeParams(base, legacy).map).toEqual({ ...DEFAULT_MAP_PARAMS });
    const saved = { chartTypeParams: { map: { binning: 'points', binWidth: 0.5 } } } as any;
    expect(resolveChartTypeParams(base, saved).map).toEqual({ ...DEFAULT_MAP_PARAMS, binning: 'points', binWidth: 0.5 });
  });

  it('keeps a saved outlines basemap and ignores unknown values', () => {
    const outlines = { chartTypeParams: { map: { basemap: 'outlines' } } } as any;
    expect(resolveChartTypeParams(base, outlines).map.basemap).toBe('outlines');
    const unknown = { chartTypeParams: { map: { basemap: 'satellite' } } } as any;
    expect(resolveChartTypeParams(base, unknown).map.basemap).toBe('tiles');
  });

  it('keeps a saved region level, ignores unknown values and the old region field setting', () => {
    const saved = { chartTypeParams: { map: { regionField: 'country', regionLevel: 'admin1' } } } as any;
    expect(resolveChartTypeParams(base, saved).map).toMatchObject({ regionLevel: 'admin1' });
    expect(resolveChartTypeParams(base, saved).map).not.toHaveProperty('regionField');
    const unknown = { chartTypeParams: { map: { regionLevel: 'districts' } } } as any;
    expect(resolveChartTypeParams(base, unknown).map).toMatchObject({ regionLevel: 'auto' });
  });

  it('keeps the 100% setting and defaults it for older sheets', () => {
    expect(resolveChartTypeParams(base, { chartTypeParams: { stack: { percent: true } } }).stack.percent).toBe(true);
    expect(resolveChartTypeParams(base, {}).stack.percent).toBe(false);
  });
});

describe('color assignment of discrete values', () => {
  const orderWith = (saved?: Record<string, unknown>) =>
    renderHook(() => useVisualizationContext(), {
      wrapper: ({ children }: { children: React.ReactNode }) =>
        React.createElement(VisualizationProvider, { initialState: saved as any, children }),
    }).result.current.state.categoryColorOrder;

  it('is palette order for new sheets', () => {
    expect(orderWith()).toBe('palette');
    expect(orderWith({ ...createEmptyVisualizationState() })).toBe('palette');
  });

  it('stays stable for sheets saved before the setting, and is kept once saved', () => {
    const { categoryColorOrder: _missing, ...older } = createEmptyVisualizationState();
    expect(orderWith(older)).toBe('stable');
    expect(orderWith({ ...older, categoryColorOrder: 'stable' })).toBe('stable');
    expect(orderWith({ ...older, categoryColorOrder: 'palette' })).toBe('palette');
  });
});

describe('cancelOperation', () => {
  const renderContext = () =>
    renderHook(() => useVisualizationContext(), {
      wrapper: ({ children }: { children: React.ReactNode }) =>
        React.createElement(VisualizationProvider, null, children),
    });

  it('stops the running work of a started operation', () => {
    const stopQuery = jest.fn();
    const { result } = renderContext();

    act(() => result.current.startOperation('query', true, stopQuery));
    act(() => result.current.cancelOperation());

    expect(stopQuery).toHaveBeenCalledTimes(1);
  });

  it('leaves an operation alone once it has completed', () => {
    const stopQuery = jest.fn();
    const { result } = renderContext();

    act(() => result.current.startOperation('query', true, stopQuery));
    act(() => result.current.completeOperation('query'));
    act(() => result.current.cancelOperation());

    expect(stopQuery).not.toHaveBeenCalled();
  });
});
