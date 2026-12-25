/**
 * @jest-environment ./src/datetime/berlinTimeZoneEnvironment.js
 */
// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/** Every place that reads datetime text treats text without a time zone as UTC. */
import { toDatePartInteger } from '../components/Visualization/ChartArea/utils/dateTimeConversion';
import { parseTimestamp } from '../components/Visualization/FieldChip/quickViewFormat';
import { boxPlot } from '../observable-plot-generator/chartTypes/boxPlot';
import { inferXKind, toXNumber } from '../observable-plot-generator/chartTypes/lineChart/dataPrep';
import { scatterChart } from '../observable-plot-generator/chartTypes/scatterChart';
import { tickStrip } from '../observable-plot-generator/chartTypes/tickStrip';
import { computeSharedNumericDomains } from '../observable-plot-generator/domains/numericDomains';
import { deriveColorScaleInfo } from '../observable-plot-generator/utils/colorSchemeUtils';
import { formatDateAxisTick } from '../observable-plot-generator/utils/dateFormatUtils';
import type { Field } from '../types';
import { normalizeTimelineData } from '../utils/fieldUtils';
import { normalizeDateTimeForBand } from './dateTimeValueModel';

// Plot is ESM and untransformed by CRA's jest config; record mark calls instead.
jest.mock('@observablehq/plot', () => new Proxy({}, {
  get: (_target, name) => (name === '__esModule' ? true : (data: any, options: any) => ({ name, data, options })),
}));

const TEXT = '2025-04-28 23:30:00';
const UTC = new Date('2025-04-28T23:30:00Z');
const field = { id: 'ts', columnName: 'ts', type: 'dimension', flavour: 'continuous', dataType: 'datetime' } as Field;
const context: any = {
  queryResult: { rows: [{ ts: TEXT }], columns: [], row_count: 1 },
  xFields: [],
  yFields: [],
  color: { field: null, scheme: '', bias: 0, reversed: false, manual: '' },
};

describe('datetime text without a time zone, in Europe/Berlin', () => {
  it('runs in Europe/Berlin', () => {
    expect(new Date(2025, 3, 28).getTimezoneOffset()).toBe(-120);
  });

  it('filters on the hour and the day the chart shows', () => {
    expect(toDatePartInteger(TEXT, 'hour')).toBe(23);
    expect(toDatePartInteger('2025-04-28 00:30:00', 'day')).toBe(28);
  });

  it('keeps the category labels of a text column', () => {
    const { domain, rows, tickFormat } = normalizeDateTimeForBand({
      domain: [TEXT, 'unknown'], rows: [{ ts: TEXT }], categoryColumn: 'ts',
    });
    expect(domain).toEqual([TEXT, 'unknown']);
    expect(rows).toEqual([{ ts: TEXT }]);
    expect(tickFormat!(TEXT)).toBe(TEXT);
  });

  it('reads the timestamps of the quick view', () => {
    expect(parseTimestamp(TEXT)).toEqual(UTC);
    expect(parseTimestamp('2025-04-28 23:30:00+02:00')).toEqual(new Date('2025-04-28T21:30:00Z'));
  });

  it('converts timeline rows', () => {
    expect(normalizeTimelineData([{ ts: TEXT }], [field])).toEqual([{ ts: UTC }]);
  });

  it('computes shared domains and axis ticks', () => {
    expect(computeSharedNumericDomains([{ ts: TEXT }], [field], [])).toEqual({ ts: [UTC, UTC] });
    expect(formatDateAxisTick(TEXT)).toBe(TEXT);
  });

  it('places line, scatter, tick and box marks', () => {
    expect(inferXKind([TEXT])).toBe('time');
    expect(toXNumber(TEXT, 'time')).toBe(UTC.getTime());
    expect(toXNumber(TEXT, 'other')).toBe(UTC.getTime());
    expect((tickStrip(context, 'x', 'ts') as any).x.domain).toEqual([UTC, UTC]);
    expect((boxPlot(context, 'x', 'ts') as any).x.domain).toEqual([UTC, UTC]);

    const scatter: any = scatterChart([{ ts: TEXT, sales: 40 }], 'ts', 'sales');
    const dots = scatter.marks.find((mark: any) => mark.name === 'dot');
    expect(dots.data[0].ts).toEqual(UTC);
  });

  it('spreads a color gradient', () => {
    const scale: any = deriveColorScaleInfo([{ ts: TEXT }], { ...context.color, field });
    expect(scale.kind).toBe('continuous');
    expect(JSON.stringify(scale.domain)).toContain(String(UTC.getTime()));
  });
});
