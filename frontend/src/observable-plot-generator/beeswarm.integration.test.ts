// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Where the dots of a beeswarm are drawn, for each way a distribution chart can
 * be built. Uses the real Plot library, as the dots are placed while it draws.
 */
import * as Plot from '@observablehq/plot';
import { getMarkDatum } from '../components/Visualization/ChartGrid/utils/markElementUtils';
import { DistributionVariant, Field, UserChartType } from '../types';
import { generatePlot } from './observablePlotGenerator';
import { ChartGenerationContext } from './types';

// The ES module builds need a transform that Jest does not apply to node_modules; the
// UMD build of Plot asks for d3 under this name.
jest.mock('d3@7.9.2/dist/d3.min.js', () => jest.requireActual('../../node_modules/d3/dist/d3.js'), { virtual: true });
jest.mock('d3', () => jest.requireActual('../../node_modules/d3/dist/d3.js'));
jest.mock('@observablehq/plot', () => jest.requireActual('../../node_modules/@observablehq/plot/dist/plot.umd.js'));

const dimension = (id: string, flavour: Field['flavour'] = 'discrete'): Field =>
  ({ id, columnName: id, type: 'dimension', flavour, dataType: flavour === 'continuous' ? 'integer' : 'string' });
const value = dimension('value', 'continuous');
const other = dimension('other', 'continuous');
const cat = dimension('cat');
const site = dimension('site');

// Ten rows per category with the same value, and one apart from them.
const rows = ['s1', 's2'].flatMap((s) => ['a', 'b'].flatMap((c) =>
  Array.from({ length: 11 }, (_, i) => ({ site: s, cat: c, value: i === 10 ? 90 : 50, other: i }))
));

function cellsOf(xFields: Field[], yFields: Field[], extra: Partial<ChartGenerationContext> = {}): any[] {
  const context: ChartGenerationContext = {
    xFields,
    yFields,
    color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    manualSize: 3,
    queryResult: { columns: [], rows, row_count: rows.length },
    distributionVariant: 'beeswarm',
    ...extra,
  };
  return generatePlot(context).cells
    .filter((cell) => cell.content.kind === 'plot')
    .map((cell) => (cell.content as any).options);
}

/** Plot shifts all marks by half a pixel on screens with a low resolution, as here. */
const PIXEL_SHIFT = 0.5;

/** The drawn dots of one cell, with the row of each and its distance from the middle of its band. */
function drawnDots(options: any, valueAxis: 'x' | 'y') {
  const plot: any = Plot.plot({ ...options, width: 400, height: 400, document });
  const bandAxis = valueAxis === 'x' ? 'y' : 'x';
  const band = plot.scale(bandAxis);
  const values = plot.scale(valueAxis);
  // eslint-disable-next-line testing-library/no-node-access
  const circles = Array.from(plot.querySelectorAll('circle')) as SVGCircleElement[];
  const dots = circles.map((circle) => {
    const row = getMarkDatum(circle, -1, options.__customTooltip.data);
    // eslint-disable-next-line testing-library/no-node-access
    const shift = /translate\(([-\d.]+),([-\d.]+)\)/.exec(circle.parentElement!.getAttribute('transform') ?? '');
    const at = (axis: 'x' | 'y') =>
      Number(circle.getAttribute(`c${axis}`)) + Number(shift?.[axis === 'x' ? 1 : 2] ?? 0) - PIXEL_SHIFT;
    const category = band.domain.length > 1 ? row.cat : band.domain[0];
    return {
      row,
      radius: Number(circle.getAttribute('r')),
      offValue: at(valueAxis) - values.apply(row.value),
      offMiddle: at(bandAxis) - (band.apply(category) + band.bandwidth / 2),
      position: at(bandAxis),
    };
  });
  return { dots, bandwidth: band.bandwidth as number, plot };
}

describe('beeswarm', () => {
  it.each<[string, Field[], Field[], 'x' | 'y', number, UserChartType | undefined]>([
    ['one value on X', [value], [], 'x', 44, undefined],
    ['one value on Y', [], [value], 'y', 44, undefined],
    ['categories on Y', [value], [cat], 'x', 44, undefined],
    ['categories on X', [cat], [value], 'y', 44, undefined],
    ['chosen as distribution chart', [value], [cat], 'x', 44, 'tick'],
    ['facets and categories', [value], [site, cat], 'x', 22, undefined],
    ['facets on both axes', [site, value], [cat], 'x', 22, undefined],
  ])('%s: one dot per row, inside its band', (_name, x, y, valueAxis, perCell, globalChartType) => {
    const cells = cellsOf(x, y, { globalChartType });

    expect(cells.length).toBe(44 / perCell);
    for (const cell of cells) {
      const { dots, bandwidth } = drawnDots(cell, valueAxis);
      expect(dots).toHaveLength(perCell);
      for (const dot of dots) {
        expect(dot.offValue).toBeCloseTo(0, 3);
        expect(Math.abs(dot.offMiddle) + dot.radius).toBeLessThanOrEqual(bandwidth / 2 + 1e-6);
      }
      // The equal values lie side by side.
      const positions = new Set(dots.filter((dot) => dot.row.value === 50).map((dot) => dot.position.toFixed(3)));
      expect(positions.size).toBe(dots.filter((dot) => dot.row.value === 50).length);
    }
  });

  it('draws no ticks, and the other variants no swarm', () => {
    const labels = (variant: DistributionVariant) => {
      const plot = Plot.plot({ ...cellsOf([value], [cat], { distributionVariant: variant })[0], document });
      // eslint-disable-next-line testing-library/no-node-access
      return Array.from(plot.querySelectorAll('g[aria-label]')).map((g) => g.getAttribute('aria-label'));
    };

    expect(labels('beeswarm')).not.toContain('tick');
    expect(labels('beeswarm')).toContain('dot');
    expect(labels('tick-strip')).toContain('tick');
    expect(labels('box-plot')).not.toContain('dot');
  });

  it('colors the dots by a field', () => {
    const [cell] = cellsOf([value], [cat], {
      color: { field: site, scheme: '', bias: 0, reversed: false, manual: '' },
    });
    const { plot } = drawnDots(cell, 'x');
    // eslint-disable-next-line testing-library/no-node-access
    const fills = new Set(Array.from(plot.querySelectorAll('circle') as any[]).map((c: any) => c.getAttribute('fill')));

    expect(fills.size).toBe(2);
  });

  it('uses the size as the largest radius', () => {
    const radiusOf = (manualSize: number) =>
      drawnDots(cellsOf([value], [cat], { manualSize })[0], 'x').dots[0].radius;

    expect(radiusOf(2)).toBe(2);
    expect(radiusOf(3)).toBe(3);
    // 20 equal values per category do not fit side by side with larger dots.
    expect(radiusOf(40)).toBeLessThan(5);
  });

  it('leaves out rows without a value', () => {
    const [cell] = cellsOf([value], [cat], {
      queryResult: { columns: [], rows: [...rows, { site: 's1', cat: 'a', value: null }], row_count: 45 },
    });

    expect(drawnDots(cell, 'x').dots).toHaveLength(44);
  });

  it('draws two continuous fields as swarms of their own', () => {
    const cells = cellsOf([value, other], [cat]);

    expect(cells).toHaveLength(2);
    // eslint-disable-next-line testing-library/no-node-access
    const circles = cells.map((cell) => Plot.plot({ ...cell, document }).querySelectorAll('circle').length);
    expect(circles).toEqual([44, 44]);
  });
});
