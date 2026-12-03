// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useRef, useCallback, useMemo, useState, useEffect } from 'react';
import styles from './ChartArea.module.css';
import { useVisualizationContext } from '../../../contexts/VisualizationContext';
import { useDataSource } from '../../../contexts/DataSourceContext';
import { useBoundSheet } from '../../../hooks/useBoundSheet';
import { useUndoRedo } from '../../../hooks/useUndoRedo';
import { useDebugView, useFullscreen } from './hooks';
import { useChartControlsProps } from './hooks/useChartControlsProps';
import { useChartPipeline } from './useChartPipeline';
import { ChartRenderer, ChartControls, DebugPanel } from './components';
import { useAppConfig } from '../../../contexts/AppConfigContext';
import HeatmapSizeBar from './components/HeatmapSizeBar';
import ChartLegends from '../Legend/ChartLegends';
import LegendStack from '../Legend/LegendStack';
import ShownFilters from '../Filters/ShownFilters';
import { Panel, Group as PanelGroup } from 'react-resizable-panels';
import type { PanelImperativeHandle } from 'react-resizable-panels';
import SplitHandle from '../../Layout/SplitHandle';
import { usePanelSplit } from '../../Layout/usePanelSplit';
import {
  CHART_COLUMN_PANELS,
  DEFAULT_DEBUG_HEIGHT_PX,
  DEFAULT_LEGEND_WIDTH_PX,
  PLOT_MIN_PX,
} from './chartColumnLayout';
import FacetLimitDialog from '../FacetLimitDialog';
import { useCellSizeOverrides } from '../ChartGrid/hooks/useCellSizeOverrides';
import type { SheetCellSizes } from '../../../types/sheet';

/**
 * ChartArea - the editor's chrome around a sheet's chart.
 *
 * The chart itself (query, generation, interactions) comes from
 * `useChartPipeline`. ChartArea adds what only the editor has: the resizable
 * legend column with the shown filters, the per-sheet panel sizes, the
 * toolbar, the debug drawer, fullscreen, the heatmap size bar and the
 * facet-limit dialog.
 */
interface ChartAreaProps {
  axisDropFieldIdsRef?: React.MutableRefObject<string[] | null>;
  sidePanelsVisible?: boolean;
  onToggleSidePanels?: () => void;
}

