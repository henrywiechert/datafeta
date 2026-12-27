// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Field, VirtualColumnDefinition, VirtualTableDefinition } from '../types';
import { useVisualizationContext } from '../contexts/VisualizationContext';
import { loadSuggestedWidth } from '../components/VirtualColumns/useBinPreview';
import { createBinnedFieldDefinition, generateBinFieldName } from '../utils/binningUtils';
import { useRecordUndoPoint } from './useRecordUndoPoint';

interface UseShowAsHistogramParams {
  /** Including the virtual columns, so that new bins get a free name. */
  availableFields: Field[];
  virtualColumns: VirtualColumnDefinition[];
  selectedTable: string;
  selectedDatabase: string;
  virtualTable: VirtualTableDefinition | null;
  addVirtualColumn: (column: VirtualColumnDefinition) => void;
}

/** Shows a numeric field as a histogram. Rejects if no bin width can be suggested for it. */
export type ShowAsHistogram = (field: Field, newBins?: VirtualColumnDefinition) => Promise<void>;

function freeName(name: string, fields: Field[]): string {
  const taken = new Set(fields.map((field) => field.columnName));
  let free = name;
  for (let n = 2; taken.has(free); n++) free = `${name}_${n}`;
  return free;
}

/**
 * "Show as histogram": puts bins of the field on X and its count on Y, in place
 * of the fields there, as one undo step. The rest of the sheet stays.
 *
 * Bins the field already has are used again, with the width the user gave them.
 * New ones get the suggested width, or are passed in as `newBins`.
 *
 * The callback is stable: the memoized FieldsPanel keeps the first one it gets.
 */
export function useShowAsHistogram(params: UseShowAsHistogramParams): ShowAsHistogram {
  const { dispatch, startOperation, completeOperation } = useVisualizationContext();
  const recordUndoPoint = useRecordUndoPoint();
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const requestRef = useRef<AbortController | null>(null);

  // A width that arrives after a change of the sheet or the table is of no use.
  const { selectedTable, selectedDatabase, virtualTable } = params;
  useEffect(() => () => requestRef.current?.abort(), [selectedTable, selectedDatabase, virtualTable]);

  return useCallback<ShowAsHistogram>(async (field, newBins) => {
    requestRef.current?.abort();

    const show = (bins: VirtualColumnDefinition) => {
      const binField: Field = {
        id: uuidv4(),
        columnName: bins.name,
        type: 'dimension',
        flavour: 'discrete',
        dataType: 'float',
        is_virtual: true,
      };
      const countField: Field = {
        ...field,
        id: uuidv4(),
        type: 'measure',
        flavour: 'continuous',
        aggregation: 'count',
        aggregationArg: undefined,
        windowCalc: undefined,
      };
      recordUndoPoint();
      dispatch({ type: 'SET_X_AXIS_FIELDS', payload: [binField] });
      dispatch({ type: 'SET_Y_AXIS_FIELDS', payload: [countField] });
      // These fields make a bar chart, unless another type or the table rows were chosen.
      dispatch({ type: 'SET_GLOBAL_CHART_TYPE', payload: null });
      dispatch({ type: 'SET_SHOW_TABLE_ROWS', payload: false });
    };
    const addAndShow = (bins: VirtualColumnDefinition) => {
      paramsRef.current.addVirtualColumn(bins);
      show(bins);
    };

    if (newBins) {
      addAndShow(newBins);
      return;
    }
    const existing = paramsRef.current.virtualColumns.find(
      (column) => column.binConfig?.sourceField === field.columnName,
    );
    if (existing) {
      show(existing);
      return;
    }

    const request = new AbortController();
    requestRef.current = request;
    startOperation('metadata', true, () => request.abort());
    try {
      const source = paramsRef.current;
      const width = await loadSuggestedWidth({
        field: field.columnName,
        isInteger: field.dataType === 'integer',
        table: source.selectedTable,
        database: source.selectedDatabase || undefined,
        virtualTable: source.virtualTable || undefined,
      }, request.signal);
      if (request.signal.aborted) return;
      const name = freeName(generateBinFieldName(field.columnName), paramsRef.current.availableFields);
      addAndShow(createBinnedFieldDefinition(field.columnName, width, name));
    } catch (error) {
      if (!request.signal.aborted) throw error;
    } finally {
      // A later request has its own loading state.
      if (requestRef.current === request) completeOperation('metadata');
    }
  }, [dispatch, recordUndoPoint, startOperation, completeOperation]);
}
