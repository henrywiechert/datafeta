// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only

import * as Plot from '@observablehq/plot';
import { GridLayoutModel, GridResultModel } from '../../../../observable-plot-generator/gridModel';
import { RANK_TICKS } from '../../../../observable-plot-generator/utils/calcAxes';
import { formatDateAxisTick } from '../../../../observable-plot-generator/utils/dateFormatUtils';
import { numericTickFormatFor } from '../../../../observable-plot-generator/utils/numericTickFormat';
import {
  buildPlotGridSizingStyle,
  computeAutoFacetLeftHeaderWidth,
  computeAutoFacetLeftValueWidths,
  computeAutoFacetTopHeaderHeight,
  computeAutoFacetTopValueHeights,
  computeDynamicXAxisGutterPx,
  xCategoryLabelRoomPx,
  computeDynamicXLabelRowPx,
  computeDynamicYAxisGutterPx,
  computeZoomBandXAxis,
  computeZoomRotatedLabels,
  computeZoomBandYAxis,
  computeTotalContentWidth,
  generateColumnTemplate,
  generateRowTemplate,
  getActualRowHeights,
  getEffectiveFacetLabelStyles,
  getFillTrackFloors,
  inferRowSizes,
  resolveFacetLeftValueWidths,
  resolveFacetTopValueHeights,
  sumTrackSizes,
} from './layoutUtils';

// The real library, as the gutter has to fit the ticks it draws. Its UMD build, which
// Jest can load, asks for d3 under this name.
jest.mock('d3@7.9.2/dist/d3.min.js', () => jest.requireActual('../../../../../node_modules/d3/dist/d3.js'), { virtual: true });
jest.mock('@observablehq/plot', () => jest.requireActual('../../../../../node_modules/@observablehq/plot/dist/plot.umd.js'));

// Prevent jsdom from logging "Not implemented: HTMLCanvasElement.prototype.getContext".
// The layout utilities already fall back to a character-count estimate when canvas
// is unavailable, so returning null here is the correct no-canvas behaviour.
beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    value: () => null,
    configurable: true,
  });
});

function buildGrid(overrides: Partial<GridResultModel> = {}): GridResultModel {
  return {
    cells: [
      {
        id: 'r0',
        position: { row: 0, col: 0 },
        content: { kind: 'plot', options: {} },
        metadata: { title: 'Row 0' },
      },
      {
        id: 'r1',
        position: { row: 1, col: 0 },
        content: { kind: 'plot', options: { height: 160 } as any },
        metadata: { title: 'Row 1' },
      },
      {
        id: 'r2',
        position: { row: 2, col: 0 },
        content: { kind: 'plot', options: {} },
        metadata: { title: 'Row 2' },
      },
    ],
    layout: {
      type: 'grid',
      columns: 1,
      rows: 3,
      columnSizes: ['fr'],
      rowSizes: ['fr', 'fr', 'fr'],
    },
    ...overrides,
  };
}

