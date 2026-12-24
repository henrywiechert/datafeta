// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render } from '@testing-library/react';
import { useVisualizationContext } from '../contexts/VisualizationContext';
import { initialState } from '../contexts/VisualizationContext/initialState';
import { resolveChartTypeParams, VisualizationProvider } from '../contexts/VisualizationContext/VisualizationProvider';
import type { Field } from '../types';
import { migrateLineVariant, migrateOverrideLineVariants } from './migrateLineVariant';

const field = (id: string, extra: Partial<Field> = {}): Field =>
  ({ id, columnName: id, type: 'dimension', flavour: 'discrete', dataType: 'string', ...extra });
const day = field('day', { flavour: 'continuous', dataType: 'datetime' });
const sales = field('sales', { type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum' });
const profit = { ...sales, id: 'profit', columnName: 'profit' };
const segment = field('segment');
const overTime = { xAxisFields: [day], yAxisFields: [sales] };
const overItems = { xAxisFields: [field('item')], yAxisFields: [sales] };

describe('migrateLineVariant', () => {
  test.each([
    ['several series over a date overlapped', { ...overTime, colorField: segment }, 'filled'],
    ['with swapped axes', { xAxisFields: [sales], yAxisFields: [day], colorField: segment }, 'filled'],
    ['with facets', { xAxisFields: [field('site'), day], yAxisFields: [sales], colorField: segment }, 'filled'],
    ['split by line style', { ...overTime, lineStyleField: segment }, 'filled'],
    ['continuous color, one line per value', { ...overTime, colorField: profit, lineColorMode: 'bySeries' }, 'filled'],
    ['continuous color along the line is one series', { ...overTime, colorField: profit }, 'stackedArea'],
    ['a single series looks the same', overTime, 'stackedArea'],
    ['over a discrete field they were stacked', { ...overItems, colorField: segment }, 'stackedArea'],
  ] as Array<[string, any, string]>)('%s: %#', (_name, chart, expected) => {
    expect(migrateLineVariant('area', chart)).toBe(expected);
  });

  test('leaves everything saved by this version alone', () => {
    (['line', 'filled', 'stackedArea', undefined] as const).forEach((variant) =>
      expect(migrateLineVariant(variant, { ...overTime, colorField: segment })).toBe(variant));
  });
});

test('a saved sheet is converted when it is opened, and only once', () => {
  const base = initialState.chartTypeParams;
  const old: any = { ...overTime, colorField: segment, chartTypeParams: { ...base, line: { ...base.line, variant: 'area', areaFillOpacity: 0.5 } } };
  const opened = resolveChartTypeParams(base, old);
  expect(opened.line).toEqual({ ...base.line, variant: 'filled', areaFillOpacity: 0.5 });
  // The user makes it a stacked area, saves it and opens it again.
  const saved = { ...old, chartTypeParams: { ...opened, line: { ...opened.line, variant: 'stackedArea' as const } } };
  expect(resolveChartTypeParams(base, saved).line.variant).toBe('stackedArea');
  // Older still: a flat setting on the sheet.
  expect(resolveChartTypeParams(base, { ...overTime, colorField: segment, lineVariant: 'area' }).line.variant).toBe('filled');
});

test('measures with an own chart type are converted too', () => {
  const overrides: any = { sales: { chartType: 'line', lineVariant: 'area' }, profit: { chartType: 'bar' } };
  expect(migrateOverrideLineVariants(overrides, { ...overTime, colorField: segment })).toEqual({
    sales: { chartType: 'line', lineVariant: 'filled' },
    profit: { chartType: 'bar' },
  });
  const current: any = { sales: { lineVariant: 'line' } };
  expect(migrateOverrideLineVariants(current, overTime)).toBe(current);
});

test('opening a saved sheet converts the sheet and its measures', () => {
  let state: any;
  const Probe = () => {
    state = useVisualizationContext().state;
    return null;
  };
  const params = initialState.chartTypeParams;
  const saved: any = {
    ...overTime,
    colorField: segment,
    chartTypeParams: { ...params, line: { ...params.line, variant: 'area' } },
    fieldOverrides: { sales: { chartType: 'line', lineVariant: 'area' } },
  };
  render(<VisualizationProvider initialState={saved}><Probe /></VisualizationProvider>);
  expect(state.chartTypeParams.line.variant).toBe('filled');
  expect(state.fieldOverrides.sales.lineVariant).toBe('filled');
});
