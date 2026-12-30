// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Covers the row-count effect's dependency on the column list.
 *
 * The count query itself does not use the columns — `getRowCount` is a
 * COUNT(*) over table + filters — but the effect's early-return guard does. The
 * table view is normally opened before its Columns zone is populated, so the
 * guard fires first; if the effect does not re-run when the columns arrive,
 * `totalRows` stays 0 while rows render, which pins `totalPages` to 1 and
 * leaves every pager button disabled.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { useTableRowsQuery } from './useTableRowsQuery';
import type { Field, FilterConfig } from '../../../../types';

const mockGetRowCount = jest.fn();
const mockExecuteQueryArrow = jest.fn();

jest.mock('../../../../services/api/metadataApi', () => ({
  metadataApi: { getRowCount: (...args: any[]) => mockGetRowCount(...args) },
}));

jest.mock('../../../../services/api/queryApi', () => ({
  queryApi: { executeQueryArrow: (...args: any[]) => mockExecuteQueryArrow(...args) },
}));

const mockDownloadCsv = jest.fn();
jest.mock('../../../../utils/csvExport', () => ({
  ...jest.requireActual('../../../../utils/csvExport'),
  downloadCsv: (...args: any[]) => mockDownloadCsv(...args),
}));

const makeField = (columnName: string): Field => ({
  id: `${columnName}-id`,
  columnName,
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
});

/** Identity is stable across renders, as VisualizationState guarantees. */
const NO_FIELDS: Field[] = [];
const COLUMNS: Field[] = [makeField('country')];

const props = (tableColumnFields: Field[], measureGroupMembers: Field[] = NO_FIELDS) => ({
  enabled: true,
  selectedTable: 'orders',
  selectedDatabase: 'shop',
  tableColumnFields,
  measureGroupMembers,
  filterConfigurations: {},
});

describe('useTableRowsQuery row count', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRowCount.mockResolvedValue(1234);
    mockExecuteQueryArrow.mockResolvedValue({ rows: [{ country: 'DE' }], columns: [] });
  });

  it('counts rows once the columns arrive, so the pager is not stuck on one page', async () => {
    const { result, rerender } = renderHook((p: ReturnType<typeof props>) => useTableRowsQuery(p), {
      initialProps: props(NO_FIELDS),
    });

    // Opened with no columns yet: the guard short-circuits, no count is fetched.
    expect(mockGetRowCount).not.toHaveBeenCalled();
    expect(result.current.totalRows).toBe(0);

    rerender(props(COLUMNS));

    await waitFor(() => expect(result.current.totalRows).toBe(1234));
    expect(mockGetRowCount).toHaveBeenCalledTimes(1);
  });

  it('does not re-count when the columns change but the filters do not', async () => {
    // The count is a COUNT(*) over table + filters, so adding or reordering
    // columns must not cost a second round trip. This is why the effect depends
    // on `hasColumns` rather than on the column array's identity.
    const { result, rerender } = renderHook((p: ReturnType<typeof props>) => useTableRowsQuery(p), {
      initialProps: props(COLUMNS),
    });

    await waitFor(() => expect(result.current.totalRows).toBe(1234));
    expect(mockGetRowCount).toHaveBeenCalledTimes(1);

    rerender(props([...COLUMNS, makeField('city')]));
    await waitFor(() => expect(mockExecuteQueryArrow).toHaveBeenCalledTimes(2));
    expect(mockGetRowCount).toHaveBeenCalledTimes(1);
  });

  it('counts the same datetime range as it loads', async () => {
    const range: FilterConfig = {
      fieldId: 'ts', columnName: 'ts', type: 'datetime', startDate: '2024-01-18', endDate: '2024-01-19T10:00:00.123Z',
    };
    const initialProps = { ...props(COLUMNS), filterConfigurations: { ts: range } };
    const { result } = renderHook((p: typeof initialProps) => useTableRowsQuery(p), { initialProps });

    await waitFor(() => expect(result.current.totalRows).toBe(1234));
    const counted = mockGetRowCount.mock.calls[0][2].ts;
    const loaded = mockExecuteQueryArrow.mock.calls[0][0].filters;
    expect([counted.startDate, counted.endDate]).toEqual(['2024-01-18T00:00:00.000Z', '2024-01-19T10:00:00.123999Z']);
    expect(loaded.map((filter: { value: string }) => filter.value)).toEqual([counted.startDate, counted.endDate]);
  });
});

describe('useTableRowsQuery synthetic columns', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRowCount.mockResolvedValue(1);
    mockExecuteQueryArrow.mockResolvedValue({ rows: [], columns: [] });
  });

  it('queries the measure group members instead of MeasureNames/MeasureValues', async () => {
    // Column lists seeded before synthetic fields were expanded still hold them.
    const columns: Field[] = [
      { ...makeField('MeasureNames'), isSynthetic: true, syntheticType: 'MeasureNames' },
      { ...makeField('MeasureValues'), type: 'measure', flavour: 'continuous', isSynthetic: true, syntheticType: 'MeasureValues' },
      makeField('run_path'),
    ];
    const members: Field[] = [
      { ...makeField('sales'), type: 'measure', flavour: 'continuous', aggregation: 'sum' },
      { ...makeField('sales'), id: 'sales-avg', type: 'measure', flavour: 'continuous', aggregation: 'avg' },
      { ...makeField('profit'), type: 'measure', flavour: 'continuous', aggregation: 'sum' },
    ];

    renderHook(() => useTableRowsQuery(props(columns, members)));

    await waitFor(() => expect(mockExecuteQueryArrow).toHaveBeenCalledTimes(1));
    const queryDesc = mockExecuteQueryArrow.mock.calls[0][0];
    expect(queryDesc.dimensions.map((d: any) => d.field)).toEqual(['sales', 'profit', 'run_path']);
  });
});