describe('layoutUtils', () => {
  it('uses one uniform column width when a user override is present', () => {
    expect(generateColumnTemplate('grid', 3, [120, 'fr', 140], 220, 80)).toBe('repeat(3, 220px)');
    expect(computeTotalContentWidth(3, [120, 'fr', 140], 220, 80)).toBe(660);
  });

  it('renders generated column sizes without a user override', () => {
    expect(generateColumnTemplate('grid', 3, [120, 'fr', 140], null, 80)).toBe(
      '120px minmax(80px, 1fr) 140px'
    );
    expect(computeTotalContentWidth(3, [120, 'fr', 140], null, 80)).toBe(340);
  });

  it('uses one flexible column for vertical layouts', () => {
    expect(generateColumnTemplate('vertical', 3, [120, 140, 160], null, 90)).toBe('minmax(90px, 1fr)');
  });

  it('infers row sizes from user overrides, plot heights, layout rows, then fallback height', () => {
    const grid = buildGrid();

    expect(inferRowSizes(grid, 3, [90, 100, 'fr'], 240, 120)).toEqual([240, 240, 240]);
    expect(inferRowSizes(grid, 3, [90, 100, 'fr'], null, 120)).toEqual([90, 160, 120]);
  });

  it('converts row sizes to CSS rows and actual heights', () => {
    const rowSizes: Array<number | 'fr'> = [90, 'fr', 130];

    expect(generateRowTemplate(rowSizes, 120)).toBe('90px 120px 130px');
    expect(getActualRowHeights(rowSizes, 120)).toEqual([90, 120, 130]);
  });

  it('resolves top facet heights per depth before falling back to the shared value', () => {
    expect(resolveFacetTopValueHeights(3, {
      fontSize: 10,
      orientation: 'horizontal',
      heightPx: 26,
      heightPxByDepth: [30, null, 42],
    }, 20)).toEqual([30, 26, 42]);
  });

  it('resolves left facet widths per depth before falling back to the shared value', () => {
    expect(resolveFacetLeftValueWidths(4, {
      fontSize: 10,
      orientation: 'vertical',
      widthPx: 36,
      widthPxByDepth: [null, 50],
    }, 20)).toEqual([36, 50, 36, 36]);
  });

  it('applies horizontal left-value defaults in table mode without changing non-table styles', () => {
    const styles = {
      topHeader: { fontSize: 12, orientation: 'horizontal' as const },
      topValues: { fontSize: 10, orientation: 'horizontal' as const, heightPx: null },
      leftHeader: { fontSize: 12, orientation: 'vertical' as const, widthPx: null },
      leftValues: { fontSize: 10, orientation: 'vertical' as const, widthPx: null, orientationByDepth: [] },
    } as any;

    expect(getEffectiveFacetLabelStyles(styles, 'table-refactor')?.leftValues.orientation).toBe('horizontal');
    expect(getEffectiveFacetLabelStyles(styles, 'bar')?.leftValues.orientation).toBe('vertical');
  });

  it('auto-sizes table facet tracks from content', () => {
    expect(computeAutoFacetLeftHeaderWidth(['Very Long Dimension Name'], {
      fontSize: 12,
      orientation: 'horizontal',
    } as any, 20)).toBeGreaterThan(20);

    expect(computeAutoFacetTopHeaderHeight(['Category'], {
      fontSize: 12,
      orientation: 'horizontal',
    } as any, 18)).toBeGreaterThanOrEqual(18);

    expect(computeAutoFacetLeftValueWidths([
      { values: ['Short', 'A much longer value'] },
    ], {
      fontSize: 10,
      orientation: 'horizontal',
      widthPx: null,
    } as any, 24)[0]).toBeGreaterThan(24);

    expect(computeAutoFacetTopValueHeights([
      { values: ['Alpha', 'Beta'] },
      { values: ['2026-05-07'] },
    ], {
      fontSize: 10,
      orientation: 'horizontal',
      heightPx: null,
    } as any, 18)).toEqual([26, 26]);
  });

  it('grows header bands with the font size and holds the 20px band at the 12px default', () => {
    const topAt = (fontSize: number) =>
      computeAutoFacetTopHeaderHeight(['Region | Year'], { fontSize, orientation: 'horizontal' } as any, 20);
    const leftAt = (fontSize: number) =>
      computeAutoFacetLeftHeaderWidth(['Region | Year'], { fontSize, orientation: 'vertical' } as any, 20);

    // The default font must reproduce the fixed 20px bands the grid used before
    // header sizing became font-aware, so existing charts do not shift.
    expect(topAt(12)).toBe(20);
    expect(leftAt(12)).toBe(20);

    expect(topAt(20)).toBeGreaterThan(topAt(12));
    expect(topAt(26)).toBeGreaterThan(topAt(20));
    expect(leftAt(20)).toBeGreaterThan(leftAt(12));
    expect(leftAt(26)).toBeGreaterThan(leftAt(20));
  });

  it('caps auto-sized header bands so a long joined title cannot eat the chart area', () => {
    const longTitle = Array.from({ length: 30 }, (_, i) => `Dimension ${i}`).join(' | ');

    expect(computeAutoFacetLeftHeaderWidth([longTitle], {
      fontSize: 26,
      orientation: 'horizontal',
    } as any, 20)).toBeLessThanOrEqual(200);

    expect(computeAutoFacetTopHeaderHeight([longTitle], {
      fontSize: 26,
      orientation: 'vertical',
    } as any, 20)).toBeLessThanOrEqual(200);
  });

  it('sums resolved facet track sizes for reserved-space calculations', () => {
    expect(sumTrackSizes([24, 36, 40])).toBe(100);
  });

  it('builds one shared sizing style for visible and hidden plot grids', () => {
    expect(buildPlotGridSizingStyle({
      plotTemplateColumns: '100px 120px',
      plotRowsSpec: '80px 90px',
      totalContentWidthPx: 220,
      columnSizes: [100, 120],
    })).toEqual({
      display: 'grid',
      gridTemplateColumns: '100px 120px',
      gridTemplateRows: '80px 90px',
      minWidth: '220px',
      width: '220px',
    });

    expect(buildPlotGridSizingStyle({
      plotTemplateColumns: 'minmax(120px, 1fr)',
      plotRowsSpec: '80px',
      totalContentWidthPx: 120,
      columnSizes: ['fr'],
    }).width).toBe('100%');
  });

  it('ignores tickFormat when sizing the X-axis gutter to avoid layout feedback loops', () => {
    const grid = buildGrid({
      cells: [
        {
          id: 'c0',
          position: { row: 0, col: 0 },
          content: {
            kind: 'plot',
            options: {
              x: {
                type: 'band',
                domain: ['Extremely verbose category label that should not drive layout'],
                tickFormat: () => 'Short label',
              },
            },
          },
        } as any,
      ],
      layout: {
        type: 'grid',
        columns: 1,
        rows: 1,
        columnSizes: ['fr'],
        rowSizes: ['fr'],
      },
    });

    expect(computeDynamicXAxisGutterPx(grid, 1, null)).toBe(79);
  });

  it('caps the X-axis gutter for long categorical ticks to the rendered band height', () => {
    const grid = buildGrid({
      cells: [
        {
          id: 'c0',
          position: { row: 0, col: 0 },
          content: {
            kind: 'plot',
            options: {
              x: {
                type: 'band',
                domain: ['Extremely verbose category label that should not reserve its full raw height'],
              },
            },
          },
        } as any,
      ],
      layout: {
        type: 'grid',
        columns: 1,
        rows: 1,
        columnSizes: ['fr'],
        rowSizes: ['fr'],
      },
    });

    expect(computeDynamicXAxisGutterPx(grid, 1, null)).toBe(79);
  });

  it('ignores tickFormat when sizing the Y-axis gutter to avoid layout feedback loops', () => {
    const grid = buildGrid({
      cells: [
        {
          id: 'r0',
          position: { row: 0, col: 0 },
          content: {
            kind: 'plot',
            options: {
              y: {
                type: 'band',
                domain: ['Extremely verbose category label that should not drive layout'],
                tickFormat: () => 'Short label',
              },
            },
          },
        } as any,
      ],
      layout: {
        type: 'grid',
        columns: 1,
        rows: 1,
        columnSizes: ['fr'],
        rowSizes: ['fr'],
      },
    });

    expect(computeDynamicYAxisGutterPx(grid, 1, null)).toBe(130);
  });

  it('sizes a numeric Y-axis with its own number format', () => {
    const widthOf = (y: any) => computeDynamicYAxisGutterPx(buildGrid({
      cells: [{ id: 'r0', position: { row: 0, col: 0 }, content: { kind: 'plot', options: { y } } } as any],
      layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
    }), 1, null);
    expect(widthOf({ domain: [0, 1], tickFormat: (v: number) => `${v * 100}%` })).toBeGreaterThan(widthOf({ domain: [0, 1] }));
  });

  it('counts all digits of a numeric Y-axis as equally wide', () => {
    const widthOf = (max: number) => computeDynamicYAxisGutterPx(buildGrid({
      cells: [{ id: 'r0', position: { row: 0, col: 0 }, content: { kind: 'plot', options: { y: { domain: [0, max] } } } } as any],
      layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
    }), 1, null);
    expect(widthOf(111)).toBe(32); // 3 digits of 7 px, 11 px for the tick
    expect(widthOf(888)).toBe(32);
  });

  describe('leaves room for the ticks between the ends of a numeric Y-axis', () => {
    const widthOf = (y: any, rowHeight: number, override: number | null = null) => computeDynamicYAxisGutterPx(buildGrid({
      cells: [{ id: 'r0', position: { row: 0, col: 0 }, content: { kind: 'plot', options: { y } } } as any],
      layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
    }), 1, override, undefined, [rowHeight]);

    it('when their labels are longer than those of the ends', () => {
      // "0" and "6K", but "5.5K" between: 2 digits of 7 px, 2 other characters of 6 px, 11 px for the tick.
      expect(widthOf({ domain: [0, 5994] }, 400)).toBe(37);
      expect(widthOf({ domain: [-1, 1] }, 400)).toBe(37); // "-0.8"
      expect(widthOf({ domain: [2000, 2600] }, 400)).toBe(44); // "2.55K"
      expect(widthOf({ domain: [5, 5] }, 400)).toBe(28);
    });

    it('only as far as the row is tall enough to show them', () => {
      expect(widthOf({ domain: [0, 5994] }, 120)).toBe(28); // "2K", "4K"
      expect(widthOf({ domain: [0, 10] }, 400)).toBe(28); // "1", "2", ...
      expect(widthOf({ domain: [0, 10] }, 800)).toBe(31); // "9.5"
    });

    it.each([120, 200, 400, 800, 1200])('for every label Plot draws in a row of %i px', (height) => {
      const domains = [[0, 0.1], [0, 1], [-1, 1], [0, 11], [0, 5994], [2000, 2600], [0, 999_999], [0, 2_000_000], [-7300, 12_400]];
      for (const domain of domains) {
        // Drawn as in YAxes.
        const svg = Plot.plot({
          height, marginTop: 0, marginBottom: 0,
          y: { domain },
          marks: [Plot.axisY({ tickFormat: numericTickFormatFor(domain) as any })],
        });
        const labels = Array.from(svg.querySelectorAll('text'), (text) => text.textContent ?? '');
        expect(labels.length).toBeGreaterThan(1);
        const longest = Math.max(...labels.map((label) => {
          const digits = label.replace(/\D/g, '').length;
          return digits * 7 + (label.length - digits) * 6;
        }));
        expect(widthOf({ domain }, height)).toBeGreaterThanOrEqual(longest + 11);
      }
    });

    it('with the ticks an axis brings along', () => {
      // Ranks are whole numbers: no room for "1.2".
      expect(widthOf({ domain: [1, 3], ticks: RANK_TICKS }, 400)).toBe(28);
      expect(widthOf({ domain: [1, 2000], ticks: RANK_TICKS }, 400)).toBe(37); // "1.2K"
    });

    it('unless the user set the width', () => {
      expect(widthOf({ domain: [0, 5994] }, 400, 30)).toBe(30);
    });
  });

  describe('sizes a date Y-axis', () => {
    const START = Date.UTC(2026, 0, 16, 12, 27, 30, 250);
    const SECOND = 1000;
    const DAY = 86_400 * SECOND;
    const domainOf = (span: number, start = START) => [new Date(start), new Date(start + span)];
    const widthOf = (y: any, rowHeight: number) => computeDynamicYAxisGutterPx(buildGrid({
      cells: [{ id: 'r0', position: { row: 0, col: 0 }, content: { kind: 'plot', options: { y } } } as any],
      layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
    }), 1, null, undefined, [rowHeight]);

    it('by its longest line, not by the full text of the date', () => {
      // "2026-01-16": 8 digits of 7 px, 2 other characters of 6 px, 11 px for the tick.
      expect(widthOf({ type: 'utc', domain: domainOf(30 * DAY), tickFormat: formatDateAxisTick }, 400)).toBe(79);
      expect(widthOf({ domain: domainOf(30 * DAY) }, 400)).toBe(79);
      // "12:27:30.500"
      expect(widthOf({ type: 'utc', domain: domainOf(2 * SECOND), tickFormat: formatDateAxisTick }, 400)).toBe(92);
    });

    // Without a format of its own (box plots), the axis has Plot's labels.
    it.each([
      ['the date format', formatDateAxisTick],
      ["Plot's own format", undefined],
    ])('wide enough for every label Plot draws with %s', (_name, tickFormat) => {
      const spans = [0.01, 1, 5, 12, 60, 3600, 5 * 3600].map((s) => s * SECOND)
        .concat([1, 2.5, 7, 20, 75, 200, 400, 630, 1500, 20_000].map((d) => d * DAY));
      for (const height of [120, 200, 400, 800, 1200]) {
        for (const span of spans) {
          for (const start of [START, Date.UTC(2026, 0, 1), Date.UTC(2025, 5, 30, 23, 59, 58)]) {
            const domain = domainOf(span, start);
            // Drawn as in YAxes.
            const svg = Plot.plot({
              height, marginTop: 0, marginBottom: 0,
              y: { type: 'utc', domain },
              marks: [Plot.axisY(tickFormat ? { tickFormat: tickFormat as any } : {})],
            });
            const lines = Array.from(svg.querySelectorAll('text'))
              .flatMap((text): Element[] => (text.children.length > 0 ? Array.from(text.children) : [text]))
              .map((line) => line.textContent ?? '');
            expect(lines.length).toBeGreaterThan(0);
            const longest = Math.max(...lines.map((line) => {
              const digits = line.replace(/\D/g, '').length;
              return digits * 7 + (line.length - digits) * 6;
            }));
            const needed = { height, span, start, lines, px: longest + 11 };
            expect({ ...needed, fits: widthOf({ type: 'utc', domain, tickFormat }, height) >= needed.px }).toEqual({ ...needed, fits: true });
          }
        }
      }
    });
  });

  it('caps the Y-axis gutter for long categorical ticks to the rendered band width', () => {
    const grid = buildGrid({
      cells: [
        {
          id: 'r0',
          position: { row: 0, col: 0 },
          content: {
            kind: 'plot',
            options: {
              y: {
                type: 'band',
                domain: ['Extremely verbose category label that should not reserve its full raw width'],
              },
            },
          },
        } as any,
      ],
      layout: {
        type: 'grid',
        columns: 1,
        rows: 1,
        columnSizes: ['fr'],
        rowSizes: ['fr'],
      },
    });

    expect(computeDynamicYAxisGutterPx(grid, 1, null)).toBe(130);
  });

  it('sizes a numeric Y-axis gutter from compact SI labels', () => {
    const grid = buildGrid({
      cells: [
        {
          id: 'r0',
          position: { row: 0, col: 0 },
          content: {
            kind: 'plot',
            options: {
              y: {
                domain: [0, 2_000_000],
              },
            },
          },
        } as any,
      ],
      layout: {
        type: 'grid',
        columns: 1,
        rows: 1,
        columnSizes: ['fr'],
        rowSizes: ['fr'],
      },
    });

    // "500K" (compact) is the longest label, rather than the raw "2000000".
    expect(computeDynamicYAxisGutterPx(grid, 1, null)).toBe(38);
  });
});

