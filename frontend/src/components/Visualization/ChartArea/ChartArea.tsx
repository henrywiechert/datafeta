// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useRef, useCallback, useMemo, useState, useEffect } from 'react';
import styles from './ChartArea.module.css';
import { useVisualizationContext, useChannels, useLoadingState, useLoadingStore } from '../../../contexts/VisualizationContext';
import { useDataSource } from '../../../contexts/DataSourceContext';
import { useSheetContext } from '../../../contexts/SheetContext';
import { useUndoRedo } from '../../../hooks/useUndoRedo';
import { useRenderingCoordinator } from '../../../hooks/useRenderingCoordinator';
import { useSheetCacheSave } from '../../../hooks/useSheetCacheCoordinator';
import {
  useChartGeneration,
  useQueryExecution,
  useDataProcessing,
  useDebugView,
  useFullscreen,
  useTableRowsQuery,
} from './hooks';
import { useAdditionalFields } from './hooks/useAdditionalFields';
import { useTablePageSize } from '../../../hooks/useTablePageSize';
import { useViewportController } from './hooks/useViewportController';
import { useFilterActions } from './hooks/useFilterActions';
import { useTableRowsFilterActions } from './hooks/useTableRowsFilterActions';
import { useBrushZoom } from './hooks/useBrushZoom';
import { useRenderingTracking } from './hooks/useRenderingTracking';
import { useSeriesHighlight } from './hooks/useSeriesHighlight';
import { useChartControlsProps } from './hooks/useChartControlsProps';
import { ChartRenderer, ChartControls, DebugPanel } from './components';
import { useAppConfig } from '../../../contexts/AppConfigContext';
import HeatmapSizeBar from './components/HeatmapSizeBar';
import LegendPanel from '../Legend/LegendPanel';
import BackgroundLegendPanel from '../Legend/BackgroundLegendPanel';
import ShapeLegendPanel from '../Legend/ShapeLegendPanel';
import LineStyleLegendPanel from '../Legend/LineStyleLegendPanel';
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
import { getResultColumnName } from '../../../utils/fieldUtils';
import { createChartAffectingConfig } from '../../../utils/queryAffectingConfig';
import { encodingFieldsFromChannels } from '../../../utils/encodingFields';
import { filtersToHashKey } from '../../../utils/sheetConfigHash';
import { buildEffectiveFilterConfigurations } from '../../../utils/effectiveFilters';
import { isTablePresentation } from '../../../observable-plot-generator/chartTypes/chartTypePresentation';
import { detectDefaultUserChartType } from '../../../observable-plot-generator/helpers/chartTypeResolver';
import { canRebaseLineSeries } from '../../../observable-plot-generator/chartTypes/lineChart/seriesRebase';
import { useCellSizeOverrides } from '../ChartGrid/hooks/useCellSizeOverrides';
import type { SheetCellSizes } from '../../../types/sheet';
import { HeatmapSizeToolbarState } from '../ChartGrid/hooks/useHeatmapSizeToolbar';
import type {
  ChartGridGanttProps,
  ChartGridViewportProps,
  ChartGridBrushProps,
  ChartGridLabelStyles,
} from '../ChartGrid/ChartGrid';

