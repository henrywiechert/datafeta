// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useMemo, useRef } from 'react';
import { CircularProgress } from '@mui/material';
import styles from './SheetView.module.css';
// The editor reaches this stylesheet through the fields panel, before any chart
// CSS. This view has no fields panel, so the import has to come before the chart
// components below: the production build shares the stylesheets and rejects the
// two orders.
import '../ContextMenu.module.css';
import { useSheetContext } from '../../../contexts/SheetContext';
import { useConnection } from '../../../contexts/ConnectionContext';
import { useDataSource } from '../../../contexts/DataSourceContext';
import { UndoRedoProvider, useUndoRedo } from '../../../contexts/UndoRedoContext';
import {
  VisualizationProvider,
  useChannels,
  useLoadingState,
  useVisualizationContext,
} from '../../../contexts/VisualizationContext';
import { useSheetStateSync } from '../../../hooks/useSheetStateSync';
import { useInitialQuery } from '../../../hooks/useInitialQuery';
import { useSessionFilterUndoApi } from '../../../contexts/sessionFilterUndo';
import { useSessionFilterRefresh } from '../../../hooks/useSessionFilterRefresh';
import { useChartPipeline } from '../ChartArea/useChartPipeline';
import { useChartActions } from '../ChartArea/hooks/useChartActions';
import { useFullscreen } from '../ChartArea/hooks/useFullscreen';
import { Panel, Group as PanelGroup } from 'react-resizable-panels';
import { ChartRenderer } from '../ChartArea/components';
import { useCellSizeOverrides } from '../ChartGrid/hooks/useCellSizeOverrides';
import ChartLegends from '../Legend/ChartLegends';
import LegendColumn from '../Legend/LegendColumn';
import FacetLimitDialog from '../FacetLimitDialog';

/** What a view offers to the header around it (e.g. a dashboard tile's). */
export interface SheetViewControls {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  hasActiveZoomFilters: boolean;
  onZoomReset: () => void;
  /** The view, header included, fills the screen. */
  isFullscreen: boolean;
  /** Absent when the browser has no Fullscreen API. */
  onToggleFullscreen?: () => void;
}

interface SheetViewProps {
  sheetId: string;
  /** Rendered above the chart, inside the view's providers. */
  header?: (controls: SheetViewControls) => React.ReactNode;
}

/**
 * One stored sheet's chart outside the editor: live and interactive
 * (tooltips, legend and tooltip filter actions, brush zoom, series highlight),
 * without shelves, panels, toolbar or debug drawer.
 *
 * Each view has its own `VisualizationProvider`, so several can be mounted at
 * once. While mounted, the view's reducer is the authoritative copy of the
 * sheet: its changes sync into the stored sheet, and anything outside the view
 * that changes the sheet has to dispatch into the view. A sheet must not be
 * shown by two views at the same time.
 *
 * Queries always go to the backend, whatever the sheet's "Force remote query"
 * setting says, because the browser-side caches are not safe with several
 * live sheets (dashboard plan, stage 3). A view queries again when an applied
 * global filter that its sheet does not disable changes.
 *
 * The view's undo history is its own and ends when the view unmounts.
 */
const SheetView: React.FC<SheetViewProps> = ({ sheetId, header }) => {
  const { state } = useSheetContext();
  const sheet = state.sheets.find((s) => s.id === sheetId);
  if (!sheet) return null;

  return (
    <UndoRedoProvider sheetId={sheetId}>
      <VisualizationProvider key={sheetId} sheetId={sheetId} initialState={sheet.visualizationState}>
        <SheetViewBody header={header} />
      </VisualizationProvider>
    </UndoRedoProvider>
  );
};

const SheetViewBody: React.FC<Pick<SheetViewProps, 'header'>> = ({ header }) => {
  const { state, dispatch, getUndoableSnapshot } = useVisualizationContext();
  const channels = useChannels();
  const { connectionDetails } = useConnection();
  const { dataSource, clearSessionFilters } = useDataSource();
  const sessionFilterUndo = useSessionFilterUndoApi();
  const { resetWorkspace } = useSheetContext();
  const { undo, completeUndo, redo, completeRedo, canUndo, canRedo } = useUndoRedo();
  const containerRef = useRef<HTMLDivElement>(null);

  const sessionFilterIds = useMemo(
    () => new Set(dataSource.sessionFilterFields.map((f) => f.id)),
    [dataSource.sessionFilterFields],
  );
  useSheetStateSync(sessionFilterIds);
  useInitialQuery({
    xAxisFields: state.xAxisFields,
    yAxisFields: state.yAxisFields,
    selectedTable: dataSource.selectedTable,
    availableFieldCount: dataSource.availableFields.length,
    isConnected: !!connectionDetails,
    dispatch,
  });
  useSessionFilterRefresh();

  const { renderer, showLegend, legends, facetLimit, toolbar } = useChartPipeline(containerRef, { forceRemote: true });
  const cellSizeOverrides = useCellSizeOverrides(renderer.grid);
  const { isFullscreen, toggleFullscreen, isSupported: isFullscreenSupported } = useFullscreen(containerRef);
  const loading = useLoadingState((s) => s.isLoadingQuery || s.isLoadingRendering);

  const { handleUndo, handleRedo } = useChartActions({
    dispatch,
    getUndoableSnapshot,
    undo,
    completeUndo,
    redo,
    completeRedo,
    resetWorkspace,
    clearSessionFilters,
    bandThicknessScale: channels.size.bandThicknessScale,
    selectedTable: dataSource.selectedTable,
    selectedDatabase: dataSource.selectedDatabase,
    sessionFilterUndo,
  });

  return (
    <div ref={containerRef} className={styles.view}>
      {header?.({
        canUndo,
        canRedo,
        onUndo: handleUndo,
        onRedo: handleRedo,
        hasActiveZoomFilters: toolbar.hasActiveZoomFilters,
        onZoomReset: toolbar.onZoomReset,
        isFullscreen,
        onToggleFullscreen: isFullscreenSupported ? toggleFullscreen : undefined,
      })}
      <div className={styles.content}>
        <PanelGroup orientation="horizontal">
          <Panel style={{ overflow: 'hidden' }}>
            <div className={styles.chart}>
              <ChartRenderer {...renderer} cellSizeOverrides={cellSizeOverrides} />
              {loading && (
                <div className={styles.loading}>
                  <CircularProgress size={20} />
                </div>
              )}
            </div>
          </Panel>
          {showLegend && (
            <LegendColumn>
              <ChartLegends {...legends} />
            </LegendColumn>
          )}
        </PanelGroup>
      </div>
      <FacetLimitDialog
        open={facetLimit.warning !== null}
        validationResult={facetLimit.warning}
        onProceed={facetLimit.onProceed}
        onCancel={facetLimit.onCancel}
      />
    </div>
  );
};

export default SheetView;
