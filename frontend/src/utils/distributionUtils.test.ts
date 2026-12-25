// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field } from '../types';
import { drawnDistributionVariant, needsDuplicateRows } from './distributionUtils';

const field = (type: Field['type'], flavour: Field['flavour']) =>
  ({ id: `${type}-${flavour}`, columnName: 'f', type, flavour } as Field);

const value = field('dimension', 'continuous');
const category = field('dimension', 'discrete');
const measure = field('measure', 'continuous');

describe('drawnDistributionVariant', () => {
  it.each([
    ['one continuous dimension', [value], [], 'box-plot'],
    ['with a category', [category], [value], 'box-plot'],
    ['several values on one axis', [value, value], [category], 'box-plot'],
    ['continuous on both axes', [value], [value], null],
    ['no continuous dimension', [category], [category], null],
    ['a measure on an axis', [value], [measure], null],
    ['no fields', [], [], null],
  ])('%s', (_name, x, y, expected) => {
    expect(drawnDistributionVariant(x, y, undefined, 'box-plot')).toBe(expected);
  });

  // What the generator draws for these types with a value and a category.
  it.each([undefined, null, 'tick', 'bar', 'line', 'scatter'] as const)('%s draws the variant', (chartType) => {
    expect(drawnDistributionVariant([value], [category], chartType, 'beeswarm')).toBe('beeswarm');
  });

  it.each(['gantt', 'heatmap', 'pie', 'map', 'density'] as const)('%s has marks of its own', (chartType) => {
    expect(drawnDistributionVariant([value], [category], chartType, 'box-plot')).toBeNull();
  });

  it('a density chart with the values on Y falls back to the variant', () => {
    expect(drawnDistributionVariant([category], [value], 'density', 'box-plot')).toBe('box-plot');
  });

  it('is a tick strip by default', () => {
    expect(drawnDistributionVariant([value], [], 'tick', undefined)).toBe('tick-strip');
  });
});

describe('needsDuplicateRows', () => {
  it('a density chart needs them, whatever the variant', () => {
    expect(needsDuplicateRows([value], [category], 'density', 'tick-strip')).toBe(true);
    expect(needsDuplicateRows([value], [], 'density', 'box-plot')).toBe(true);
  });

  it('a beeswarm needs them', () => {
    expect(needsDuplicateRows([value], [category], 'tick', 'beeswarm')).toBe(true);
    expect(needsDuplicateRows([category], [value], undefined, 'beeswarm')).toBe(true);
  });

  // Equal ticks cover each other, so more rows would only be sampled earlier.
  it('a tick strip does not', () => {
    expect(needsDuplicateRows([value], [category], 'tick', 'tick-strip')).toBe(false);
  });

  // Never sampled: every row of the table would arrive.
  it.each(['gantt', 'pie'] as const)('%s does not, although a beeswarm was selected before', (chartType) => {
    expect(needsDuplicateRows([value], [category], chartType, 'beeswarm')).toBe(false);
  });

  it('nor do other axes', () => {
    expect(needsDuplicateRows([value], [value], 'density', 'beeswarm')).toBe(false);
    expect(needsDuplicateRows([value], [measure], 'tick', 'beeswarm')).toBe(false);
  });
});