describe('gutters of category axes with another font size', () => {
  const gridOf = (options: any) => buildGrid({
    cells: [{ id: 'c0', position: { row: 0, col: 0 }, content: { kind: 'plot', options } } as any],
    layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
  });
  const long = 'Extremely verbose category label that should not reserve its full raw size';
  const axis = (...domain: any[]) => ({ type: 'band', domain });

  it('grow and shrink with the labels, up to the same number of characters', () => {
    const widths = (domain: any[]) => [8, undefined, 20].map((size) => computeDynamicYAxisGutterPx(gridOf({ y: axis(...domain) }), 1, null, size));
    expect(widths(['Germany'])).toEqual([44, 52, 94]);
    expect(widths([long])).toEqual([106, 130, 250]);
    const heights = [8, undefined, 20].map((size) => computeDynamicXAxisGutterPx(gridOf({ x: axis(long) }), 1, null, size));
    expect(heights).toEqual([66, 79, 144]);
  });

  it('leave room for one line of short labels', () => {
    expect(computeDynamicXAxisGutterPx(gridOf({ x: axis('A') }), 1, null, 26)).toBe(46);
    expect(computeDynamicXAxisGutterPx(gridOf({ x: axis('A') }), 1, null)).toBe(30);
  });

  it('reserve one line for horizontal labels, however long they are', () => {
    const heightOf = (size?: number) => computeDynamicXAxisGutterPx(gridOf({ x: axis(long) }), 1, null, size, 'horizontal');
    expect([heightOf(), heightOf(20)]).toEqual([30, 38]);
    // They are cut to the same length as rotated ones, unless the gutter has room for more.
    expect(xCategoryLabelRoomPx(30, undefined, 'horizontal')).toBe(79);
    expect(xCategoryLabelRoomPx(120, undefined, 'horizontal')).toBe(120);
    expect(xCategoryLabelRoomPx(30, undefined, 'angled')).toBe(30);
  });

  it('keep a size set by the user', () => {
    expect(computeDynamicYAxisGutterPx(gridOf({ y: axis(long) }), 1, 60, 20)).toBe(60);
    expect(computeDynamicXAxisGutterPx(gridOf({ x: axis(long) }), 1, 60, 20)).toBe(60);
  });

  it('do not change for value axes', () => {
    const grid = gridOf({ y: { domain: [0, 123] }, x: { domain: [0, 123] } });
    expect(computeDynamicYAxisGutterPx(grid, 1, null, 26)).toBe(computeDynamicYAxisGutterPx(grid, 1, null));
    expect(computeDynamicXAxisGutterPx(grid, 1, null, 26)).toBe(computeDynamicXAxisGutterPx(grid, 1, null));
  });

  it('fit the category names of sized heatmap cells instead of their positions', () => {
    const scale = { type: 'linear', domain: [-0.5, 0.5] };
    const country = { id: 'c', columnName: 'country', type: 'dimension', flavour: 'discrete' };
    const grid = gridOf({
      x: scale, y: scale, __discreteAxes: { x: true, y: true },
      __categoryAxes: { x: { field: country, values: ['Germany'] }, y: { field: country, values: ['Germany'] } },
    });
    expect(computeDynamicYAxisGutterPx(grid, 1, null)).toBe(52);
    expect(computeDynamicXAxisGutterPx(grid, 1, null)).toBe(56);
  });
});

