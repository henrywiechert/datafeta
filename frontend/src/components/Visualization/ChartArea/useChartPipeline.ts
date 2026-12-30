// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useRef, useCallback, useMemo, useState, useEffect } from 'react';
import { useVisualizationContext, useChannels, useLoadingState, useLoadingStore } from '../../../contexts/VisualizationContext';
import { useDataSource } from '../../../contexts/DataSourceContext';
import { useBoundSheet } from '../../../hooks/useBoundSheet';
import { useRenderingCoordinator } from '../../../hooks/useRenderingCoordinator';
import { useColorValueDomain } from '../../../hooks/useColorValueDomain';
import { useRecordUndoPoint } from '../../../hooks/useRecordUndoPoint';
import { categoryValueKey } from '../../../observable-plot-generator/utils/categoryColors';
import { useSheetCacheSave } from '../../../hooks/useSheetCacheCoordinator';
import {
  useChartGeneration,
  useQueryExecution,
  useDataProcessing,
  useTableRowsQuery,
} from './hooks';
import { useAdditionalFields } from './hooks/useAdditionalFields';
import { withoutEmptyRows } from './utils/dataValidation';
import { useResultPairedViewSpec } from './hooks/useResultPairedViewSpec';
import { useTablePageSize } from '../../../hooks/useTablePageSize';
import { useViewportController } from './hooks/useViewportController';
import { useMapRegionLayer } from './hooks/useMapRegionLayer';
import { useEventLayer } from './hooks/useEventLayer';
import { mapRegionKey } from '../../../viewPlanner/mapBinning';
import { pickMapAxisFields } from '../../../utils/mapUtils';
import { binWidthOf } from '../../../utils/binningUtils';
import { planEventLayer } from '../../../viewPlanner/eventLayer';
import { useFilterActions } from './hooks/useFilterActions';
import { useTableRowsFilterActions } from './hooks/useTableRowsFilterActions';
import { useBrushZoom } from './hooks/useBrushZoom';
import { useRenderingTracking } from './hooks/useRenderingTracking';
import { useSeriesHighlight } from './hooks/useSeriesHighlight';
import { getResultColumnName } from '../../../utils/fieldUtils';
import { createChartAffectingConfig } from '../../../utils/queryAffectingConfig';
import type { CategoryAxisActions } from '../../../utils/categoryAxisActions';
import type { Field } from '../../../types';
import { useCategoryOrderActions } from './hooks/useCategoryOrderActions';
import { encodingFieldsFromChannels } from '../../../utils/encodingFields';
import { filtersToHashKey } from '../../../utils/sheetConfigHash';
import { buildEffectiveFilterConfigurations } from '../../../utils/effectiveFilters';
import { countsRows } from '../../../observable-plot-generator/overlays/types';
import { isTablePresentation } from '../../../observable-plot-generator/chartTypes/chartTypePresentation';
import { backgroundCellRows } from '../../../observable-plot-generator/chartTypes/tableGrid';
import { detectDefaultUserChartType } from '../../../observable-plot-generator/helpers/chartTypeResolver';
import { stacksLineSeries } from '../../../utils/lineColorEncoding';
import { canShowShares } from '../../../utils/stackShare';
import { canRebaseLineSeries } from '../../../observable-plot-generator/chartTypes/lineChart/seriesRebase';
import { getSizeLegendGlyph } from '../../../observable-plot-generator/utils/sizeUtils';
import { HeatmapSizeToolbarState } from '../ChartGrid/hooks/useHeatmapSizeToolbar';
import type {
  ChartGridGanttProps,
  ChartGridViewportProps,
  ChartGridBrushProps,
  ChartGridLabelStyles,
} from '../ChartGrid/ChartGrid';

/**
 * Everything a sheet's chart needs to query, generate and interact, without
 * the editor's chrome: the props for `ChartRenderer` (minus the editor's
 * cell-size overrides), the legend data, the toolbar inputs (heatmap cell size
 * included), the facet-limit warning and the debug data.
 *
 * All context reads sit at the top of the hook. `containerRef` is the element
 * whose marks series highlight dims.
 */
