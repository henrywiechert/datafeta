// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Measure Values cells whose members have settings of their own, drawn with the
 * real Plot library: layers that disagree about a scale only fail there.
 */
import * as Plot from '@observablehq/plot';
import { stampColorCategories } from '../components/Visualization/stampColorCategories';
import { getMarkDatum, queryDataMarkElements } from '../components/Visualization/ChartGrid/utils/markElementUtils';
import { DOMAIN_PAD_RATIO } from '../config/chartLayoutConfig';
import { Field, FieldOverrideState } from '../types';
import { generatePlot } from './observablePlotGenerator';
import { ChartGenerationContext } from './types';
import { computeOverrideTargets } from './utils/fieldOverrides';

// The ES module builds need a transform that Jest does not apply to node_modules; the
// UMD build of Plot asks for d3 under this name.
jest.mock('d3@7.9.2/dist/d3.min.js', () => jest.requireActual('../../node_modules/d3/dist/d3.js'), { virtual: true });
jest.mock('d3', () => jest.requireActual('../../node_modules/d3/dist/d3.js'));
jest.mock('@observablehq/plot', () => jest.requireActual('../../node_modules/@observablehq/plot/dist/plot.umd.js'));

const synthetic = (syntheticType: 'MeasureNames' | 'MeasureValues', extra: Partial<Field>): Field =>
  ({ id: syntheticType, columnName: syntheticType, isSynthetic: true, syntheticType, ...extra } as Field);
