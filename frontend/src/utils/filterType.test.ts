// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { resolveFilterType } from './filterType';
import type { Field, FilterConfig } from '../types';

const field = (extra: Partial<Field>): Field => ({
  id: 'f', columnName: 'ts', type: 'dimension', flavour: 'discrete', dataType: 'datetime', ...extra,
});
const list: FilterConfig = { fieldId: 'f', columnName: 'ts', type: 'discrete', selectedValues: [], excludedValues: ['x'] };
const range: FilterConfig = { fieldId: 'f', columnName: 'ts', type: 'datetime', startDate: null, endDate: null };

it('gives whole dates a range, or a list once the chart made one', () => {
  expect(resolveFilterType(field({}), undefined)).toBe('datetime');
  expect(resolveFilterType(field({}), range)).toBe('datetime');
  expect(resolveFilterType(field({}), list)).toBe('discrete');
});

it('goes back to a range when the field is made continuous', () => {
  expect(resolveFilterType(field({ flavour: 'continuous' }), list)).toBe('datetime');
});

it('does not depend on the config for other fields', () => {
  expect(resolveFilterType(field({ dateTimePart: 'month', dateTimeMode: 'distinct' }), undefined)).toBe('discrete');
  expect(resolveFilterType(field({ dateTimePart: 'month', dateTimeMode: 'timeline', flavour: 'continuous' }), list)).toBe('datetime');
  expect(resolveFilterType(field({ dataType: 'string' }), undefined)).toBe('discrete');
  expect(resolveFilterType(field({ dataType: 'float', flavour: 'continuous' }), list)).toBe('continuous');
  expect(resolveFilterType(field({ dataType: 'float', type: 'measure', aggregation: 'sum' }), undefined)).toBe('measure');
});