export function useChartPipeline(
  containerRef: React.RefObject<HTMLDivElement>,
) {
  // -- Contexts ----------------------------------------------------------------
  const { state, dispatch, startOperation, completeOperation, showOperationModal } =
    useVisualizationContext();
  const { dataSource } = useDataSource();
  const { sheetId } = useBoundSheet();
  const renderingCoordinator = useRenderingCoordinator();
  const sheetChannels = useChannels();
  // All values of a discrete color field give each value a fixed palette slot.
  const colorValueDomain = useColorValueDomain(state.categoryColorOrder === 'stable' ? sheetChannels.color.field : null);
  const channels = useMemo(() => {
    const categories = sheetChannels.color.categories;
    if (!categories || !colorValueDomain) return sheetChannels;
    return {
      ...sheetChannels,
      color: { ...sheetChannels.color, categories: { ...categories, allValues: colorValueDomain } },
    };
  }, [sheetChannels, colorValueDomain]);
  const loadingStore = useLoadingStore();
  // Global user setting: rows per page for the table-presentation pager.
  // Persisted in localStorage so the choice survives reloads / sheet switches.
  const { pageSize: tablePageSize, setPageSize: setTablePageSize } = useTablePageSize();

  // -- State destructuring -----------------------------------------------------
  const {
    xAxisFields,
    yAxisFields,
    queryResult,
    queryError,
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
    valueAxisStart,
    categoryOrders,
    disabledFilterIds,
    categoryTickStyles,
    axisLabelStyles,
    facetLabelStyles,
  } = state;

  // Chart-type-specific params (grouped in state.chartTypeParams) are unpacked
  // into flat locals here, which the rendering/cache boundaries below consume.
  const { variant: lineVariant, areaFillOpacity, colorMode: lineColorMode, seriesLabels: lineSeriesLabels } = chartTypeParams.line;
  const { percent: stackPercent } = chartTypeParams.stack;
  const distributionVariant = chartTypeParams.distribution.variant;
  const { page: tablePage } = chartTypeParams.table;

  const {
    selectedTable,
    selectedDatabase,
    virtualTable,
    virtualColumns,
    sessionAppliedFilterConfigurations,
  } = dataSource;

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

  const isGanttChart = globalChartType === 'gantt';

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

  // Created before the query: a zoomed-in binned map queries finer bins for its view.
  const { controller: viewportController, hasViewport } = useViewportController({
    xAxisFields,
    yAxisFields,
    globalChartType,
  });

  const { queryDescription, optimizationHints, viewSpec, overlaysNeedAllRows } = useQueryExecution({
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
    viewportController,
  });

  // A map with points and a Regions field fills the regions from a query of their own.
  const mapRegionLayer = useMapRegionLayer({
    layer: viewSpec?.mapRegionLayer,
    selectedTable,
    selectedDatabase,
    filterConfigurations: chartFilterConfigurations,
    virtualTable,
    virtualColumns,
  });

  // Until all rows arrive, an overlay that needs them would show wrong numbers.
  const waitsForAllRows = overlaysNeedAllRows && !queryResult?.keepsDuplicateRows;
  const drawnOverlays = useMemo(
    () => (waitsForAllRows ? overlays.filter((overlay) => !countsRows(overlay)) : overlays),
    [waitsForAllRows, overlays],
  );

  // Chart type actually rendered: user pick, or auto-default from the planner
  // axes (viewSpec.axes) so query and render share one field source.
  const plannedX = viewSpec?.axes?.x ?? xAxisFields;
  const plannedY = viewSpec?.axes?.y ?? yAxisFields;

  // Events on the continuous axis come from a query of their own; the main
  // query does not change with them.
  const eventLayerSpec = useMemo(
    () => planEventLayer(channels.event.field, { x: plannedX, y: plannedY }),
    [channels.event.field, plannedX, plannedY],
  );
  const eventLayerRows = useEventLayer({
    layer: eventLayerSpec,
    selectedTable,
    selectedDatabase,
    filterConfigurations: chartFilterConfigurations,
    virtualTable,
    virtualColumns,
  });
  const eventLayer = useMemo(
    () => (eventLayerSpec && eventLayerRows
      ? { spec: eventLayerSpec, params: channels.event.params, rows: eventLayerRows }
      : null),
    [eventLayerSpec, eventLayerRows, channels.event.params],
  );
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
  // A row without any value is content in a table; a chart and its legends
  // would only get a NULL facet, category or legend entry from it.
  const chartQueryResult = useMemo(
    () => (isTableMode ? queryResult : withoutEmptyRows(queryResult)),
    [isTableMode, queryResult],
  );

  // Line series rebase (index to first visible = 100): chart-only view state,
  // never queried or persisted. The toggle shows only when a line cell exists.
  const [rebaseSeries, setRebaseSeries] = useState(false);
  const stacksSeries = globalChartType === 'line' && stacksLineSeries({
    lineVariant,
    colorField: channels.color.field,
    lineColorMode,
    lineStyleField: channels.lineStyle.field,
  });
  const canRebaseSeries = useMemo(() => !stacksSeries && canRebaseLineSeries({
    xFields: plannedX,
    yFields: plannedY,
    globalChartType,
    colorField: channels.color.field,
    lineStyleField: channels.lineStyle.field,
    fieldOverrides,
    measureValuesSourceFields,
    distributionVariant,
  }), [stacksSeries, plannedX, plannedY, globalChartType, channels.color.field, channels.lineStyle.field, fieldOverrides, measureValuesSourceFields, distributionVariant]);

  // A filter change moves the view spec before the re-query returns; keep
  // drawing the old result with its own spec until the new result arrives.
  // A zoomed-in map's region and bin width count as filters here: its old rows
  // are drawn with the old width until the re-query returns.
  const chartViewSpec = useResultPairedViewSpec(
    viewSpec,
    queryResult,
    effectiveFilterHash + mapRegionKey(viewSpec?.mapBinning ?? viewSpec?.mapPoints),
  );

  const { grid, chartInfo, renderingError, facetLimitWarning, onFacetLimitProceed, onFacetLimitCancel } =
    useChartGeneration({
      xAxisFields,
      yAxisFields,
      channels,
      showTableRows,
      queryResult: chartQueryResult,
      startOperation,
      completeOperation,
      showOperationModal,
      independentDomains,
      fieldOverrides,
      globalChartType,
      lineVariant,
      stackPercent,
      areaFillOpacity,
      lineColorMode,
      lineSeriesLabels,
      distributionVariant,
      tablePage,
      tablePageSize: isTableMode ? tablePageSize : undefined,
      measureValuesSourceFields,
      viewportController,
      rebaseSeries,
      overlays: drawnOverlays,
      densityParams: chartTypeParams?.density,
      mapParams: chartTypeParams?.map,
      viewSpec: chartViewSpec,
      xAxisTickHeightPx: categoryTickStyles.xHeightPx,
      yAxisTickWidthPx: categoryTickStyles.yWidthPx,
      virtualColumns,
      mapRegionLayer,
      eventLayer,
      valueAxisStart,
      categoryOrders,
    });

  const {
    handleLegendFilterAction,
    handleShapeLegendFilterAction,
    handleLineStyleLegendFilterAction,
    handleSizeLegendFilterAction,
    categoryFilterActions,
    gridWithTooltipAction,
  } = useFilterActions({ grid, virtualColumns });
  const categoryOrderActions = useCategoryOrderActions();
  const categoryAxisActions = useMemo<CategoryAxisActions>(
    () => ({ ...categoryFilterActions, ...categoryOrderActions }),
    [categoryFilterActions, categoryOrderActions],
  );

  const handleHeatmapSizeToolbarChange = useCallback((toolbarState: HeatmapSizeToolbarState | null) => {
    setHeatmapSizeToolbarState(toolbarState);
  }, []);

  const { handleTableCellFilterAction } = useTableRowsFilterActions();

  const handleViewportBrushZoom = useCallback((column: string, range: { min: number; max: number }) => {
    viewportController.set({ [column]: range });
    viewportController.flush();
  }, [viewportController]);

  const mapFields = useMemo(() => {
    const picked = globalChartType === 'map' ? pickMapAxisFields(xAxisFields, yAxisFields, virtualColumns) : null;
    return picked && {
      ...picked,
      lonBinWidth: binWidthOf(picked.lonField, virtualColumns),
      latBinWidth: binWidthOf(picked.latField, virtualColumns),
    };
  }, [globalChartType, xAxisFields, yAxisFields, virtualColumns]);
  /** A measure's own chart type (Field Overrides) wins over the sheet's. */
  const drawsBars = useCallback(
    (measure: Field) => (fieldOverrides[measure.id]?.chartType ?? effectiveChartType) === 'bar',
    [fieldOverrides, effectiveChartType],
  );
  const {
    handleBrushEnd,
    handleRectangleEnd,
    handleMapRectangle,
    handleZoomOut: handleFilterZoomOut,
    handleZoomReset: handleFilterZoomReset,
    hasActiveZoomFilters: hasActiveFilterZoom,
  } = useBrushZoom({
    dispatch,
    drawsBars,
    onClearViewport: viewportController.clear,
    onZoomViewport: handleViewportBrushZoom,
    mapFields,
    valueAxisIsStacked: canShowShares({
      chartType: globalChartType ?? detectDefaultUserChartType(plannedX, plannedY, channels.color.field),
      lineVariant,
      colorField: channels.color.field,
      lineColorMode,
      lineStyleField: channels.lineStyle.field,
    }),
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
  // re-render the chart on every rendering start/complete.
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

  useSeriesHighlight(containerRef, highlightedCategoryValues, colorColumnName, clearSeriesHighlight);

  // -- Manual colors of color values (legend "Color…") -------------------------
  const recordUndoPoint = useRecordUndoPoint();
  const colorCategoriesKey = channels.color.categories?.fieldKey;
  const handleCategoryColorChange = useCallback((values: any[], color: string | null) => {
    if (!colorCategoriesKey || values.length === 0) return;
    recordUndoPoint();
    dispatch({
      type: 'SET_CATEGORY_COLORS',
      payload: {
        fieldKey: colorCategoriesKey,
        colors: Object.fromEntries(values.map((value) => [categoryValueKey(value), color])),
      },
    });
  }, [colorCategoriesKey, recordUndoPoint, dispatch]);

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
  // re-render the chart for charts that have no pager.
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
      colorCategories: channels.color.categories,
      manualShape: channels.shape.manual,
      sizeRange: channels.size.range,
      manualSize: channels.size.manual,
      bandThicknessScale: channels.size.bandThicknessScale,
      fieldOverrides,
      globalChartType,
      lineVariant,
      stackPercent,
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
      eventField: channels.event.field,
      eventLayerParams: channels.event.params,
      valueAxisStart,
      categoryOrders,
    }),
    [
      xAxisFields, yAxisFields, chartFilterConfigurations, channels,
      measureGroup, fieldOverrides, globalChartType, lineVariant, stackPercent, areaFillOpacity, lineColorMode, lineSeriesLabels, distributionVariant,
      isTableMode, tablePage, tablePageSize,
      independentDomains, valueAxisStart, categoryOrders,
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
  };

  // The raw-rows table encodes nothing, so a colour/shape channel left over
  // from the chart view has no marks to explain there — the stack would just
  // take width off the grid.
  // A map's region fills come from their own query: their legend reads those rows.
  const regionFillQueryResult = useMemo(
    () => (mapRegionLayer?.status === 'ready'
      ? { columns: [], rows: mapRegionLayer.rows, row_count: mapRegionLayer.rows.length }
      : null),
    [mapRegionLayer],
  );
  // A measure on Background fills the cells of a table: its legend spans the cells' values.
  const backgroundCellResult = useMemo(() => {
    const field = channels.facetBackground.field;
    if (!field || field.flavour !== 'continuous' || !isTableMode || !chartQueryResult?.rows) return null;
    const rows = backgroundCellRows(chartQueryResult.rows, plannedX, plannedY, field);
    return { columns: [], rows, row_count: rows.length };
  }, [channels.facetBackground.field, isTableMode, chartQueryResult, plannedX, plannedY]);
  const showColorLegend = Boolean(channels.color.field && queryResult?.rows?.length) && !showTableRows;
  const showRegionFillLegend =
    Boolean(channels.regionFill.field && regionFillQueryResult?.rows.length) && !showTableRows;
  const showBackgroundLegend =
    Boolean(channels.facetBackground.field && queryResult?.rows?.length) && !showTableRows;
  const showShapeLegend = Boolean(channels.shape.field && queryResult?.rows?.length) && !showTableRows;
  const showLineStyleLegend = Boolean(channels.lineStyle.field && queryResult?.rows?.length) && !showTableRows;
  const sizeLegendGlyph = getSizeLegendGlyph(effectiveChartType);
  const showSizeLegend =
    Boolean(channels.size.field && sizeLegendGlyph && queryResult?.rows?.length) && !showTableRows;
  const showLegend =
    showColorLegend || showRegionFillLegend || showBackgroundLegend || showShapeLegend || showLineStyleLegend || showSizeLegend;

  // Grouped prop bags forwarded to ChartRenderer (and on to ChartGrid). Memoized
  // so ChartRenderer's React.memo isn't defeated by fresh object identities.
  const ganttProps = useMemo<ChartGridGanttProps>(() => ({ isGanttChart }), [isGanttChart]);
  const viewportProps = useMemo<ChartGridViewportProps>(
    () => ({ controller: viewportController, independentDomains }),
    [viewportController, independentDomains],
  );
  const brushProps = useMemo<ChartGridBrushProps>(
    () => ({
      disabled: globalChartType === 'map' && !mapFields,
      onBrushEnd: handleBrushEnd,
      onRectangle: effectiveChartType === 'scatter' ? handleRectangleEnd : undefined,
      onMapRectangle: mapFields ? handleMapRectangle : undefined,
    }),
    [handleBrushEnd, handleRectangleEnd, handleMapRectangle, globalChartType, effectiveChartType, mapFields],
  );
  const labelStylesProps = useMemo<ChartGridLabelStyles>(
    () => ({ axisLabelStyles, facetLabelStyles, categoryTickStyles }),
    [axisLabelStyles, facetLabelStyles, categoryTickStyles],
  );

  return {
    /** The generated grid, before the tooltip filter action is attached. */
    grid,
    /** For charts whose axes can be edited (not on dashboards). */
    categoryAxisActions,
    renderer: {
      grid: gridWithTooltipAction,
      renderingError,
      queryResult,
      xAxisFields,
      yAxisFields,
      onPlotRenderComplete: handlePlotRenderComplete,
      gantt: ganttProps,
      viewport: viewportProps,
      brush: brushProps,
      showTableRows,
      tableRowsData: showTableRows ? tableRowsData : undefined,
      onTableCellFilterAction: handleTableCellFilterAction,
      tableRefactorPagerData,
      onHeatmapSizeToolbarChange: handleHeatmapSizeToolbarChange,
      labelStyles: labelStylesProps,
      globalChartType,
    },
    showLegend,
    legends: {
      channels,
      queryResult: chartQueryResult,
      regionFillQueryResult,
      backgroundCellResult,
      showColorLegend,
      showRegionFillLegend,
      showBackgroundLegend,
      showShapeLegend,
      showLineStyleLegend,
      showSizeLegend,
      sizeLegendGlyph,
      onColorFilterAction: handleLegendFilterAction,
      onCategoryColorChange: handleCategoryColorChange,
      onShapeFilterAction: handleShapeLegendFilterAction,
      onLineStyleFilterAction: handleLineStyleLegendFilterAction,
      onSizeFilterAction: handleSizeLegendFilterAction,
      onHighlightChange: setHighlightedCategoryValues,
      clearSelectionRef: clearLegendSelectionRef,
    },
    toolbar: {
      onZoomOut: handleZoomOut,
      onZoomReset: handleZoomReset,
      hasActiveZoomFilters,
      canRebaseSeries,
      rebaseSeries,
      onToggleRebaseSeries: setRebaseSeries,
      heatmapSize: globalChartType === 'heatmap' && !showTableRows ? heatmapSizeToolbarState : null,
      tableRowsData,
    },
    facetLimit: {
      warning: facetLimitWarning,
      onProceed: onFacetLimitProceed,
      onCancel: onFacetLimitCancel,
    },
    debugData,
  };
}
