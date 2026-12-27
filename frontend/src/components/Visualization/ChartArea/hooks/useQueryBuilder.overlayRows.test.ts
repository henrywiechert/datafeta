// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/** Overlays that summarise the rows need the ones that occur several times. */
import { renderHook } from '@testing-library/react';
import type { Field } from '../../../../types';
import { DEFAULT_OVERLAYS, OverlayParams, OverlayType } from '../../../../observable-plot-generator/overlays/types';
import { useQueryBuilder } from './useQueryBuilder';

const field = (columnName: string, extra: Partial<Field> = {}): Field => ({
  id: columnName, columnName, type: 'dimension', flavour: 'continuous', dataType: 'float', ...extra,
});
const site = field('site', { flavour: 'discrete', dataType: 'string' });
const sales = field('sales', { type: 'measure', aggregation: 'sum' });

const withOverlay = (type?: OverlayType, params: OverlayParams = {}) =>
  DEFAULT_OVERLAYS.map((o) => (o.type === type ? { ...o, enabled: true, params: { ...o.params, ...params } } : o));

function build(overlays = withOverlay(), extra: object = {}) {
  const props: any = {
    selectedTable: 't', selectedDatabase: null,
    xAxisFields: [field('a')], yAxisFields: [field('b')],
    encodingFields: {}, filterConfigurations: {}, labelFields: [], tooltipFields: [],
    virtualTable: null, virtualColumns: [],
    additionalColorFields: [], additionalSizeFields: [], additionalLabelFields: [],
    measureGroupMembers: [], measureValuesSourceFields: [], fieldOverrides: {},
    overlays,
    ...extra,
  };
  const { queryDescription, overlaysNeedAllRows } = renderHook(() => useQueryBuilder(props)).result.current;
  const distinct = queryDescription!.optimization_hints!.enable_global_distinct;
  return { distinct, overlaysNeedAllRows };
}

const DISTINCT = { distinct: true, overlaysNeedAllRows: false };
const ALL_ROWS = { distinct: false, overlaysNeedAllRows: true };

it('asks a scatter chart without overlays for distinct rows', () => {
  expect(build()).toEqual(DISTINCT);
});

it.each<OverlayType>(['linearRegression', 'density', 'hexbin', 'referenceLines'])('keeps all rows for %s', (type) => {
  expect(build(withOverlay(type))).toEqual(ALL_ROWS);
});

it.each<OverlayType>(['marginalRug', 'crosshair'])('does not for %s, which only marks positions', (type) => {
  expect(build(withOverlay(type))).toEqual(DISTINCT);
});

it('keeps all rows for a moving average, on a line chart only', () => {
  expect(build(withOverlay('movingAverage'), { globalChartType: 'line' })).toEqual(ALL_ROWS);
  expect(build(withOverlay('movingAverage'))).toEqual(DISTINCT);
});

it('keeps distinct rows for reference lines that are the same with them', () => {
  expect(build(withOverlay('referenceLines', { refStats: ['min', 'max'], refValue: 5 }))).toEqual(DISTINCT);
  expect(build(withOverlay('referenceLines', { refStats: ['min', 'median'] }))).toEqual(ALL_ROWS);
});

it('keeps distinct rows where the enabled overlay is not drawn', () => {
  const overlays = withOverlay('linearRegression');
  expect(build(overlays, { xAxisFields: [site] })).toEqual(DISTINCT);
  expect(build(overlays, { globalChartType: 'map' })).toEqual(DISTINCT);
  expect(build(overlays, {
    globalChartType: 'line', lineVariant: 'stackedArea', encodingFields: { colorField: site },
  })).toEqual(DISTINCT);
});

it('changes nothing for grouped rows', () => {
  expect(build(withOverlay('linearRegression'), { encodingFields: { colorField: sales } }))
    .toEqual({ distinct: false, overlaysNeedAllRows: false });
});