describe('computeZoomBandYAxis', () => {
  // With canvas measurement unavailable (mocked to null above), the helper falls
  // back to `text.length * fontSize * 0.6`, i.e. 8.4px per char at 14px.

  it('reserves the minimum margin for short labels', () => {
    const { marginPx, lineWidthEm } = computeZoomBandYAxis(['A', 'B']);
    expect(marginPx).toBe(48);
    expect(lineWidthEm).toBe(3);
  });

  it('sizes the margin from the longest label for medium labels', () => {
    // 20 chars -> ceil(20 * 8.4) = 168px; + 12px padding = 180px (within bounds).
    const { marginPx, lineWidthEm } = computeZoomBandYAxis(['x'.repeat(20)]);
    expect(marginPx).toBe(180);
    // lineWidth in ems ≈ reserved text px / font size.
    expect(lineWidthEm).toBeCloseTo((180 - 12) / 14, 5);
  });

  it('caps the margin for very long labels and keeps lineWidth aligned', () => {
    // 40 chars -> ceil(40 * 8.4) = 336px; + 12px padding = 348px, capped to 220px.
    const { marginPx, lineWidthEm } = computeZoomBandYAxis(['y'.repeat(40)]);
    expect(marginPx).toBe(220);
    expect(lineWidthEm).toBeCloseTo((220 - 12) / 14, 5);
  });

  it('falls back to the minimum margin for an empty or missing domain', () => {
    expect(computeZoomBandYAxis([]).marginPx).toBe(48);
    expect(computeZoomBandYAxis(undefined).marginPx).toBe(48);
  });
});

