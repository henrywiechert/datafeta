// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useTableRowsQuery Hook
 *
 * Manages server-side paginated queries for the TableViewRows feature.
 * Fetches raw (ungrouped, unaggregated) rows with limit/offset pagination
 * and server-side sorting via the /query-arrow endpoint.
 */

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Field, QueryDescription, FilterConfig, DateTimeFilterConfig, QueryResultColumn } from '../../../../types';
import { VirtualTableDefinition, VirtualColumnDefinition } from '../../../../types';
import { queryApi } from '../../../../services/api/queryApi';
import { metadataApi } from '../../../../services/api/metadataApi';
import { isCancelled } from '../../../../services/api/apiClient';
import { toRangeEnd, toRangeStart } from '../../../../datetime/datetimeFormatUtils';
import { convertFilterConfigsToFilters, extractColumnCasts } from '../../../../queryBuilder/queryBuilder';
import { expandSyntheticTableColumns } from '../../../../utils/tableColumns';
import { csvFileName, downloadCsv } from '../../../../utils/csvExport';
import { TABLE_ROWS_EXPORT_LIMIT, tableRowsToCsv } from '../../Table/tableRowsCsv';

import type { TableRowsSortModel } from '../../../../types';
export type { TableRowsSortModel } from '../../../../types';

export interface UseTableRowsQueryProps {
  enabled: boolean;
  selectedTable: string | null;
  selectedDatabase: string | null;
  /** Columns to display, sourced from the table view's dedicated "Columns" drop zone. */
  tableColumnFields: Field[];
  /** Members of the measure group, which a MeasureValues column expands to. */
  measureGroupMembers: Field[];
  filterConfigurations: Record<string, FilterConfig>;
  virtualTable?: VirtualTableDefinition | null;
  virtualColumns?: VirtualColumnDefinition[];
}

export interface UseTableRowsQueryReturn {
  rows: Record<string, any>[];
  columns: QueryResultColumn[];
  totalRows: number;
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  sortModel: TableRowsSortModel | null;
  setSortModel: (sort: TableRowsSortModel | null) => void;
  loading: boolean;
  error: string | null;
  /** A filter on an aggregate is set. It selects groups, so it does not apply to single rows. */
  skipsMeasureFilters: boolean;
  /**
   * Downloads the rows as a CSV file: all pages in the current sort order, with
   * the row filters, up to `TABLE_ROWS_EXPORT_LIMIT` rows.
   */
  exportCsv: () => void;
  exporting: boolean;
  exportError: string | null;
}

const withRangeBounds = (config: DateTimeFilterConfig): DateTimeFilterConfig => ({
  ...config,
  startDate: config.startDate && toRangeStart(config.startDate),
  endDate: config.endDate && toRangeEnd(config.endDate),
});

interface RowsQueryArgs {
  selectedTable: string;
  selectedDatabase: string | null;
  fields: Field[];
  filterConfigurations: Record<string, FilterConfig>;
  sortModel: TableRowsSortModel | null;
  limit: number;
  offset: number;
  virtualTable?: VirtualTableDefinition | null;
  virtualColumns?: VirtualColumnDefinition[];
}

/** The raw rows query of the data table: one page of it, or the rows of an export. */
function buildRowsQuery({
  selectedTable, selectedDatabase, fields, filterConfigurations, sortModel, limit, offset, virtualTable, virtualColumns,
}: RowsQueryArgs): QueryDescription {
  const filters = convertFilterConfigsToFilters(filterConfigurations);
  return {
    target_table: selectedTable,
    target_database: selectedDatabase ?? undefined,
    dimensions: fields.map((f) => ({
      field: f.columnName,
      flavour: f.flavour,
      axis: f.axis,
      date_part: f.dateTimePart,
      date_mode: f.dateTimeMode,
    })),
    measures: [],
    filters: filters.length > 0 ? filters : undefined,
    orderBy: sortModel ? [{ field: sortModel.field, direction: sortModel.direction }] : undefined,
    limit,
    offset,
    column_casts: extractColumnCasts(fields),
    force_raw_rows: true,
    // Every column is sent as a dimension, so the backend's NULL guard on
    // continuous dimensions would drop each row with a NULL in any measure
    // column (all rows, for an all-NULL measure) — while the COUNT(*) behind
    // the pager still counts them.
    keep_null_rows: true,
    virtual_table: virtualTable ?? undefined,
    virtual_columns: virtualColumns && virtualColumns.length > 0 ? virtualColumns : undefined,
  };
}

