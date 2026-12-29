/**
 * @jest-environment ./src/datetime/berlinTimeZoneEnvironment.js
 */
// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render, screen } from '@testing-library/react';
import BackgroundLegendPanel from './BackgroundLegendPanel';
import { formatDateCategoryOf } from '../../../observable-plot-generator/utils/dateFormatUtils';
import type { Field, QueryResult } from '../../../types';

const lateEvening = new Date('2025-04-28T23:30:00Z');
const field = (extra: Partial<Field> = {}) =>
  ({ id: 'f', columnName: 'ts', type: 'dimension', flavour: 'discrete', dataType: 'datetime', ...extra }) as Field;

describe('dates as categories in a browser that is not in UTC', () => {
  it('runs in Europe/Berlin', () => {
    expect(lateEvening.getDate()).toBe(29);
  });

  it('writes a date in UTC, like the axes and tooltips', () => {
    expect(formatDateCategoryOf(lateEvening)).toBe('2025-04-28 23:30:00');
    expect(formatDateCategoryOf(lateEvening, field())).toBe('2025-04-28 23:30:00');
    expect(formatDateCategoryOf(new Date('2025-04-28T00:00:00Z'), field())).toBe('2025-04-28');
  });

  it('cuts a period of a timeline to its unit', () => {
    const april = new Date('2025-04-01T00:00:00Z');
    expect(formatDateCategoryOf(april, field({ dateTimePart: 'month', dateTimeMode: 'timeline' }))).toBe('2025-04');
    expect(formatDateCategoryOf(april, field({ dateTimePart: 'day', dateTimeMode: 'timeline' }))).toBe('2025-04-01');
  });

  it('shows the dates of a legend in UTC', () => {
    render(
      <BackgroundLegendPanel
        backgroundField={field()}
        queryResult={{ rows: [{ ts: lateEvening }] } as unknown as QueryResult}
      />,
    );
    expect(screen.getByText('2025-04-28 23:30:00')).toBeInTheDocument();
  });

  it('writes midnight with its time next to other times in a legend, and days as dates', () => {
    const rowsOf = (...values: string[]) => ({ rows: values.map((value) => ({ ts: new Date(value) })) }) as unknown as QueryResult;
    const { unmount } = render(
      <BackgroundLegendPanel backgroundField={field()} queryResult={rowsOf('2025-04-28T23:30:00Z', '2025-04-29T00:00:00Z')} />,
    );
    expect(screen.getByText('2025-04-29 00:00:00')).toBeInTheDocument();
    unmount();
    render(<BackgroundLegendPanel backgroundField={field()} queryResult={rowsOf('2025-04-28T00:00:00Z', '2025-04-29T00:00:00Z')} />);
    expect(screen.getByText('2025-04-29')).toBeInTheDocument();
  });
});
