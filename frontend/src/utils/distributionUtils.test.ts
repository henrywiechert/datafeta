// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field } from '../types';
import { isDistributionShape, needsDuplicateRows } from './distributionUtils';

const field = (type: Field['type'], flavour: Field['flavour']) =>
  ({ id: `${type}-${flavour}`, columnName: 'f', type, flavour } as Field);

const value = field('dimension', 'continuous');
const category = field('dimension', 'discrete');
const measure = field('measure', 'continuous');

describe('isDistributionShape', () => {
  it.each([
    ['one continuous dimension', [value], [], true],
    ['with a category', [category], [value], true],
    ['several values on one axis', [value, value], [category], true],
    ['continuous on both axes', [value], [value], false],
    ['no continuous dimension', [category], [category], false],
    ['a measure on an axis', [value], [measure], false],
    ['no fields', [], [], false],
  ])('%s', (_name, x, y, expected) => {
    expect(isDistributionShape(x, y)).toBe(expected);
  });
});

describe('needsDuplicateRows', () => {
  it.each([undefined, null, 'tick', 'density', 'scatter'] as const)('keeps them for %s', (chartType) => {
    expect(needsDuplicateRows([value], [category], chartType)).toBe(true);
  });

  // Never sampled: every row of the table would arrive.
  it.each(['gantt', 'pie'] as const)('leaves %s with distinct rows', (chartType) => {
    expect(needsDuplicateRows([value], [category], chartType)).toBe(false);
  });
});