describe('useTableRowsQuery filters', () => {
  const sumFilter = (min: number | null) => ({ fieldId: 'm', columnName: 'SUM(amount)', type: 'measure' as const, min, max: null });
  const country = { fieldId: 'c', columnName: 'country', type: 'discrete' as const, selectedValues: ['DE'] };
  const withFilters = (filterConfigurations: Record<string, FilterConfig>) => ({ ...props(COLUMNS), filterConfigurations });

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRowCount.mockResolvedValue(1);
    mockExecuteQueryArrow.mockResolvedValue({ rows: [], columns: [] });
  });

  it('leaves a filter on an aggregate out of the rows and the count, and says so', async () => {
    const { result, rerender } = renderHook((p: ReturnType<typeof withFilters>) => useTableRowsQuery(p), {
      initialProps: withFilters({ m: sumFilter(25), c: country }),
    });

    await waitFor(() => expect(mockExecuteQueryArrow).toHaveBeenCalledTimes(1));
    expect(mockExecuteQueryArrow.mock.calls[0][0].filters).toEqual([{ field: 'country', operator: 'in', value: ['DE'] }]);
    expect(mockGetRowCount.mock.calls[0][2]).toEqual({ c: country });
    expect(result.current.skipsMeasureFilters).toBe(true);

    // The rows don't depend on it, so moving its bounds needs no query.
    rerender(withFilters({ m: sumFilter(30), c: country }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockExecuteQueryArrow).toHaveBeenCalledTimes(1);
  });

  it('has nothing to say about a filter without bounds', async () => {
    const { result } = renderHook(() => useTableRowsQuery(withFilters({ m: sumFilter(null), c: country })));

    await waitFor(() => expect(mockExecuteQueryArrow).toHaveBeenCalled());
    expect(result.current.skipsMeasureFilters).toBe(false);
  });

  it('reports a failed query', async () => {
    mockExecuteQueryArrow.mockRejectedValue(new Error('Binder Error'));
    const { result } = renderHook((p: ReturnType<typeof withFilters>) => useTableRowsQuery(p), { initialProps: withFilters({}) });

    await waitFor(() => expect(result.current.error).toBe('Binder Error'));
  });
});

describe('useTableRowsQuery CSV export', () => {
  const country = { fieldId: 'c', columnName: 'country', type: 'discrete' as const, selectedValues: ['DE'] };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRowCount.mockResolvedValue(3);
    mockExecuteQueryArrow.mockResolvedValue({
      rows: [{ country: 'DE' }, { country: 'FR' }],
      columns: [{ name: 'country', type: 'String' }],
    });
  });

  it('loads all pages with the filters and the sort order of the table, and downloads them', async () => {
    const initialProps = { ...props(COLUMNS), filterConfigurations: { c: country } };
    const { result } = renderHook((p: typeof initialProps) => useTableRowsQuery(p), { initialProps });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setPage(2));
    act(() => result.current.setSortModel({ field: 'country', direction: 'desc' }));
    await waitFor(() => expect(mockExecuteQueryArrow.mock.calls.at(-1)[0].orderBy).toBeDefined());
    const pageQuery = mockExecuteQueryArrow.mock.calls.at(-1)[0];

    act(() => result.current.exportCsv());
    expect(result.current.exporting).toBe(true);
    await waitFor(() => expect(result.current.exporting).toBe(false));

    const exportQuery = mockExecuteQueryArrow.mock.calls.at(-1)[0];
    expect(exportQuery).toEqual({ ...pageQuery, limit: 100000, offset: 0 });
    expect(exportQuery.filters).toEqual([{ field: 'country', operator: 'in', value: ['DE'] }]);
    expect(mockDownloadCsv).toHaveBeenCalledWith('country\r\nDE\r\nFR\r\n', 'orders.csv');
    // The page on screen is untouched.
    expect(result.current.page).toBe(2);
  });

  it('reports a failed export and keeps the rows', async () => {
    const { result } = renderHook(() => useTableRowsQuery(props(COLUMNS)));
    await waitFor(() => expect(result.current.rows).toHaveLength(2));

    mockExecuteQueryArrow.mockRejectedValue(new Error('Out of memory'));
    act(() => result.current.exportCsv());

    await waitFor(() => expect(result.current.exportError).toBe('Out of memory'));
    expect(result.current.exporting).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.rows).toHaveLength(2);
    expect(mockDownloadCsv).not.toHaveBeenCalled();
  });
});