const names = synthetic('MeasureNames', { type: 'dimension', flavour: 'discrete', dataType: 'string' });
const values = synthetic('MeasureValues', { type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum' });
const VALUE = 'SUM(MeasureValues)';

const member = (name: string): Field =>
  ({ id: name, columnName: name, type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum' });
const members = ['revenue', 'cost', 'target'].map(member);

const day: Field = { id: 'day', columnName: 'day', type: 'dimension', flavour: 'continuous', dataType: 'datetime' };
const month: Field = { id: 'month', columnName: 'month', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const site: Field = { id: 'site', columnName: 'site', type: 'dimension', flavour: 'discrete', dataType: 'string' };

// revenue + cost stack to 30, target reaches 100
const amounts: Record<string, number> = { revenue: 20, cost: 10, target: 100 };
const rowsOver = (column: string, positions: any[], extra: any = {}) => positions.flatMap((position) =>
  members.map(({ columnName }) => ({ [column]: position, MeasureNames: columnName, [VALUE]: amounts[columnName], ...extra })));
const days = [1, 2, 3].map((d) => new Date(Date.UTC(2026, 0, d)));
const overDays = rowsOver('day', days);
const overMonths = rowsOver('month', ['Jan', 'Feb', 'Mar']);

type Extra = Partial<ChartGenerationContext> & { colorBy?: Field | null };

function cells(xFields: Field[], yFields: Field[], rows: any[], fieldOverrides: Record<string, FieldOverrideState>, { colorBy = names, ...extra }: Extra = {}) {
  const model = generatePlot({
    xFields,
    yFields,
    color: { field: colorBy, scheme: 'tableau10', bias: 0, reversed: false, manual: '' },
    sizeRange: [4, 20],
    manualSize: 2,
    globalChartType: null,
    measureValuesSourceFields: members,
    fieldOverrides,
    fieldOverrideTargets: computeOverrideTargets(xFields, yFields, members),
    queryResult: { columns: [], rows, row_count: rows.length },
    ...extra,
  });
  return model.cells.filter((cell) => cell.content.kind === 'plot').map((cell) => {
    const options = (cell.content as any).options;
    const svg = Plot.plot({ ...options, width: 400, height: 300 }) as SVGSVGElement;
    const marks = queryDataMarkElements(svg);
    const rowsOf = (tag: string) => marks
      .filter((el) => el.tagName === tag)
      .map((el) => ({ el, row: getMarkDatum(el, -1, options.__customTooltip?.data) }));
    return { options, svg, marks, rowsOf, bars: svg.querySelectorAll('[aria-label="bar"] rect') };
  });
}

const namesIn = (entries: Array<{ row: any }>) => Array.from(new Set(entries.map(({ row }) => row.MeasureNames))).sort();
const headroom = (max: number) => max * (1 + DOMAIN_PAD_RATIO);

describe.each([
  ['a date axis', [day], overDays],
  ['a discrete axis', [month], overMonths],
] as Array<[string, Field[], any[]]>)('bars and a line over %s', (_name, xFields, rows) => {
  const overrides = { target: { chartType: 'line' } } as Record<string, FieldOverrideState>;
  const build = (extra: Extra = {}) => cells(xFields, [values], rows, overrides, { globalChartType: 'bar', manualSize: 40, ...extra });

  test('are drawn in one pane, each with its own rows', () => {
    const [cell, ...others] = build();
    expect(others).toHaveLength(0);
    expect(namesIn(cell.rowsOf('rect'))).toEqual(['cost', 'revenue']);
    expect(namesIn(cell.rowsOf('circle'))).toEqual(['target']);
    expect(cell.svg.querySelectorAll('[aria-label="line"] path')).toHaveLength(1);
  });

  test('share a value axis that covers the stack and the line, not their sum', () => {
    const [{ options }] = build();
    expect(options.y.domain).toEqual([0, headroom(100)]);
  });

  test('a fixed range of the axis keeps zero for the stack and cuts single bars', () => {
    const ranged = (colorBy: Field | null) => cells(xFields, [values], rows, {
      ...overrides,
      [values.id]: { axisRange: { min: 5, max: 50 } },
    }, { globalChartType: 'bar', manualSize: 40, colorBy })[0];

    const stacked = ranged(names);
    expect(stacked.options.y.domain).toEqual([0, 50]);
    expect(stacked.svg.querySelectorAll('.axis-break')).toHaveLength(0);

    // Without the measures on Color every measure is a layer of its own.
    const single = ranged(null);
    expect(single.options.y.domain).toEqual([5, 50]);
    expect(single.svg.querySelectorAll('.axis-break')).toHaveLength(1);
    const { apply } = (single.svg as any).scale('y');
    expect(single.bars.length).toBeGreaterThan(0);
    single.bars.forEach((bar) => {
      expect(Number(bar.getAttribute('y')) + Number(bar.getAttribute('height'))).toBeCloseTo(apply(0));
    });
  });

  test('the line has a line width, not the size of the bars', () => {
    const [{ svg }] = build();
    const line = svg.querySelector('[aria-label="line"]')!;
    expect(Number(line.getAttribute('stroke-width') ?? line.querySelector('path')!.getAttribute('stroke-width'))).toBe(2);
  });

  test('are drawn with the line in front', () => {
    const labels = Array.from(build()[0].svg.querySelectorAll('g[aria-label]')).map((g) => g.getAttribute('aria-label'));
    expect(labels.indexOf('bar')).toBeLessThan(labels.indexOf('line'));
  });

  test('keep the colors of the shared color scale', () => {
    const [layered] = build();
    const [plain] = cells(xFields, [values], rows, {}, { globalChartType: 'bar', manualSize: 40 });
    const colorOf = (cell: typeof layered, name: string) =>
      cell.rowsOf('rect').find(({ row }) => row.MeasureNames === name)!.el.getAttribute('fill');
    expect(colorOf(layered, 'revenue')).toBe(colorOf(plain, 'revenue'));
    expect(colorOf(layered, 'cost')).toBe(colorOf(plain, 'cost'));
  });

  test('tooltips and series highlighting find the row of every mark', () => {
    const [{ options, svg, rowsOf }] = build();
    for (const { row } of [...rowsOf('rect'), ...rowsOf('circle')]) {
      const shown = options.__customTooltip.getFields(row).map((field: any) => field.rawValue);
      expect(shown).toContain(amounts[row.MeasureNames]);
    }
    stampColorCategories(svg, options);
    expect(svg.querySelector('[aria-label="line"] path')!.getAttribute('data-cat')).toBe('target');
    svg.querySelectorAll('[aria-label="bar"] rect').forEach((rect) => {
      expect(['revenue', 'cost']).toContain(rect.getAttribute('data-cat'));
    });
  });

  test('work with the values on the horizontal axis', () => {
    const [cell] = cells([values], xFields, rows, overrides, { globalChartType: 'bar', manualSize: 40 });
    expect(namesIn(cell.rowsOf('rect'))).toEqual(['cost', 'revenue']);
    expect(cell.options.x.domain).toEqual([0, headroom(100)]);
  });
});

describe('layers over a date axis', () => {
  test('lines and dots keep the time axis and fit the data', () => {
    const [{ options, rowsOf }] = cells([day], [values], overDays, { target: { chartType: 'scatter', manualSize: 7 } });
    expect(options.x.type).toBe('utc');
    expect(options.y.domain[0]).toBeGreaterThan(0);
    const big = rowsOf('circle').filter(({ el }) => (el.getAttribute('r') ?? el.parentElement!.getAttribute('r')) === '7');
    expect(namesIn(big)).toEqual(['target']);
  });

  test('"from zero" and a filled line start at zero', () => {
    const scatter = { target: { chartType: 'scatter' } } as Record<string, FieldOverrideState>;
    expect(cells([day], [values], overDays, scatter, { valueAxisStart: 'zero' })[0].options.y.domain[0]).toBe(0);
    expect(cells([day], [values], overDays, { target: { lineVariant: 'filled' } })[0].options.y.domain[0]).toBe(0);
  });

  test('zooming fits the values that are visible', () => {
    const rising = overDays.map((row) => ({ ...row, [VALUE]: row[VALUE] * row.day.getUTCDate() }));
    const chartViewport = { day: { min: days[0].getTime(), max: days[1].getTime() } };
    const build = (extra: Extra) => cells([day], [values], rising, { target: { manualSize: 5 } }, extra)[0].options;
    expect(build({}).y.domain[1]).toBeGreaterThan(300);
    const zoomed = build({ chartViewport });
    expect(zoomed.y.domain[1]).toBeLessThan(250);
    expect(zoomed.x.domain.map(Number)).toEqual([days[0].getTime(), days[1].getTime()]);
  });

  test('a tick is drawn across its band', () => {
    const [{ svg, options }] = cells([day], [values], overDays, { target: { chartType: 'tick' } }, { globalChartType: 'bar', manualSize: 40 });
    expect(svg.querySelectorAll('[aria-label="tick"] line')).toHaveLength(3);
    expect(options.y.domain).toEqual([0, headroom(100)]);
  });
});

describe('which members share a layer', () => {
  const lines = (cell: ReturnType<typeof cells>[number]) => cell.svg.querySelectorAll('[aria-label="line"]').length;

  test('a color of its own needs no layer when the measures are on Color', () => {
    const [cell] = cells([day], [values], overDays, { target: { manualColor: '#123456' } });
    expect(lines(cell)).toBe(1);
    expect(cell.svg.innerHTML).toContain('#123456');
  });

  test('settings that all members share are not a layer either', () => {
    const all = Object.fromEntries(members.map(({ id }) => [id, { chartType: 'bar' as const }]));
    const [{ rowsOf, options }] = cells([day], [values], overDays, all);
    expect(namesIn(rowsOf('rect'))).toEqual(['cost', 'revenue', 'target']);
    expect(options.y.domain).toEqual([0, headroom(130)]);
  });

  test('without the measures on Color every member gets a color of its own', () => {
    const [cell] = cells([day], [values], overDays, { target: { manualSize: 5 } }, { colorBy: null });
    expect(lines(cell)).toBe(3);
    const fills = new Set(cell.rowsOf('circle').map(({ el }) => el.getAttribute('fill') ?? el.parentElement!.getAttribute('fill')));
    fills.delete('transparent');
    expect(fills.size).toBe(3);
  });

  test('a color field of its own is ignored: the shared query does not have it', () => {
    const [cell] = cells([day], [values], overDays, { target: { colorField: site } });
    expect(lines(cell)).toBe(1);
  });
});

describe('settings of the group', () => {
  const circles = (cell: ReturnType<typeof cells>[number]) => namesIn(cell.rowsOf('circle'));

  test('apply to every member, as one chart', () => {
    const [cell] = cells([day], [values], overDays, { MeasureValues: { chartType: 'scatter', manualSize: 9 } });
    expect(circles(cell)).toEqual(['cost', 'revenue', 'target']);
    expect(cell.svg.querySelector('[aria-label="line"]')).toBeNull();
    expect(cell.svg.innerHTML).toContain('r="9"');
  });

  test('give way to those of a member', () => {
    const [cell] = cells([day], [values], overDays, { MeasureValues: { chartType: 'bar' }, target: { chartType: 'line' } });
    expect(namesIn(cell.rowsOf('rect'))).toEqual(['cost', 'revenue']);
    expect(circles(cell)).toEqual(['target']);
  });

  test('a size stays with its chart type', () => {
    const widthOfBars = (overrides: Record<string, FieldOverrideState>) => {
      const [cell] = cells([month], [values], overMonths, overrides, { globalChartType: 'line' });
      return Number(cell.rowsOf('rect')[0].el.getAttribute('width'));
    };
    expect(widthOfBars({ MeasureValues: { manualSize: 1 }, revenue: { chartType: 'bar' } }))
      .toBe(widthOfBars({ revenue: { chartType: 'bar' } }));
  });

  test('bars of the group are wide on a sheet of lines', () => {
    const widthOfBars = (overrides: Record<string, FieldOverrideState>) =>
      Number(cells([day], [values], overDays, overrides)[0].rowsOf('rect')[0].el.getAttribute('width'));
    expect(widthOfBars({ MeasureValues: { chartType: 'bar' } })).toBeGreaterThan(50);
    expect(widthOfBars({ MeasureValues: { chartType: 'bar' }, target: { chartType: 'line' } })).toBeGreaterThan(50);
  });

  test('a fixed line style reaches the lines of the group and of a member', () => {
    const dashes = (overrides: Record<string, FieldOverrideState>, xField = day, rows = overDays) =>
      Array.from(cells([xField], [values], rows, overrides, { globalChartType: 'line' })[0].svg.querySelectorAll('[aria-label="line"]'))
        .map((line) => line.getAttribute('stroke-dasharray'));
    expect(dashes({ MeasureValues: { manualLineStyle: 'dashed' } })).toEqual(['6,5']);
    expect(dashes({ target: { manualLineStyle: 'dashed' } }).sort()).toEqual(['6,5', null]);
    expect(dashes({ target: { manualLineStyle: 'dashed' } }, month, overMonths).sort()).toEqual(['6,5', null]);
  });

  test('its value axis setting decides for the shared axis', () => {
    const start = (overrides: Record<string, FieldOverrideState>) => cells([day], [values], overDays, overrides)[0].options.y.domain[0];
    expect(start({})).toBeGreaterThan(0);
    expect(start({ MeasureValues: { valueAxisStart: 'zero' } })).toBe(0);
    expect(start({ MeasureValues: { valueAxisStart: 'zero' }, target: { chartType: 'scatter' } })).toBe(0);
  });
});

describe('Measure Values placed twice on an axis', () => {
  const again: Field = { ...values, id: 'MeasureValues2' };
  const points = { MeasureValues2: { chartType: 'scatter', manualSize: 6 } } as Record<string, FieldOverrideState>;

  test.each([
    ['a date axis', day, overDays, {}],
    ['a discrete axis', month, overMonths, { globalChartType: 'line' }],
  ] as Array<[string, Field, any[], Extra]>)('shows lines and circles in one pane over %s', (_name, xField, rows, extra) => {
    const drawn = cells([xField], [values, again], rows, points, extra);
    expect(drawn).toHaveLength(1);
    const [{ svg, rowsOf, options }] = drawn;
    expect(svg.querySelectorAll('[aria-label="line"] path')).toHaveLength(3);
    const big = rowsOf('circle').filter(({ el }) => (el.getAttribute('r') ?? el.parentElement!.getAttribute('r')) === '6'
      && (el.getAttribute('fill') ?? el.parentElement!.getAttribute('fill')) !== 'transparent');
    expect(namesIn(big)).toEqual(['cost', 'revenue', 'target']);
    // The values are repeated, not added up.
    expect(options.y.domain[1]).toBeLessThan(120);
  });

  test('works on the horizontal axis and with bars', () => {
    const [cell, ...others] = cells([values, again], [month], overMonths, points, { globalChartType: 'bar', manualSize: 40 });
    expect(others).toHaveLength(0);
    expect(namesIn(cell.rowsOf('rect'))).toEqual(['cost', 'revenue', 'target']);
    expect(namesIn(cell.rowsOf('circle'))).toEqual(['cost', 'revenue', 'target']);
    expect(cell.options.x.domain).toEqual([0, headroom(130)]);
  });

  test('settings of a member stay with the first field, its color goes to both', () => {
    const [cell] = cells([day], [values, again], overDays, {
      ...points, target: { chartType: 'bar', manualColor: '#123456' },
    });
    expect(namesIn(cell.rowsOf('rect'))).toEqual(['target']);
    const colorOfCircle = cell.rowsOf('circle').find(({ row }) => row.MeasureNames === 'target')!.el.getAttribute('fill');
    expect(colorOfCircle).toBe('#123456');
  });

  test('a measure has the same color in both without the measures on Color', () => {
    const [cell] = cells([day], [values, again], overDays, points, { colorBy: null });
    const colorsOf = (name: string) => new Set(cell.rowsOf('circle')
      .filter(({ row }) => row.MeasureNames === name)
      .map(({ el }) => el.getAttribute('fill') ?? el.parentElement!.getAttribute('fill'))
      .filter((fill) => fill !== 'transparent'));
    expect(colorsOf('revenue').size).toBe(1);
    expect(colorsOf('revenue')).not.toEqual(colorsOf('cost'));
  });

  test('is listed as a second group without members, next to other measures', () => {
    const profit = member('profit');
    expect(computeOverrideTargets([day], [values, again, profit], members).map(({ fieldId, role }) => [fieldId, role])).toEqual([
      ['MeasureValues', 'measureGroup'], ['revenue', 'member'], ['cost', 'member'], ['target', 'member'],
      ['MeasureValues2', 'repeatedGroup'], ['profit', undefined],
    ]);
  });

  test('an overlay summarises every value once', () => {
    const meanOf = (yFields: Field[], overrides: Record<string, FieldOverrideState>) => {
      const overlays = [{ type: 'referenceLines' as const, enabled: true, params: { refStats: ['mean' as const], showLabels: true } }];
      const [{ svg }] = cells([day], yFields, overDays, overrides, { overlays });
      return Array.from(svg.querySelectorAll('text')).map((el) => el.textContent).filter((text) => text?.startsWith('Mean'));
    };
    expect(meanOf([values, again], points)).toEqual(meanOf([values], {}));
    expect(meanOf([values], {})).toHaveLength(1);
  });
});

describe('layers without a field on the other axis', () => {
  test('stand on the single band', () => {
    const rows = members.map(({ columnName }) => ({ MeasureNames: columnName, [VALUE]: amounts[columnName] }));
    const [cell] = cells([], [values], rows, { target: { chartType: 'scatter' } }, { globalChartType: 'bar', manualSize: 40 });
    expect(namesIn(cell.rowsOf('rect'))).toEqual(['cost', 'revenue']);
    expect(namesIn(cell.rowsOf('circle'))).toEqual(['target']);
    expect(cell.options.y.domain).toEqual([0, headroom(100)]);
  });

  test('stand on their own band with the measures on the axis', () => {
    const rows = members.map(({ columnName }) => ({ MeasureNames: columnName, [VALUE]: amounts[columnName] }));
    const [cell] = cells([names], [values], rows, { target: { manualColor: '#123456' } }, { colorBy: null, globalChartType: 'bar', manualSize: 40 });
    const byName = Object.fromEntries(cell.rowsOf('rect').map(({ el, row }) => [row.MeasureNames, el.getAttribute('fill') ?? el.parentElement!.getAttribute('fill')]));
    expect(byName.target).toBe('#123456');
    expect(byName.revenue).not.toBe('#123456');
    expect(cell.options.x.domain).toHaveLength(3);
  });
});

describe('facets', () => {
  const rows = [...rowsOver('day', days, { site: 'north' }), ...rowsOver('day', days, { site: 'south' }).map((row) => ({ ...row, [VALUE]: row[VALUE] * 2 }))];
  const mixed = { target: { chartType: 'scatter' } } as Record<string, FieldOverrideState>;

  test('share the value axis', () => {
    const facets = cells([day], [site, values], rows, mixed);
    expect(facets).toHaveLength(2);
    expect(facets[0].options.y.domain).toEqual(facets[1].options.y.domain);
    expect(facets[0].options.y.domain[1]).toBeGreaterThanOrEqual(200);
  });

  test('have their own with independent axes', () => {
    const facets = cells([day], [site, values], rows, mixed, { independentDomains: { y: true } });
    expect(facets[0].options.y.domain[1]).toBeLessThan(facets[1].options.y.domain[1]);
  });
});

test('data labels reach the layers', () => {
  const [{ svg }] = cells([month], [values], overMonths, { target: { chartType: 'line' } }, { globalChartType: 'bar', manualSize: 40, labelsEnabled: true });
  const texts = Array.from(svg.querySelectorAll('[aria-label="text"] text')).map((el) => el.textContent);
  expect(texts.filter((text) => text?.startsWith('100'))).toHaveLength(3);
  expect(texts.filter((text) => text?.startsWith('20'))).toHaveLength(3);
});

describe('labels in dots', () => {
  const again: Field = { ...values, id: 'MeasureValues2' };
  const dots = (extra: FieldOverrideState) => ({ MeasureValues2: { chartType: 'scatter', dataLabelMode: 'on', ...extra } } as Record<string, FieldOverrideState>);
  const labelsOf = (svg: SVGSVGElement) => Array.from(svg.querySelectorAll('[aria-label="text"] text'));
  const styleOf = (el: Element, name: string) => el.getAttribute(name) ?? el.parentElement!.getAttribute(name);

  describe.each([
    ['a date axis', day, overDays, {}],
    ['a discrete axis', month, overMonths, { globalChartType: 'line' }],
    ['a date axis with bars', day, overDays, { globalChartType: 'bar', manualSize: 40 }],
  ] as Array<[string, Field, any[], Extra]>)('over %s', (_name, xField, rows, extra) => {
    test('show the value of the second field only, with labels off for the sheet', () => {
      const [{ svg }] = cells([xField], [values, again], rows, dots({ manualSize: 20 }), extra);
      expect(labelsOf(svg).map((el) => el.textContent).sort()).toEqual(['10', '10', '10', '100', '100', '100', '20', '20', '20']);
    });

    test('sit in the middle of large dots, in a readable color', () => {
      const [cell] = cells([xField], [values, again], rows, dots({ manualSize: 20 }), extra);
      const centers = new Set(cell.rowsOf('circle').map(({ el }) => `${Number(el.getAttribute('cx')).toFixed(1)},${Number(el.getAttribute('cy')).toFixed(1)}`));
      for (const label of labelsOf(cell.svg)) {
        const [, x, y] = /translate\(([-\d.]+),([-\d.]+)\)/.exec(label.getAttribute('transform')!)!;
        expect(centers).toContain(`${Number(x).toFixed(1)},${Number(y).toFixed(1)}`);
        expect(['black', 'white']).toContain(styleOf(label, 'fill'));
      }
      expect(cell.options.color.type).toBe('ordinal');
    });

    test('stand above dots that are too small for them', () => {
      const [{ svg }] = cells([xField], [values, again], rows, dots({ manualSize: 5 }), extra);
      const text = labelsOf(svg);
      expect(text).toHaveLength(9);
      expect(['black', 'white']).not.toContain(styleOf(text[0], 'fill'));
    });
  });

  test('large values lose their decimals to fit, small ones do not', () => {
    const textAt = (factor: number, manualSize: number) => {
      const rows = overDays.map((row) => ({ ...row, [VALUE]: row[VALUE] * factor }));
      const [{ svg }] = cells([day], [values, again], rows, dots({ manualSize }));
      return Array.from(new Set(labelsOf(svg).map((el) => el.textContent))).sort();
    };
    expect(textAt(10.123, 18)).toEqual(['101', '1012', '202']);
    expect(textAt(10.123, 30)).toEqual(['101.23', '1012.30', '202.46']);
    expect(textAt(0.123, 5)).toEqual(['1.23', '12.30', '2.46']);
  });

  test('"Off" for the group hides the labels of the sheet', () => {
    const [{ svg }] = cells([day], [values], overDays, { MeasureValues: { chartType: 'scatter', dataLabelMode: 'off' } }, { labelsEnabled: true });
    expect(labelsOf(svg)).toHaveLength(0);
  });

  test('no labels without "On"', () => {
    const [{ svg }] = cells([day], [values, again], overDays, dots({ dataLabelMode: undefined, manualSize: 20 }));
    expect(labelsOf(svg)).toHaveLength(0);
  });
});