/**
 * ChartArea - thin orchestrator that delegates to specialised hooks.
 *
 * Responsibilities limited to:
 *  1. Reading context / state
 *  2. Wiring hooks together
 *  3. Composing the render tree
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
  const { state, dispatch, startOperation, completeOperation, showOperationModal } =
    useVisualizationContext();
  const { discardLastAction } = useUndoRedo();
  const { dataSource } = useDataSource();
  const { activeSheet, updateActiveSheetPanelLayout } = useSheetContext();
  const renderingCoordinator = useRenderingCoordinator();
  const channels = useChannels();
  const loadingStore = useLoadingStore();

  // -- State destructuring -----------------------------------------------------
  const {
    xAxisFields,
    yAxisFields,
    queryResult,
    queryError,
    queryVersion,
    appliedFilterConfigurations,
    fieldOverrides,
    globalChartType,
    measureValuesSourceFields,
    measureGroup,
    independentDomains,
    optimizationSettings,
    showTableRows,
    tableColumnFields,
    overlays,
    chartTypeParams,
    disabledFilterIds,
    shownFilterIds,
    categoryTickStyles,
    axisLabelStyles,
    facetLabelStyles,
  } = state;

  // Chart-type-specific params (grouped in state.chartTypeParams) are unpacked
  // into flat locals here, which the rendering/cache boundaries below consume.
  const { variant: lineVariant, areaFillOpacity, colorMode: lineColorMode, seriesLabels: lineSeriesLabels } = chartTypeParams.line;
  const distributionVariant = chartTypeParams.distribution.variant;
  const { page: tablePage } = chartTypeParams.table;

  const {
    selectedTable,
    selectedDatabase,
    virtualTable,
    virtualColumns,
    sessionAppliedFilterConfigurations,
    sessionFilterFields,
  } = dataSource;

  const [autoCategoryTickStyles, setAutoCategoryTickStyles] = useState({
    xHeightPx: null as number | null,
    yWidthPx: null as number | null,
  });
  const [heatmapSizeToolbarState, setHeatmapSizeToolbarState] =
    useState<HeatmapSizeToolbarState | null>(null);

  // -- Derived values ----------------------------------------------------------
  const effectiveFilterConfigurations = useMemo(
    () => buildEffectiveFilterConfigurations({
      localConfigurations: appliedFilterConfigurations,
      sessionConfigurations: sessionAppliedFilterConfigurations,
      disabledFilterIds,
    }),
    [appliedFilterConfigurations, sessionAppliedFilterConfigurations, disabledFilterIds]
  );

  const stableEffectiveFilterConfigurationsRef = useRef(effectiveFilterConfigurations);
  const stableEffectiveFilterHashRef = useRef(filtersToHashKey(effectiveFilterConfigurations));
  const effectiveFilterHash = useMemo(
    () => filtersToHashKey(effectiveFilterConfigurations),
    [effectiveFilterConfigurations],
  );

  if (stableEffectiveFilterHashRef.current !== effectiveFilterHash) {
    stableEffectiveFilterHashRef.current = effectiveFilterHash;
    stableEffectiveFilterConfigurationsRef.current = effectiveFilterConfigurations;
  }

  const chartFilterConfigurations = stableEffectiveFilterConfigurationsRef.current;

  const fullscreenWrapperRef = useRef<HTMLDivElement>(null);
  const sheetId = activeSheet?.id;
  const isGanttChart = globalChartType === 'gantt';

  // Global user setting: rows per page for the table-presentation pager.
  // Persisted in localStorage so the choice survives reloads / sheet switches.
  const { pageSize: tablePageSize, setPageSize: setTablePageSize } = useTablePageSize();

  // -- Extracted hooks ---------------------------------------------------------
  const { additionalColorFields, additionalSizeFields, additionalLabelFields } =
    useAdditionalFields(fieldOverrides);

  useDataProcessing({ xAxisFields, yAxisFields, queryResult, globalChartType });

  // Table rows view: raw paginated data query (columns from the dedicated zone)
  const tableRowsData = useTableRowsQuery({
    enabled: showTableRows,
    selectedTable,
    selectedDatabase,
    tableColumnFields,
    measureGroupMembers: measureGroup.members,
    filterConfigurations: chartFilterConfigurations,
    virtualTable,
    virtualColumns,
  });

  const { queryDescription, optimizationHints, viewSpec, lastQueryDecision } = useQueryExecution({
    selectedTable,
    selectedDatabase,
    xAxisFields,
    yAxisFields,
    channels,
    filterConfigurations: chartFilterConfigurations,
    virtualTable,
    virtualColumns,
    additionalColorFields,
    additionalSizeFields,
    additionalLabelFields,
    optimizationSettings,
  });

  // Chart type actually rendered: user pick, or auto-default from the planner
  // axes (viewSpec.axes) so query and render share one field source.
  const plannedX = viewSpec?.axes?.x ?? xAxisFields;
  const plannedY = viewSpec?.axes?.y ?? yAxisFields;
  const effectiveChartType =
    globalChartType ?? detectDefaultUserChartType(
      plannedX,
      plannedY,
      channels.color.field || undefined,
    ) ?? null;
  // Whether the chart is rendered with the table presentation (Tableau-style
  // text/symbol grid). Routing the check through the registry means future
  // table-presentation chart types pick up the pager/cache-key behaviour
  // automatically.
  const isTableMode = isTablePresentation(effectiveChartType);

  useEffect(() => {
    setAutoCategoryTickStyles({ xHeightPx: null, yWidthPx: null });
  }, [queryVersion, xAxisFields, yAxisFields, globalChartType, distributionVariant]);

  const handleAutoCategoryTickMeasure = useCallback((sizes: { xHeightPx: number | null; yWidthPx: number | null }) => {
    setAutoCategoryTickStyles((prev) => {
      if (prev.xHeightPx === sizes.xHeightPx && prev.yWidthPx === sizes.yWidthPx) {
        return prev;
      }
      return sizes;
    });
  }, []);

  const { controller: viewportController, hasViewport } = useViewportController({
    xAxisFields,
    yAxisFields,
  });

  // Line series rebase (index to first visible = 100): chart-only view state,
  // never queried or persisted. The toggle shows only when a line cell exists.
  const [rebaseSeries, setRebaseSeries] = useState(false);
  const canRebaseSeries = useMemo(() => canRebaseLineSeries({
    xFields: plannedX,
    yFields: plannedY,
    globalChartType,
    colorField: channels.color.field,
    fieldOverrides,
    measureValuesSourceFields,
    distributionVariant,
  }), [plannedX, plannedY, globalChartType, channels.color.field, fieldOverrides, measureValuesSourceFields, distributionVariant]);

  const { grid, chartInfo, renderingError, facetLimitWarning, onFacetLimitProceed, onFacetLimitCancel } =
    useChartGeneration({
      xAxisFields,
      yAxisFields,
      channels,
      showTableRows,
      queryResult,
      startOperation,
      completeOperation,
      showOperationModal,
      independentDomains,
      fieldOverrides,
      globalChartType,
      lineVariant,
      areaFillOpacity,
      lineColorMode,
      lineSeriesLabels,
      distributionVariant,
      tablePage,
      tablePageSize: isTableMode ? tablePageSize : undefined,
      measureValuesSourceFields,
      viewportController,
      rebaseSeries,
      overlays,
      densityParams: chartTypeParams?.density,
      viewSpec,
      xAxisTickHeightPx: categoryTickStyles.xHeightPx ?? autoCategoryTickStyles.xHeightPx,
      yAxisTickWidthPx: categoryTickStyles.yWidthPx ?? autoCategoryTickStyles.yWidthPx,
    });

  useEffect(() => {
    if (axisDropFieldIdsRef) {
      axisDropFieldIdsRef.current = null;
    }
  }, [grid, axisDropFieldIdsRef]);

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

  const {
    handleLegendFilterAction,
    handleShapeLegendFilterAction,
    handleLineStyleLegendFilterAction,
    gridWithTooltipAction,
  } = useFilterActions({ grid, virtualColumns });
  const storedCellSizes = activeSheet?.panelLayout?.cellSizes;
  const cellSizeStore = useMemo(
    () => ({
      value: storedCellSizes,
      onChange: (cellSizes: SheetCellSizes | undefined) => updateActiveSheetPanelLayout({ cellSizes }),
    }),
    [storedCellSizes, updateActiveSheetPanelLayout],
  );
  const cellSizeOverrides = useCellSizeOverrides(gridWithTooltipAction, cellSizeStore);

  const handleHeatmapSizeToolbarChange = useCallback((toolbarState: HeatmapSizeToolbarState | null) => {
    setHeatmapSizeToolbarState(toolbarState);
  }, []);

  const { handleTableCellFilterAction } = useTableRowsFilterActions();

  const {
    handleBrushEnd,
    handleZoomOut: handleFilterZoomOut,
    handleZoomReset: handleFilterZoomReset,
    hasActiveZoomFilters: hasActiveFilterZoom,
  } = useBrushZoom({
    dispatch,
    onClearViewport: viewportController.clear,
    filterFields: state.filterFields,
    appliedFilterConfigurations,
    filterMetadata: state.filterMetadata,
  });

  // Zoom out / reset cover both zoom mechanisms: the pan/zoom viewport is
  // dropped first, then brush zoom filters are widened or removed.
  const hasActiveZoomFilters = hasActiveFilterZoom || hasViewport;
  const handleZoomOut = useCallback(() => {
    viewportController.clear();
    handleFilterZoomOut();
  }, [viewportController, handleFilterZoomOut]);
  const handleZoomReset = useCallback(() => {
    viewportController.clear();
    handleFilterZoomReset();
  }, [viewportController, handleFilterZoomReset]);

  // Read when a batch settles rather than subscribed: a subscription would
  // re-render ChartArea on every rendering start/complete.
  const isRenderingActive = useCallback(
    () => loadingStore.getState().isLoadingRendering,
    [loadingStore],
  );
  const { handlePlotRenderComplete } = useRenderingTracking({
    grid,
    showTableRows,
    renderingCoordinator,
    completeOperation,
    isRenderingActive,
  });

  // Per-sheet panel layout. ChartArea is remounted on sheet switch (its provider
  // is keyed by sheet id), so these initial reads reflect the sheet we switch into.
  const [initialDebugHeight] = useState(
    () => activeSheet?.panelLayout?.debugHeight ?? DEFAULT_DEBUG_HEIGHT_PX,
  );
  const [initialLegendWidth] = useState(
    () => activeSheet?.panelLayout?.legendWidth ?? DEFAULT_LEGEND_WIDTH_PX,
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
      updateActiveSheetPanelLayout({ legendWidth: rounded });
    }
  }, [updateActiveSheetPanelLayout]);
  const persistDebugHeight = useCallback((height: number) => {
    const rounded = Math.round(height);
    if (rounded > 0 && rounded !== lastDebugHeightRef.current) {
      lastDebugHeightRef.current = rounded;
      updateActiveSheetPanelLayout({ debugHeight: rounded });
    }
  }, [updateActiveSheetPanelLayout]);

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
    onZoomOut: handleZoomOut,
    onZoomReset: handleZoomReset,
    hasActiveZoomFilters,
    canRebaseSeries,
    rebaseSeries,
    onToggleRebaseSeries: setRebaseSeries,
    tableRowsData,
    sidePanelsVisible,
    onToggleSidePanels,
  });

  // -- Series highlight (legend click → dim non-matching marks) ----------------
  const [highlightedCategoryValues, setHighlightedCategoryValues] = useState<any[] | null>(null);
  const clearLegendSelectionRef = useRef<(() => void) | null>(null);
  const colorColumnName = channels.color.field ? getResultColumnName(channels.color.field) : null;

  const clearSeriesHighlight = useCallback(() => {
    setHighlightedCategoryValues(null);
    clearLegendSelectionRef.current?.();
  }, []);

  // Reset highlight when the color field changes to avoid stale state
  useEffect(() => {
    clearSeriesHighlight();
  }, [channels.color.field, clearSeriesHighlight]);

  useSeriesHighlight(fullscreenWrapperRef, highlightedCategoryValues, colorColumnName, clearSeriesHighlight);

  useEffect(() => {
    if (globalChartType !== 'heatmap' || showTableRows) {
      setHeatmapSizeToolbarState(null);
    }
  }, [globalChartType, showTableRows]);

  // -- Table-refactor pager wiring --------------------------------------------
  // Reset the per-sheet page index to 0 whenever the underlying row-tuple set
  // is invalidated (axis/filter/dim changes). Cheap and avoids stale page
  // indices that point past the new totalRowTuples.
  useEffect(() => {
    if (!isTableMode) return;
    if (tablePage === 0) return;
    dispatch({ type: 'SET_TABLE_PAGE', payload: 0 });
    // We intentionally only react to inputs that change the row-tuple set.
    // REASON: dispatch and tablePage omitted on purpose — including tablePage would create an infinite reset loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isTableMode,
    xAxisFields,
    yAxisFields,
    effectiveFilterConfigurations,
    chartFilterConfigurations,
    selectedTable,
    selectedDatabase,
    virtualTable,
    virtualColumns,
    tablePageSize,
    dispatch,
  ]);

  const handleTablePageChange = useCallback(
    (page: number) => {
      dispatch({ type: 'SET_TABLE_PAGE', payload: page });
    },
    [dispatch],
  );

  const handleTablePageSizeChange = useCallback(
    (size: number) => {
      setTablePageSize(size);
      dispatch({ type: 'SET_TABLE_PAGE', payload: 0 });
    },
    [setTablePageSize, dispatch],
  );

  // Selected as false outside table mode so loading transitions don't
  // re-render ChartArea for charts that have no pager.
  const tablePagerLoading = useLoadingState(
    (s) => isTableMode && (s.isLoadingQuery || s.isLoadingRendering),
  );
  const tableRefactorPagerData = useMemo(() => {
    if (!isTableMode) return undefined;
    const pagination = grid?.pagination;
    return {
      page: pagination?.page ?? tablePage ?? 0,
      pageSize: pagination?.pageSize ?? tablePageSize,
      totalRowTuples: pagination?.totalRowTuples ?? 0,
      onPageChange: handleTablePageChange,
      onPageSizeChange: handleTablePageSizeChange,
      loading: tablePagerLoading,
    };
  }, [
    isTableMode,
    grid,
    tablePage,
    tablePageSize,
    handleTablePageChange,
    handleTablePageSizeChange,
    tablePagerLoading,
  ]);

  // -- Sheet cache -------------------------------------------------------------
  const cacheConfig = useMemo(
    () => createChartAffectingConfig({
      xAxisFields,
      yAxisFields,
      appliedFilterConfigurations: chartFilterConfigurations,
      ...encodingFieldsFromChannels(channels),
      labelFields: channels.label.fields,
      tooltipFields: channels.tooltip.fields,
      measureGroup,
      colorScheme: channels.color.scheme,
      colorBias: channels.color.bias,
      colorReversed: channels.color.reversed,
      manualColor: channels.color.manual,
      manualShape: channels.shape.manual,
      sizeRange: channels.size.range,
      manualSize: channels.size.manual,
      bandThicknessScale: channels.size.bandThicknessScale,
      fieldOverrides,
      globalChartType,
      lineVariant,
      areaFillOpacity,
      lineColorMode,
      lineSeriesLabels,
      distributionVariant,
      tablePage: isTableMode ? tablePage : undefined,
      tablePageSize: isTableMode ? tablePageSize : undefined,
      independentDomains,
      labelsEnabled: channels.label.enabled,
      labelSamplingStrategy: channels.label.samplingStrategy,
      labelSamplingThreshold: channels.label.samplingThreshold,
      labelSampleEvery: channels.label.sampleEvery,
    }),
    [
      xAxisFields, yAxisFields, chartFilterConfigurations, channels,
      measureGroup, fieldOverrides, globalChartType, lineVariant, areaFillOpacity, lineColorMode, lineSeriesLabels, distributionVariant,
      isTableMode, tablePage, tablePageSize,
      independentDomains,
    ],
  );

  const gridRef = useRef(gridWithTooltipAction);
  gridRef.current = gridWithTooltipAction;

  useSheetCacheSave(
    sheetId,
    useCallback(() => ({ queryResult, chartGrid: gridRef.current, config: cacheConfig }), [queryResult, cacheConfig]),
  );

  // -- Debug / legend flags ----------------------------------------------------
  const debugData = {
    queryDescription,
    queryResult,
    queryError,
    grid,
    chartInfo,
    renderingError,
    optimizationHints,
    viewSpec,
    lastQueryDecision,
  };

  // The raw-rows table encodes nothing, so a colour/shape channel left over
  // from the chart view has no marks to explain there — the stack would just
  // take width off the grid.
  const showColorLegend = Boolean(channels.color.field && queryResult?.rows?.length) && !showTableRows;
  const showBackgroundLegend =
    Boolean(channels.facetBackground.field && queryResult?.rows?.length) && !showTableRows;
  const showShapeLegend = Boolean(channels.shape.field && queryResult?.rows?.length) && !showTableRows;
  const showLineStyleLegend = Boolean(channels.lineStyle.field && queryResult?.rows?.length) && !showTableRows;
  const showLegend = showColorLegend || showBackgroundLegend || showShapeLegend || showLineStyleLegend;

  // Shown filters share the legend column. Unlike the legends they stay in the
  // raw-rows table and on an empty result: a filter that excludes everything
  // has to remain reachable to be undone.
  const hasShownFilters = useMemo(() => {
    if (!shownFilterIds?.length) return false;
    const shown = new Set(shownFilterIds);
    return [...state.filterFields, ...sessionFilterFields].some((field) => shown.has(field.id));
  }, [shownFilterIds, state.filterFields, sessionFilterFields]);
  const showSidePanel = showLegend || hasShownFilters;

  // Grouped prop bags forwarded to ChartRenderer (and on to ChartGrid). Memoized
  // so ChartRenderer's React.memo isn't defeated by fresh object identities.
  const ganttProps = useMemo<ChartGridGanttProps>(() => ({ isGanttChart }), [isGanttChart]);
  const viewportProps = useMemo<ChartGridViewportProps>(
    () => ({ controller: viewportController, independentDomains }),
    [viewportController, independentDomains],
  );
  const brushProps = useMemo<ChartGridBrushProps>(
    () => ({ onBrushEnd: handleBrushEnd }),
    [handleBrushEnd],
  );
  const labelStylesProps = useMemo<ChartGridLabelStyles>(
    () => ({ axisLabelStyles, facetLabelStyles, categoryTickStyles }),
    [axisLabelStyles, facetLabelStyles, categoryTickStyles],
  );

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
                      <ChartRenderer
                        grid={gridWithTooltipAction}
                        cellSizeOverrides={cellSizeOverrides}
                        onAutoCategoryTickMeasure={handleAutoCategoryTickMeasure}
                        queryResult={queryResult}
                        xAxisFields={xAxisFields}
                        yAxisFields={yAxisFields}
                        onPlotRenderComplete={handlePlotRenderComplete}
                        gantt={ganttProps}
                        viewport={viewportProps}
                        brush={brushProps}
                        showTableRows={showTableRows}
                        tableRowsData={showTableRows ? tableRowsData : undefined}
                        onTableCellFilterAction={handleTableCellFilterAction}
                        tableRefactorPagerData={tableRefactorPagerData}
                        onHeatmapSizeToolbarChange={handleHeatmapSizeToolbarChange}
                        labelStyles={labelStylesProps}
                        globalChartType={globalChartType}
                      />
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
                        {showColorLegend && (
                          <LegendPanel
                            colorField={channels.color.field}
                            queryResult={queryResult}
                            colorScheme={channels.color.scheme}
                            colorBias={channels.color.bias}
                            colorReversed={channels.color.reversed}
                            onFilterAction={
                              channels.color.field?.flavour === 'discrete' ? handleLegendFilterAction : undefined
                            }
                            onHighlightChange={
                              channels.color.field?.flavour === 'discrete' ? setHighlightedCategoryValues : undefined
                            }
                            clearSelectionRef={clearLegendSelectionRef}
                          />
                        )}
                        {showBackgroundLegend && (
                          <BackgroundLegendPanel
                            backgroundField={channels.facetBackground.field}
                            queryResult={queryResult}
                            colorScheme={channels.facetBackground.scheme}
                            opacity={channels.facetBackground.opacity}
                          />
                        )}
                        {showShapeLegend && (
                          <ShapeLegendPanel
                            shapeField={channels.shape.field}
                            queryResult={queryResult}
                            onFilterAction={handleShapeLegendFilterAction}
                          />
                        )}
                        {showLineStyleLegend && (
                          <LineStyleLegendPanel
                            lineStyleField={channels.lineStyle.field}
                            queryResult={queryResult}
                            onFilterAction={handleLineStyleLegendFilterAction}
                          />
                        )}
                      </LegendStack>
                    </Panel>
                  )}
                </PanelGroup>
              </div>

              <ChartControls {...chartControlsProps} />

              {globalChartType === 'heatmap' && !showTableRows && (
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
        open={facetLimitWarning !== null}
        validationResult={facetLimitWarning}
        onProceed={onFacetLimitProceed}
        onCancel={handleRenderCostCancel}
      />
    </div>
  );
};

export default ChartArea;
