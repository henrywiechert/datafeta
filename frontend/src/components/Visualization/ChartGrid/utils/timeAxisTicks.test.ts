// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { formatDateAxisTick } from '../../../../observable-plot-generator/utils/dateFormatUtils';
import { fittingTimeTickInterval, fittingTimeTicks } from './timeAxisTicks';

// The real library for its time intervals. Its UMD build, which Jest can load, asks for d3 under this name.
jest.mock('d3@7.9.2/dist/d3.min.js', () => jest.requireActual('../../../../../node_modules/d3/dist/d3.js'), { virtual: true });
jest.mock('@observablehq/plot', () => jest.requireActual('../../../../../node_modules/@observablehq/plot/dist/plot.umd.js'));

// Plot's own ticks come from d3, which the app does not import itself.
const { utcTicks } = jest.requireActual('../../../../../node_modules/d3/dist/d3.js') as {
  utcTicks: (start: Date, stop: Date, count: number) => Date[];
};

// Without a canvas, text is measured by its number of characters. This keeps jsdom from logging that it has none.
beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null, configurable: true });
});

const DAY = 86_400_000;
const utc = (text: string) => new Date(`${text}Z`);
const axis = (start: Date, stop: Date, extra: object = {}): any =>
  ({ type: 'utc', domain: [start, stop], tickFormat: formatDateAxisTick, ...extra });
const days = (ticks: Date[] | undefined) => ticks?.map((tick) => tick.toISOString().slice(0, 10));
const stepsInDays = (ticks: Date[]) => ticks.slice(1).map((tick, index) => (+tick - +ticks[index]) / DAY);

describe('fittingTimeTicks', () => {
  it('leaves other axes alone', () => {
    const [start, stop] = [utc('2025-03-01T00:00:00'), utc('2025-06-01T00:00:00')];
    expect(fittingTimeTicks(undefined, 800)).toBeUndefined();
    expect(fittingTimeTicks({ domain: [0, 100], tickFormat: String }, 800)).toBeUndefined();
    expect(fittingTimeTicks(axis(start, stop, { type: 'band' }), 800)).toBeUndefined();
    expect(fittingTimeTicks(axis(start, stop, { ticks: 5 }), 800)).toBeUndefined();
    expect(fittingTimeTicks(axis(start, stop, { tickFormat: undefined }), 800)).toBeUndefined();
    expect(fittingTimeTicks(axis(start, start), 800)).toBeUndefined();
    expect(fittingTimeTicks(axis(start, stop), 0)).toBeUndefined();
  });

  it('gives the ticks of d3 where the labels have room', () => {
    const start = utc('2025-03-14T09:26:53.589');
    const empty = () => '';
    const differing: string[] = [];
    // From 3 ms to about 600 years, in steps of 15 %.
    for (let span = 3; span < 2e13; span *= 1.15) {
      const stop = new Date(+start + Math.round(span));
      for (const width of [150, 400, 868, 1900]) {
        const own = fittingTimeTicks(axis(start, stop, { tickFormat: empty }), width)!;
        const d3 = utcTicks(start, stop, width / 80);
        if (own.map(Number).join() !== d3.map(Number).join()) differing.push(`${Math.round(span)} ms at ${width} px`);
      }
    }
    expect(differing).toEqual([]);
  });

  it('takes weeks where a date every second day would overlap', () => {
    // Seen in the app: 18 labels of 64 px, 48 px apart.
    const ticks = fittingTimeTicks(axis(utc('2025-03-16T14:42:00'), utc('2025-04-21T15:18:00')), 868);
    expect(days(ticks)).toEqual(['2025-03-23', '2025-03-30', '2025-04-06', '2025-04-13', '2025-04-20']);
  });

  it('takes every second week before it takes months', () => {
    const [start, stop] = [utc('2025-01-01T00:00:00'), utc('2025-05-31T00:00:00')];
    expect(new Set(stepsInDays(utcTicks(start, stop, 868 / 80)))).toEqual(new Set([7]));
    const ticks = fittingTimeTicks(axis(start, stop), 868)!;
    expect(new Set(stepsInDays(ticks))).toEqual(new Set([14]));
    expect(ticks[0].getUTCDay()).toBe(0);
  });

  it('takes half years before it takes years', () => {
    const [start, stop] = [utc('2021-01-01T00:00:00'), utc('2025-02-09T00:00:00')];
    expect(utcTicks(start, stop, 10).slice(0, 3).map((tick) => tick.getUTCMonth())).toEqual([0, 3, 6]);
    const ticks = fittingTimeTicks(axis(start, stop), 800)!;
    expect(ticks.map((tick, index) => formatDateAxisTick(tick, index, ticks))).toEqual([
      '2021-01', '2021-07', '2022-01', '2022-07', '2023-01', '2023-07', '2024-01', '2024-07', '2025-01',
    ]);
  });

  it('counts the date under a time only against the next date', () => {
    // Every 12 hours: "00:00" with its date below, then "12:00" alone.
    const ticks = fittingTimeTicks(axis(utc('2025-03-03T00:00:00'), utc('2025-03-09T06:00:00')), 868)!;
    expect(ticks.map((tick, index) => formatDateAxisTick(tick, index, ticks)).slice(0, 3)).toEqual(['00:00\n2025-03-03', '12:00', '00:00\n2025-03-04']);
    expect(ticks).toHaveLength(13);
  });

  it('thins out times with seconds and milliseconds too', () => {
    const start = utc('2025-03-03T10:00:00');
    const seconds = fittingTimeTicks(axis(start, new Date(+start + 22_000)), 800)!;
    expect(seconds.map((tick) => tick.getUTCSeconds())).toEqual([0, 5, 10, 15, 20]);
    const milliseconds = fittingTimeTicks(axis(start, new Date(+start + 31)), 800)!;
    expect(milliseconds.map((tick) => tick.getUTCMilliseconds())).toEqual([0, 5, 10, 15, 20, 25, 30]);
  });

  it('is the same for a reversed axis', () => {
    const [start, stop] = [utc('2025-03-16T14:42:00'), utc('2025-04-21T15:18:00')];
    expect(fittingTimeTicks(axis(stop, start), 868)).toEqual(fittingTimeTicks(axis(start, stop), 868));
  });

  it('keeps one label where two have no room', () => {
    const ticks = fittingTimeTicks(axis(utc('2025-03-03T00:00:00'), utc('2025-03-12T00:00:00')), 60);
    expect(days(ticks)).toEqual(['2025-03-09']);
  });
});

