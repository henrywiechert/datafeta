// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useMemo, useCallback, useState, useRef } from 'react';
import { AgGridReact } from 'ag-grid-react';
import {
  ColDef,
  ModuleRegistry,
  AllCommunityModule,
  SortChangedEvent,
  CellContextMenuEvent,
  GridApi,
  themeQuartz,
} from 'ag-grid-community';
import { Box, Typography } from '@mui/material';

import { TableRowsSortModel } from '../../../types';
import { QueryResultColumn } from '../../../types';
import { isDatetimeType, isHighPrecisionDatetime, formatDatetimeValue } from './dateTimeFormatting';
import ContextMenu from '../ContextMenu';
import menuStyles from '../ContextMenu.module.css';
import { T } from '../../../theme/tokens';

ModuleRegistry.registerModules([AllCommunityModule]);

/**
 * ag-grid theme, driven by the app's design tokens.
 *
 * Replaces the legacy CSS-file theme this component used to import. That setup
 * was broken rather than merely dated: ag-grid 33+ defaults `gridOptions.theme`
 * to the Theming API, and nothing here passed `theme: 'legacy'`, so the grid
 * rendered as stock Quartz while `ag-theme-material.css` sat inert on top and
 * ag-grid logged a "both theming systems" warning.
 *
 * Every value is a `var()` reference, so the grid re-themes itself the moment
 * the color scheme attribute flips — no second mode axis to keep in sync.
 */
const dfGridTheme = themeQuartz.withParams({
  backgroundColor: T.surfaceRaised,
  foregroundColor: T.textPrimary,
  borderColor: T.borderHairline,
  chromeBackgroundColor: T.surfacePanel,
  headerBackgroundColor: T.surfacePanel,
  headerTextColor: T.textSecondary,
  headerColumnResizeHandleColor: T.borderStrong,
  oddRowBackgroundColor: T.surfaceRaised,
  rowHoverColor: T.stateHover,
  selectedRowBackgroundColor: T.accentTintSelected,
  // The app's accent, so sort indicators and focus rings match the rest of the UI.
  accentColor: T.textAccent,
  // Let the ambient `color-scheme` drive native scrollbars and form controls.
  browserColorScheme: 'inherit',
  // Quartz sizes rows off `spacing` (~42px at the default 8px), which wastes
  // vertical space in a dense raw-rows table. Halving the spacing tightens the
  // cell padding, and the explicit heights pin the rest.
  spacing: 4,
  rowHeight: 26,
  headerHeight: 30,
  dataFontSize: 12,
  headerFontSize: 12,
});

/** Payload emitted by the table context menu filter action. */
export interface TableCellFilterAction {
  action: 'keep' | 'exclude';
  columnName: string;
  /** One or more raw values (multi-row selection supported). */
  values: any[];
}

interface TableViewRowsProps {
  rows: Record<string, any>[];
  columns: QueryResultColumn[];
  sortModel: TableRowsSortModel | null;
  onSortChanged: (sort: TableRowsSortModel | null) => void;
  loading: boolean;
  /** Callback for context-menu filter actions (keep only / exclude). */
  onCellFilterAction?: (action: TableCellFilterAction) => void;
}

/** Truncate a display value for the context menu label. */
const truncate = (v: any, maxLen = 24): string => {
  const s = v === null || v === undefined ? 'null' : String(v);
  return s.length > maxLen ? s.slice(0, maxLen) + '…' : s;
};