const ChartArea: React.FC<ChartAreaProps> = ({
  axisDropFieldIdsRef,
  sidePanelsVisible,
  onToggleSidePanels,
}) => {
  // -- Contexts ----------------------------------------------------------------
  const { state, dispatch } = useVisualizationContext();
  const { discardLastAction } = useUndoRedo();
  const { dataSource } = useDataSource();
  const { sheet, updatePanelLayout } = useBoundSheet();

  const { xAxisFields, yAxisFields, shownFilterIds } = state;
  const { sessionFilterFields } = dataSource;

  const fullscreenWrapperRef = useRef<HTMLDivElement>(null);

  // -- Chart pipeline ----------------------------------------------------------
  const {
    grid,
    renderer,
    showLegend,
    legends,
    toolbar,
    facetLimit,
    showHeatmapSizeBar,
    heatmapSizeToolbarState,
    debugData,
  } = useChartPipeline(fullscreenWrapperRef);

  useEffect(() => {
    if (axisDropFieldIdsRef) {
      axisDropFieldIdsRef.current = null;
    }
  }, [grid, axisDropFieldIdsRef]);

  const onFacetLimitCancel = facetLimit.onCancel;
  const handleRenderCostCancel = useCallback(() => {
    onFacetLimitCancel();

    const dropRef = axisDropFieldIdsRef;
    if (!dropRef) return;

    const droppedFieldIds = dropRef.current;
    if (!droppedFieldIds?.length) {
      dropRef.current = null;
      return;
    }

    const droppedFieldIdSet = new Set(droppedFieldIds);
    const nextXFields = xAxisFields.filter((field) => !droppedFieldIdSet.has(field.id));
    const nextYFields = yAxisFields.filter((field) => !droppedFieldIdSet.has(field.id));

    if (nextXFields.length !== xAxisFields.length) {
      dispatch({ type: 'SET_X_AXIS_FIELDS', payload: nextXFields });
    }
    if (nextYFields.length !== yAxisFields.length) {
      dispatch({ type: 'SET_Y_AXIS_FIELDS', payload: nextYFields });
    }

    discardLastAction();
    dropRef.current = null;
  }, [
    axisDropFieldIdsRef,
    discardLastAction,
    dispatch,
    onFacetLimitCancel,
    xAxisFields,
    yAxisFields,
  ]);

  const storedCellSizes = sheet?.panelLayout?.cellSizes;
  const cellSizeStore = useMemo(
    () => ({
      value: storedCellSizes,
      onChange: (cellSizes: SheetCellSizes | undefined) => updatePanelLayout({ cellSizes }),
    }),
    [storedCellSizes, updatePanelLayout],
  );
  const cellSizeOverrides = useCellSizeOverrides(renderer.grid, cellSizeStore);

  // Per-sheet panel layout. ChartArea is remounted on sheet switch (its provider
  // is keyed by sheet id), so these initial reads reflect the sheet we switch into.
  const [initialDebugHeight] = useState(
    () => sheet?.panelLayout?.debugHeight ?? DEFAULT_DEBUG_HEIGHT_PX,
  );
  const [initialLegendWidth] = useState(
    () => sheet?.panelLayout?.legendWidth ?? DEFAULT_LEGEND_WIDTH_PX,
  );

  // The legend and debug drawer are Panels, so the group reports their size on
  // every commit. Persist in pixels (matching the existing per-sheet fields)
  // and guard against redundant dispatches.
  const lastLegendWidthRef = useRef(initialLegendWidth);
  const lastDebugHeightRef = useRef(initialDebugHeight);
  const persistLegendWidth = useCallback((width: number) => {
    const rounded = Math.round(width);
    if (rounded > 0 && rounded !== lastLegendWidthRef.current) {
      lastLegendWidthRef.current = rounded;
      updatePanelLayout({ legendWidth: rounded });
    }
  }, [updatePanelLayout]);
  const persistDebugHeight = useCallback((height: number) => {
    const rounded = Math.round(height);
    if (rounded > 0 && rounded !== lastDebugHeightRef.current) {
      lastDebugHeightRef.current = rounded;
      updatePanelLayout({ debugHeight: rounded });
    }
  }, [updatePanelLayout]);

  const { isDebugOpen, toggleDebugView } = useDebugView();
  const legendPanelRef = useRef<PanelImperativeHandle>(null);
  const debugPanelRef = useRef<PanelImperativeHandle>(null);
  const legendSplit = usePanelSplit(legendPanelRef, CHART_COLUMN_PANELS.legend);
  const debugSplit = usePanelSplit(debugPanelRef, CHART_COLUMN_PANELS.debug);
  const { appConfig } = useAppConfig();
  const debugUiEnabled = appConfig.debugUiEnabled;
  const debugVisible = debugUiEnabled && isDebugOpen;
  const { isFullscreen, toggleFullscreen, isSupported: isFullscreenSupported } = useFullscreen(fullscreenWrapperRef);

  // ChartControls prop assembly — state-mutating toolbar handlers live in
  // useChartActions / useTableRowsToggle, wired together inside this hook.
  const chartControlsProps = useChartControlsProps({
    isDebugOpen,
    onToggleDebug: toggleDebugView,
    debugUiEnabled,
    isFullscreen,
    onToggleFullscreen: toggleFullscreen,
    isFullscreenSupported,
    ...toolbar,
    sidePanelsVisible,
    onToggleSidePanels,
  });

  // Shown filters share the legend column. Unlike the legends they stay in the
  // raw-rows table and on an empty result: a filter that excludes everything
  // has to remain reachable to be undone.
  const hasShownFilters = useMemo(() => {
    if (!shownFilterIds?.length) return false;
    const shown = new Set(shownFilterIds);
    return [...state.filterFields, ...sessionFilterFields].some((field) => shown.has(field.id));
  }, [shownFilterIds, state.filterFields, sessionFilterFields]);
  const showSidePanel = showLegend || hasShownFilters;

  // -- Render ------------------------------------------------------------------
  return (
    <div className={styles.container}>
      <div
        ref={fullscreenWrapperRef}
        className={`${styles.fullscreenWrapper} ${isFullscreen ? styles.fullscreen : ''}`}
      >
        {/*
          Vertical split: the chart+legend row with the controls beneath it on
          top, the debug drawer below. The legend lives inside the top panel, so
          it shares the plot's height and the controls always span the full width.
        */}
        <PanelGroup orientation="vertical">
          <Panel style={{ overflow: 'hidden' }}>
            <div className={styles.chartWrapper}>
              <div className={styles.plotRow}>
                <PanelGroup orientation="horizontal">
                  <Panel minSize={`${PLOT_MIN_PX}px`} style={{ overflow: 'hidden' }}>
                    <div className={styles.chartWrapper}>
                      <ChartRenderer {...renderer} cellSizeOverrides={cellSizeOverrides} />
                    </div>
                  </Panel>

                  {showSidePanel && (
                    <SplitHandle
                      inGroup
                      orientation="vertical"
                      panelSide="after"
                      ariaLabel="Resize legend"
                      getBounds={legendSplit.getBounds}
                      onCommitPx={legendSplit.onCommitPx}
                    />
                  )}
                  {showSidePanel && (
                    <Panel
                      panelRef={legendPanelRef}
                      defaultSize={`${initialLegendWidth}px`}
                      minSize={`${CHART_COLUMN_PANELS.legend.minPx}px`}
                      maxSize={`${CHART_COLUMN_PANELS.legend.maxPercent}%`}
                      style={{ overflow: 'hidden' }}
                      onResize={(size) => persistLegendWidth(size.inPixels)}
                    >
                      <LegendStack>
                        <ShownFilters />
                        <ChartLegends {...legends} />
                      </LegendStack>
                    </Panel>
                  )}
                </PanelGroup>
              </div>

              <ChartControls {...chartControlsProps} />

              {showHeatmapSizeBar && (
                <HeatmapSizeBar toolbarState={heatmapSizeToolbarState} />
              )}
            </div>
          </Panel>

          {debugVisible && (
            <SplitHandle
              inGroup
              orientation="horizontal"
              panelSide="after"
              ariaLabel="Resize debug view"
              getBounds={debugSplit.getBounds}
              onCommitPx={debugSplit.onCommitPx}
            />
          )}
          {debugVisible && (
            <Panel
              panelRef={debugPanelRef}
              defaultSize={`${initialDebugHeight}px`}
              minSize={`${CHART_COLUMN_PANELS.debug.minPx}px`}
              maxSize={`${CHART_COLUMN_PANELS.debug.maxPercent}%`}
              style={{ overflow: 'hidden' }}
              onResize={(size) => persistDebugHeight(size.inPixels)}
            >
              <DebugPanel debugData={debugData} />
            </Panel>
          )}
        </PanelGroup>
      </div>

      {/* Facet Limit Warning Dialog */}
      <FacetLimitDialog
        open={facetLimit.warning !== null}
        validationResult={facetLimit.warning}
        onProceed={facetLimit.onProceed}
        onCancel={handleRenderCostCancel}
      />
    </div>
  );
};

export default ChartArea;
