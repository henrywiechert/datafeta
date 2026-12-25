// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { buildCategoryTickFormatter } from '../../../../observable-plot-generator/utils/categoryTickFormatter';
import type { GridResultModel } from '../../../../observable-plot-generator/gridModel';
import { categoryTicksFor, gridHasCategories } from './categoryTicks';

const LABEL = 'A category name that is too long for any gutter';
const band = (extra: object = {}): any => ({ y: { type: 'band', domain: [LABEL], ...extra } });

describe('categoryTicksFor', () => {
  it('leaves other axes alone', () => {
    expect(categoryTicksFor({ y: { domain: [0, 1] } }, 'y', 100)).toBeUndefined();
    expect(categoryTicksFor(band(), 'x', 100)).toBeUndefined();
    expect(categoryTicksFor(undefined, 'y', 100)).toBeUndefined();
  });

  it('draws in 10 px without a setting', () => {
    const ticks = categoryTicksFor(band(), 'y', 130)!;
    expect(ticks.mark).toEqual({ fontSize: 10, textOverflow: 'ellipsis', lineWidth: 20 });
    expect(ticks.tickFormat!(LABEL)).toBe(buildCategoryTickFormatter('y', undefined, 130)(LABEL));
  });

  it('cuts larger labels earlier in the same gutter', () => {
    const lengthAt = (fontSize: number) => categoryTicksFor(band(), 'y', 130, fontSize)!.tickFormat!(LABEL).length;
    expect([8, 10, 20].map(lengthAt)).toEqual([25, 20, 10]);
    expect(categoryTicksFor(band(), 'y', 130, 20)!.mark).toEqual({ fontSize: 20, textOverflow: 'ellipsis', lineWidth: 10 });
  });

  it('applies the format of the chart first, and leaves dates to Plot', () => {
    const tickFormat = (value: unknown) => `<${value}>`;
    expect(categoryTicksFor(band({ tickFormat }), 'y', 400)!.tickFormat!('a')).toBe('<a>');
    expect(categoryTicksFor(band({ domain: [new Date(0), null] }), 'y', 400)!.tickFormat).toBeUndefined();
  });

  it('covers sized heatmap cells, whose scale is numeric', () => {
    const options: any = { x: { domain: [-0.5, 0.5], tickFormat: () => LABEL }, __discreteAxes: { x: true, y: true } };
    const ticks = categoryTicksFor(options, 'x', 70, 10)!;
    expect(ticks.tickFormat!(0)).toBe('A categ...');
  });
});

it('gridHasCategories looks at all cells', () => {
  const grid = {
    cells: [{ content: { kind: 'pie' } }, { content: { kind: 'plot', options: { x: { domain: [0, 1] }, ...band() } } }],
  } as unknown as GridResultModel;
  expect([gridHasCategories(grid, 'x'), gridHasCategories(grid, 'y')]).toEqual([false, true]);
});