const TableViewRows: React.FC<TableViewRowsProps> = ({
  rows,
  columns,
  sortModel,
  onSortChanged,
  loading,
  onCellFilterAction,
}) => {
  const gridApiRef = useRef<GridApi | null>(null);

  // Context menu state
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const [menuContext, setMenuContext] = useState<{
    columnName: string;
    values: any[];
    displayLabel: string;
  } | null>(null);

  const datetimeColumnsMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const col of columns) {
      if (isDatetimeType(col.type)) {
        map.set(col.name, isHighPrecisionDatetime(col.type));
      }
    }
    return map;
  }, [columns]);

  const columnDefs: ColDef[] = useMemo(() => {
    return columns.map((col) => {
      const highPrecision = datetimeColumnsMap.get(col.name);
      const isDt = highPrecision !== undefined;
      const hiPrec = highPrecision === true;
      return {
        field: col.name,
        headerName: col.name,
        sortable: true,
        resizable: true,
        minWidth: 80,
        valueGetter: (params: any) => params.data?.[col.name],
        valueFormatter: (params: any) => {
          if (params.value === null || params.value === undefined) return '';
          if (isDt) {
            const formatted = formatDatetimeValue(params.value, hiPrec);
            if (formatted !== null) return formatted;
            return String(params.value);
          }
          if (typeof params.value === 'number') return params.value.toLocaleString();
          if (params.value instanceof Date) return formatDatetimeValue(params.value, false) ?? String(params.value);
          return String(params.value);
        },
      };
    });
  }, [columns, datetimeColumnsMap]);

  const handleSortChanged = useCallback(
    (event: SortChangedEvent) => {
      const colState = event.api.getColumnState();
      const sorted = colState.find((c) => c.sort);
      if (sorted && sorted.colId) {
        onSortChanged({ field: sorted.colId, direction: sorted.sort as 'asc' | 'desc' });
      } else {
        onSortChanged(null);
      }
    },
    [onSortChanged],
  );

  // Right-click handler: gather selected row values and show context menu
  const handleCellContextMenu = useCallback(
    (event: CellContextMenuEvent) => {
      const browserEvent = event.event as MouseEvent | undefined;
      if (!browserEvent || !onCellFilterAction) return;
      browserEvent.preventDefault();

      const colId = event.column?.getColId();
      if (!colId) return;

      const api = event.api;
      const selectedRows = api.getSelectedRows();

      // If 2+ rows are selected, use values from all selected rows for this column
      // Otherwise, use the single right-clicked cell value
      let values: any[];
      let displayLabel: string;

      if (selectedRows.length >= 2) {
        values = Array.from(new Set(selectedRows.map((r) => r[colId])));
        displayLabel = `${values.length} selected values`;
      } else {
        const cellValue = event.data?.[colId];
        values = [cellValue];
        displayLabel = truncate(cellValue);
      }

      setMenuContext({ columnName: colId, values, displayLabel });
      setMenuPosition({ x: browserEvent.clientX, y: browserEvent.clientY });
    },
    [onCellFilterAction],
  );

  const closeMenu = useCallback(() => {
    setMenuPosition(null);
    setMenuContext(null);
  }, []);

  const handleKeepOnly = useCallback(() => {
    if (menuContext && onCellFilterAction) {
      onCellFilterAction({ action: 'keep', columnName: menuContext.columnName, values: menuContext.values });
    }
    closeMenu();
  }, [menuContext, onCellFilterAction, closeMenu]);

  const handleExclude = useCallback(() => {
    if (menuContext && onCellFilterAction) {
      onCellFilterAction({ action: 'exclude', columnName: menuContext.columnName, values: menuContext.values });
    }
    closeMenu();
  }, [menuContext, onCellFilterAction, closeMenu]);

  if (columns.length === 0 && !loading) {
    return (
      <Box sx={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Typography variant="body1" color="text.secondary">
          Add fields to axes or encoding channels to view data.
        </Typography>
      </Box>
    );
  }

  return (
    <div style={{ height: '100%', width: '100%' }}>
      <AgGridReact
        theme={dfGridTheme}
        rowData={rows}
        columnDefs={columnDefs}
        defaultColDef={{
          sortable: true,
          resizable: true,
          minWidth: 80,
          cellStyle: { textAlign: 'left' as const },
          valueFormatter: (params: any) =>
            params.value === null || params.value === undefined ? '' : String(params.value),
        }}
        pagination={false}
        animateRows={false}
        rowSelection="multiple"
        suppressRowClickSelection={false}
        domLayout="normal"
        loading={loading}
        onGridReady={(params) => {
          gridApiRef.current = params.api;
          params.api.sizeColumnsToFit();
        }}
        onSortChanged={handleSortChanged}
        onCellContextMenu={handleCellContextMenu}
        suppressHorizontalScroll={false}
        preventDefaultOnContextMenu={true}
      />

      {/* Context menu for "Keep only" / "Exclude" */}
      {menuPosition && menuContext && (
        <ContextMenu position={menuPosition} onClose={closeMenu}>
          <div className={menuStyles.menuItem} onClick={handleKeepOnly}>
            Keep only {menuContext.displayLabel}
          </div>
          <div className={menuStyles.menuItem} onClick={handleExclude}>
            Exclude {menuContext.displayLabel}
          </div>
        </ContextMenu>
      )}
    </div>
  );
};

export default TableViewRows;