describe('fittingTimeTickInterval', () => {
  const scale = { type: 'utc', tickFormat: formatDateAxisTick };

  it('leaves other axes alone', () => {
    expect(fittingTimeTickInterval(undefined, 14)).toBeUndefined();
    expect(fittingTimeTickInterval({ tickFormat: formatDateAxisTick }, 14)).toBeUndefined();
    expect(fittingTimeTickInterval({ ...scale, type: 'band' }, 14)).toBeUndefined();
    expect(fittingTimeTickInterval({ ...scale, ticks: 5 }, 14)).toBeUndefined();
    expect(fittingTimeTickInterval({ type: 'utc' }, 14)).toBeUndefined();
  });

  it('gives the ticks for the range Plot asks for, with room for labels of the font size', () => {
    // Seen in the Zoom facet dialog: a date every second day, 89 px wide in 14 px, 77 px apart.
    const [start, stop] = [utc('2025-03-24T06:00:00'), utc('2025-04-27T18:00:00')];
    const stepsAt = (fontSizePx: number) => new Set(stepsInDays(fittingTimeTickInterval(scale, fontSizePx)!(1400).range(start, stop)));
    expect(stepsAt(10)).toEqual(new Set([2]));
    expect(stepsAt(14)).toEqual(new Set([7]));
  });

  it('takes the whole range of the axis as Plot gives it', () => {
    const interval = fittingTimeTickInterval(scale, 14)!(1400);
    const date = utc('2025-03-24T06:00:00');
    expect(interval.floor(date)).toBe(date);
    expect(interval.offset(date)).toBe(date);
    expect(interval.range(date, date)).toEqual([date]);
  });
});
