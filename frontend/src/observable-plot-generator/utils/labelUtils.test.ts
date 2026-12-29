// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { normalizeDateTimeForBand } from '../../datetime/dateTimeValueModel';
import type { Field } from '../../types';
import { buildLabelStringFromFields, labelStringBuilder } from './labelUtils';

// Jest cannot load the library; only the text of the labels is built here.
jest.mock('@observablehq/plot', () => ({}));

const seen = { id: 's', columnName: 'seen', type: 'dimension', flavour: 'discrete', dataType: 'datetime' } as Field;
const sales = { id: 'm', columnName: 'SUM(sales)', type: 'measure', flavour: 'continuous', dataType: 'float' } as Field;
const at = (text: string) => new Date(`${text}Z`);
const rowsOf = (...times: string[]) => times.map((time, index) => ({ seen: at(time), 'SUM(sales)': index + 0.5 }));

describe('labelStringBuilder', () => {
  it('writes midnight with its time if another row has a time', () => {
    const rows = rowsOf('2025-08-27T23:55:00', '2025-08-28T00:00:00');
    expect(rows.map(labelStringBuilder(rows, [seen, sales]))).toEqual(['2025-08-27 23:55:00\n0.50', '2025-08-28 00:00:00\n1.50']);
    // One row by itself cannot tell.
    expect(buildLabelStringFromFields(rows[1], [seen])).toBe('2025-08-28');
  });

  it('writes days as dates', () => {
    const rows = rowsOf('2025-08-27T00:00:00', '2025-08-28T00:00:00');
    expect(rows.map(labelStringBuilder(rows, [seen]))).toEqual(['2025-08-27', '2025-08-28']);
  });

  it('cuts the periods of a timeline to their unit', () => {
    const month = { ...seen, dateTimePart: 'month', dateTimeMode: 'timeline' } as Field;
    const rows = rowsOf('2025-08-01T00:00:00', '2025-09-01T00:00:00');
    expect(rows.map(labelStringBuilder(rows, [month]))).toEqual(['2025-08', '2025-09']);
  });

  it('reads the dates of a bar chart, whose rows hold them as text', () => {
    const { rows } = normalizeDateTimeForBand({ rows: rowsOf('2025-08-27T23:55:00', '2025-08-28T00:00:00'), categoryColumn: 'seen' });
    expect(rows[1].seen).toBe('2025-08-28');
    expect(rows.map(labelStringBuilder(rows, [seen]))).toEqual(['2025-08-27 23:55:00', '2025-08-28 00:00:00']);
  });

  it('leaves out fields without a value and falls back to the measure of the mark', () => {
    const current = { ...sales, columnName: '__current_measure__' } as Field;
    const rows = [{ seen: null, 'SUM(sales)': 3 }];
    expect(labelStringBuilder(rows, [seen, current], 'SUM(sales)')(rows[0])).toBe('3');
    expect(labelStringBuilder(rows, [])(rows[0])).toBe('');
  });
});
