// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useMemo, useRef } from 'react';
import { CircularProgress } from '@mui/material';
import styles from './SheetView.module.css';
import { useSheetContext } from '../../../contexts/SheetContext';
import { useConnection } from '../../../contexts/ConnectionContext';
import { useDataSource } from '../../../contexts/DataSourceContext';
import { UndoRedoProvider } from '../../../contexts/UndoRedoContext';
import {
  VisualizationProvider,
  useLoadingState,
  useVisualizationContext,
} from '../../../contexts/VisualizationContext';
import { useSheetStateSync } from '../../../hooks/useSheetStateSync';
import { useInitialQuery } from '../../../hooks/useInitialQuery';
import { useChartPipeline } from '../ChartArea/useChartPipeline';
import { ChartRenderer } from '../ChartArea/components';
import { DEFAULT_LEGEND_WIDTH_PX } from '../ChartArea/chartColumnLayout';
import { useCellSizeOverrides } from '../ChartGrid/hooks/useCellSizeOverrides';
import ChartLegends from '../Legend/ChartLegends';
import LegendStack from '../Legend/LegendStack';
import FacetLimitDialog from '../FacetLimitDialog';

interface SheetViewProps {
  sheetId: string;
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
 * live sheets (dashboard plan, stage 3).
 */
const SheetView: React.FC<SheetViewProps> = ({ sheetId }) => {
  const { state } = useSheetContext();
  const sheet = state.sheets.find((s) => s.id === sheetId);
  if (!sheet) return null;

  return (
    <UndoRedoProvider sheetId={sheetId}>
      <VisualizationProvider key={sheetId} sheetId={sheetId} initialState={sheet.visualizationState}>
        <SheetViewBody />
      </VisualizationProvider>
    </UndoRedoProvider>
  );
};

const SheetViewBody: React.FC = () => {
  const { state, dispatch } = useVisualizationContext();
  const { connectionDetails } = useConnection();
  const { dataSource } = useDataSource();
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

  const { renderer, showLegend, legends, facetLimit } = useChartPipeline(containerRef, { forceRemote: true });
  const cellSizeOverrides = useCellSizeOverrides(renderer.grid);
  const loading = useLoadingState((s) => s.isLoadingQuery || s.isLoadingRendering);

  return (
    <div ref={containerRef} className={styles.view}>
      <div className={styles.chart}>
        <ChartRenderer {...renderer} cellSizeOverrides={cellSizeOverrides} />
        {loading && (
          <div className={styles.loading}>
            <CircularProgress size={20} />
          </div>
        )}
      </div>
      {showLegend && (
        <div className={styles.legends} style={{ width: DEFAULT_LEGEND_WIDTH_PX }}>
          <LegendStack>
            <ChartLegends {...legends} />
          </LegendStack>
        </div>
      )}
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
