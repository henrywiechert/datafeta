/**
 * @jest-environment ./src/datetime/berlinTimeZoneEnvironment.js
 */
// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { formatTooltipValue } from '../observable-plot-generator/utils/tooltipUtils';
import type { Field } from '../types';
import { formatDateTimeDisplay } from './datetimeDisplayFormat';

describe('formatDateTimeDisplay in a browser that is not in UTC', () => {
  it('runs in Europe/Berlin', () => {
    expect(new Date(2025, 3, 28).getTimezoneOffset()).toBe(-120);
  });

  it.each([
    ['2025-04-28 23:30:00', '2025-04-28 23:30:00'],
    ['2025-04-28T23:30:00', '2025-04-28 23:30:00'],
    ['2025-04-28 23:30', '2025-04-28 23:30:00'],
    ['2025-01-01 00:30:00', '2025-01-01 00:30:00'],
    // Does not exist as local time: Berlin's clocks skip this hour.
    ['2025-03-30 02:30:00', '2025-03-30 02:30:00'],
  ])('reads %s, which has no time zone, as UTC', (text, expected) => {
    expect(formatDateTimeDisplay(text)).toBe(expected);
  });

  it('keeps the fraction of text without a time zone', () => {
    expect(formatDateTimeDisplay('2025-04-28 23:30:00.123', { precision: 'auto' })).toBe('2025-04-28 23:30:00.123');
  });

  it.each([
    ['2025-04-28T23:30:00Z', '2025-04-28 23:30:00'],
    ['2025-04-28 23:30:00Z', '2025-04-28 23:30:00'],
    ['2025-04-28T23:30:00+02:00', '2025-04-28 21:30:00'],
    ['2025-04-28 23:30:00-05:00', '2025-04-29 04:30:00'],
    ['2025-04-28', '2025-04-28 00:00:00'],
  ])('keeps the meaning of %s', (text, expected) => {
    expect(formatDateTimeDisplay(text)).toBe(expected);
  });

  it('shows the category text of a discrete datetime axis unchanged in the tooltip', () => {
    const field = { columnName: 'ts', type: 'dimension', flavour: 'discrete', dataType: 'datetime' } as Field;
    expect(formatTooltipValue('2025-04-28 23:30:00', field)).toBe('2025-04-28 23:30:00');
  });
});