test('computeZoomRotatedLabels turns labels only if they do not fit next to each other', () => {
  expect(computeZoomRotatedLabels(['0–10', '10–20'])).toBeUndefined();
  const many = Array.from({ length: 60 }, (_, i) => `${i * 10}–${i * 10 + 10}`);
  expect(computeZoomRotatedLabels(many)).toMatchObject({ tickRotate: -90, fontSize: 10 });
});

describe('computeZoomBandXAxis', () => {
  it('sizes horizontal ellipsis lineWidth from category count', () => {
    const few = computeZoomBandXAxis(2, 14, 900);
    const many = computeZoomBandXAxis(20, 14, 900);
    expect(few.marginBottomPx).toBe(50);
    expect(many.lineWidthEm).toBeLessThan(few.lineWidthEm);
    expect(many.lineWidthEm).toBeGreaterThanOrEqual(3);
  });
});

describe('computeDynamicXLabelRowPx', () => {
  const horizontalStyle = {
    fontSize: 10,
    orientation: 'horizontal' as const,
    categoryOrientation: 'vertical' as const,
    heightPx: null,
  };

  it('uses a single-line height for horizontal field names', () => {
    const grid = buildGrid({
      cells: [
        {
          id: 'c0',
          position: { row: 0, col: 0 },
          content: { kind: 'plot', options: { x: { label: 'Trip duration' } } },
        } as any,
      ],
      layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
    });
    // fontSize 10 → ceil(10 * 1.8 + 8) = 26, above the 20px floor.
    expect(computeDynamicXLabelRowPx(grid, horizontalStyle)).toBe(26);
  });

  it('honors a manual height override', () => {
    const grid = buildGrid({
      layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
    });
    expect(computeDynamicXLabelRowPx(grid, { ...horizontalStyle, heightPx: 48 })).toBe(48);
  });

  it('floors a too-small override at the historical label-row size', () => {
    const grid = buildGrid({
      layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
    });
    expect(computeDynamicXLabelRowPx(grid, { ...horizontalStyle, heightPx: 8 })).toBe(20);
  });
});

describe('getFillTrackFloors', () => {
  const layout: GridLayoutModel = {
    type: 'grid',
    columns: 1,
    rows: 1,
    columnSizes: ['fr'],
    rowSizes: ['fr'],
    minColumnSizes: [400],
    minRowSizes: [60],
  };

  it('uses the per-category floor a heatmap emits', () => {
    expect(getFillTrackFloors(layout, 'heatmap')).toEqual({ minColumnPx: 400, minRowPx: 60 });
  });

  it('keeps the generic floor for other chart types', () => {
    expect(getFillTrackFloors(layout, 'bar')).toEqual({ minColumnPx: 120, minRowPx: 120 });
    expect(getFillTrackFloors(layout, null)).toEqual({ minColumnPx: 120, minRowPx: 120 });
  });
});