export function useTableRowsQuery({
  enabled,
  selectedTable,
  selectedDatabase,
  tableColumnFields,
  measureGroupMembers,
  filterConfigurations,
  virtualTable,
  virtualColumns,
}: UseTableRowsQueryProps): UseTableRowsQueryReturn {
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [columns, setColumns] = useState<QueryResultColumn[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [page, setPageInternal] = useState(0);
  const [pageSize, setPageSizeInternal] = useState(50);
  const [sortModel, setSortModel] = useState<TableRowsSortModel | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  // The columns to display are the table view's column list, with synthetic
  // fields (seeded or dropped from the chart encodings) mapped to real columns.
  const allFields = useMemo(
    () => expandSyntheticTableColumns(tableColumnFields, measureGroupMembers),
    [tableColumnFields, measureGroupMembers],
  );

  // HAVING needs groups, which raw rows don't have: the backend rejects the query.
  const rowFilterConfigurations = useMemo(
    () => Object.fromEntries(
      Object.entries(filterConfigurations)
        .filter(([, config]) => config.type !== 'measure')
        // The backend converts these itself for the row count, which has to match the rows.
        .map(([id, config]) => [id, config.type === 'datetime' ? withRangeBounds(config) : config]),
    ),
    [filterConfigurations],
  );
  const skipsMeasureFilters = useMemo(
    () => convertFilterConfigsToFilters(filterConfigurations).some((filter) => filter.scope === 'group'),
    [filterConfigurations],
  );

  // Stable key for filter configs to detect changes
  const filterKey = useMemo(() => JSON.stringify(rowFilterConfigurations), [rowFilterConfigurations]);

  /**
   * Whether there is anything to show. This is what the row-count effect
   * actually depends on — a boolean, not the column list's identity, so adding
   * or reordering columns does not trigger a redundant COUNT(*).
   */
  const hasColumns = allFields.length > 0;

  // Reset page when fields or filters change
  useEffect(() => {
    setPageInternal(0);
    setExportError(null);
  }, [allFields, filterKey]);

  const setPage = useCallback((p: number) => setPageInternal(p), []);
  const setPageSize = useCallback((size: number) => {
    setPageSizeInternal(size);
    setPageInternal(0);
  }, []);

  // Fetch total row count
  useEffect(() => {
    if (!enabled || !selectedTable || !hasColumns) {
      setTotalRows(0);
      return;
    }

    const controller = new AbortController();

    metadataApi.getRowCount(
      selectedTable,
      selectedDatabase ?? undefined,
      rowFilterConfigurations,
      virtualColumns,
      virtualTable ?? undefined,
      controller.signal,
    )
      .then((count) => setTotalRows(count))
      .catch((err) => {
        if (!isCancelled(err)) {
          console.warn('TableRows: row count failed', err);
        }
      });

    return () => controller.abort();
    // REASON: rowFilterConfigurations summarized into filterKey to avoid refetching on deep-equal but new-reference objects.
    //
    // `hasColumns` is a dep because the guard above reads it, even though the
    // count query itself does not use the column list (getRowCount is a
    // COUNT(*) over table + filters). Leaving it out let the guard go stale,
    // which is what killed the pager: the table view is normally opened before
    // its Columns zone is populated, so this effect ran once with no columns,
    // took the early return, and left totalRows at 0 — and nothing re-ran it
    // when the columns arrived, because only the page effect below listed
    // `allFields`. Rows then loaded and rendered while totalRows stayed 0,
    // which pins totalPages to 1 and leaves all four pager buttons `disabled`
    // (with the range label reading "No data").
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, selectedTable, selectedDatabase, filterKey, virtualTable, virtualColumns, hasColumns]);

  // Fetch page data
  useEffect(() => {
    if (!enabled || !selectedTable || allFields.length === 0) {
      setRows([]);
      setColumns([]);
      setError(null);
      return;
    }

    // Cancel any in-flight request
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const queryDesc = buildRowsQuery({
      selectedTable,
      selectedDatabase,
      fields: allFields,
      filterConfigurations: rowFilterConfigurations,
      sortModel,
      limit: pageSize,
      offset: page * pageSize,
      virtualTable,
      virtualColumns,
    });

    setLoading(true);
    setError(null);

    queryApi
      .executeQueryArrow(queryDesc, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setRows(result.rows);
          setColumns(result.columns);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (isCancelled(err)) return;
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      });

    return () => controller.abort();
    // REASON: same as row-count effect — rowFilterConfigurations is summarized as filterKey; other deps explicitly enumerated.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, selectedTable, selectedDatabase, allFields, filterKey, page, pageSize, sortModel, virtualTable, virtualColumns]);

  const exportCsv = useCallback(() => {
    if (!selectedTable || allFields.length === 0) return;
    exportAbortRef.current?.abort();
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExporting(true);
    setExportError(null);

    queryApi
      .executeQueryArrow(
        buildRowsQuery({
          selectedTable,
          selectedDatabase,
          fields: allFields,
          filterConfigurations: rowFilterConfigurations,
          sortModel,
          limit: TABLE_ROWS_EXPORT_LIMIT,
          offset: 0,
          virtualTable,
          virtualColumns,
        }),
        controller.signal,
      )
      .then((result) => {
        if (controller.signal.aborted) return;
        downloadCsv(tableRowsToCsv(result.columns, result.rows), csvFileName(selectedTable));
        setExporting(false);
      })
      .catch((err) => {
        if (isCancelled(err) || controller.signal.aborted) return;
        setExportError(err instanceof Error ? err.message : String(err));
        setExporting(false);
      });
  }, [selectedTable, selectedDatabase, allFields, rowFilterConfigurations, sortModel, virtualTable, virtualColumns]);

  // An export in flight is dropped with the view.
  useEffect(() => () => exportAbortRef.current?.abort(), []);

  // Stabilize the return object to prevent new reference every render
  return useMemo(() => ({
    rows,
    columns,
    totalRows,
    page,
    pageSize,
    setPage,
    setPageSize,
    sortModel,
    setSortModel,
    loading,
    error,
    skipsMeasureFilters,
    exportCsv,
    exporting,
    exportError,
  }), [rows, columns, totalRows, page, pageSize, setPage, setPageSize, sortModel, setSortModel, loading, error, skipsMeasureFilters, exportCsv, exporting, exportError]);
}
