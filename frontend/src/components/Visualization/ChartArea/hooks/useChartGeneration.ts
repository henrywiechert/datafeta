// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useState, useEffect, useRef } from 'react';
import { generatePlot } from '../../../../observable-plot-generator/observablePlotGenerator';
import { ChartGenerationContext } from '../../../../observable-plot-generator/types';
import type { ViewportController } from '../../ChartGrid/viewport/viewportController';
import { sameChartViewport } from '../../../../observable-plot-generator/viewport/chartViewport';
import { GridResultModel } from '../../../../observable-plot-generator/gridModel';
import { OverlayConfig } from '../../../../observable-plot-generator/overlays/types';
import { Field, FieldOverrideState, UserChartType, Channels, DistributionVariant, LineVariant, DensityParams, MapChartParams, VirtualColumnDefinition } from '../../../../types';
import { computeOverrideTargets } from '../../../../observable-plot-generator/utils/fieldOverrides';
import { detectDefaultUserChartType } from '../../../../observable-plot-generator/helpers/chartTypeResolver';
import { logOperationTiming } from '../utils';
import { planFacets } from '../../../../observable-plot-generator/faceting/facetPlanner';
import { planMapFacets } from '../../../../observable-plot-generator/chartTypes/mapChart';
import { validateRenderCost, isWithinAcceptedRenderCost, RenderCostValidation } from '../../../../observable-plot-generator/faceting/renderCostValidation';
import { isTablePresentation } from '../../../../observable-plot-generator/chartTypes/chartTypePresentation';
import { useFieldAliasLookup } from '../../../../hooks/useFieldDisplayName';
import { getResultColumnName } from '../../../../utils/fieldUtils';
import { ViewSpec } from '../../../../viewPlanner';
import { devLog } from '../../../../utils/devLog';
import { LOADING_CONFIG } from '../../../../config/loadingConfig';

/**
 * Debounce for viewport-triggered regeneration (ms). Gestures are already
 * coalesced by the ViewportController (committed once a gesture pauses) and
 * previewed live, so this only merges commits landing in the same frame.
 */
const ZOOM_REGEN_DEBOUNCE_MS = 16;

/**
 * Resolves once the current DOM has been painted (start of the frame after
 * next). Falls back to a timer because rAF is paused in background tabs.
 */
const waitForPaint = () =>
  Promise.race([
    new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    new Promise<void>((resolve) => setTimeout(resolve, 250)),
  ]);

/**
 * Whether the rows lack the column of a discrete dimension on an axis, as they do from the moment
 * the field is dropped until its query returns. Its facets and categories would read "undefined".
 */
function lacksAxisDimension(queryResult: any, axisFields: Field[]): boolean {
  const row = queryResult.rows?.[0];
  return row !== undefined && axisFields.some(
    (field) => field.type === 'dimension' && field.flavour === 'discrete' && row[getResultColumnName(field)] === undefined,
  );
}

interface UseChartGenerationProps {
  xAxisFields: any[];
  yAxisFields: any[];
  channels: Channels;
  showTableRows?: boolean;
  queryResult: any; // Add queryResult here
  startOperation: (operationType: 'query' | 'rendering' | 'metadata', canCancel?: boolean) => void;
  completeOperation: (operationType: 'query' | 'rendering' | 'metadata') => void;
  showOperationModal: (operationType: 'query' | 'rendering' | 'metadata', canCancel?: boolean) => void;
  fieldOverrides?: Record<string, FieldOverrideState>;
  globalChartType?: UserChartType | null;
  lineVariant?: LineVariant;
  stackPercent?: boolean;
  areaFillOpacity?: number;
  lineColorMode?: import('../../../../types').LineColorMode;
  lineSeriesLabels?: import('../../../../types').LineSeriesLabelMode;
  distributionVariant?: DistributionVariant;
  /** 0-based page index for the 'table-refactor' chart type pager. */
  tablePage?: number;
  /** Rows-per-page (global user setting) for the 'table-refactor' chart type. */
  tablePageSize?: number;
  measureValuesSourceFields?: Field[];
  independentDomains?: { x?: boolean; y?: boolean };
  /** Pan/zoom state; commits re-render the chart on a light path (no loading UI). */
  viewportController?: ViewportController;
  /** Index line series to their first visible value (= 100); presentation only. */
  rebaseSeries?: boolean;
  overlays?: OverlayConfig[];
  densityParams?: DensityParams;
  /** Map settings; the map draws with its basemap choice (binning reaches it via viewSpec). */
  mapParams?: MapChartParams;
  viewSpec?: ViewSpec | null;
  xAxisTickHeightPx?: number | null;
  yAxisTickWidthPx?: number | null;
  /** Bin widths of binned virtual columns (map bin centres). */
  virtualColumns?: VirtualColumnDefinition[];
  /** Rows of a map's region fills under its points (their own query). */
  mapRegionLayer?: ChartGenerationContext['mapRegionLayer'];
  /** Events on the continuous axis (their own query). */
  eventLayer?: ChartGenerationContext['eventLayer'];
  valueAxisStart?: ChartGenerationContext['valueAxisStart'];
  categoryOrders?: ChartGenerationContext['categoryOrders'];
}

interface UseChartGenerationReturn {
  grid: GridResultModel | null;
  chartInfo: any | null;
  renderingError: string | null;
  generateChartSpec: () => Promise<void>;
  cancelGeneration: () => void;
  /** Warning state when facet count exceeds limit */
  facetLimitWarning: RenderCostValidation | null;
  /** Called when user chooses to proceed despite facet limit warning */
  onFacetLimitProceed: () => void;
  /** Called when user cancels (does not proceed with rendering) */
  onFacetLimitCancel: () => void;
}

export const useChartGeneration = ({
  xAxisFields,
  yAxisFields,
  channels,
  showTableRows = false,
  queryResult, // Destructure here
  startOperation,
  completeOperation,
  showOperationModal,
  fieldOverrides = {},
  globalChartType,
  lineVariant = 'line',
  stackPercent = false,
  areaFillOpacity,
  lineColorMode = 'alongPath',
  lineSeriesLabels = 'off',
  distributionVariant = 'tick-strip',
  tablePage,
  tablePageSize,
  measureValuesSourceFields = [],
  independentDomains,
  viewportController,
  rebaseSeries = false,
  overlays,
  densityParams,
  mapParams,
  viewSpec,
  xAxisTickHeightPx,
  yAxisTickWidthPx,
  virtualColumns,
  mapRegionLayer,
  eventLayer,
  valueAxisStart,
  categoryOrders,
}: UseChartGenerationProps): UseChartGenerationReturn => {
  const {
    field: colorField,
    scheme: colorScheme = 'tableau10',
    bias: colorBias = 0,
    reversed: colorReversed = false,
    manual: manualColor,
    categories: colorCategories,
  } = channels.color;
  const { field: sizeField, range: sizeRange, manual: manualSize, bandThicknessScale } = channels.size;
  const { field: shapeField, manual: manualShape } = channels.shape;
  const { field: lineStyleField, manual: manualLineStyle } = channels.lineStyle;
  const { field: regionField } = channels.region;
  const regionFill = channels.regionFill;
  const { fields: labelFields, enabled: labelsEnabled, samplingStrategy: labelSamplingStrategy, samplingThreshold: labelSamplingThreshold, sampleEvery: labelSampleEvery, fontSize: labelFontSize } = channels.label;
  const { fields: tooltipFields } = channels.tooltip;
  const { field: facetBackgroundField, scheme: facetBackgroundScheme, opacity: facetBackgroundOpacity } = channels.facetBackground;

  const [grid, setGrid] = useState<GridResultModel | null>(null);
  const [chartInfo, setChartInfo] = useState<any | null>(null);
  const [renderingError, setRenderingError] = useState<string | null>(null);
  const [facetLimitWarning, setFacetLimitWarning] = useState<RenderCostValidation | null>(null);
  
  // Get field alias lookup for chart labels
  const fieldAliasLookup = useFieldAliasLookup();
  
  // Store pending generation context for when user proceeds after warning
  const pendingGenerationRef = useRef<{
    context: ChartGenerationContext;
    overrideTargets: any;
    startTime: number;
    validation: RenderCostValidation;
  } | null>(null);

  // Heaviest render cost the user accepted via "proceed"; later generations up
  // to that cost (pan/zoom, zoom filters, zoom out) render without asking again.
  const acceptedRenderCostRef = useRef<RenderCostValidation | null>(null);

  // Context of the grid currently on screen; pan/zoom commits regenerate from
  // it with only the viewport swapped (see regenerateForViewport).
  const displayedContextRef = useRef<ChartGenerationContext | null>(null);
  const viewportRegenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Core chart generation logic, extracted to be called both initially and after user proceeds.
   */
  const doGenerateChart = useCallback(async (
    context: ChartGenerationContext,
    overrideTargets: any,
    startTime: number
  ) => {
    const generatedGrid = generatePlot(context);

    const cellCount = generatedGrid.cells?.length || 0;
    if (process.env.NODE_ENV === 'development') {
      devLog('[useChartGeneration] Generated grid with', cellCount, 'cells');
    }

    // Drawing many cells or many rows blocks the main thread for seconds
    // (Plot.plot, then style recalc/layout/commit of every SVG node). The
    // rendering modal's timeout can't fire during that block, so show the
    // modal now and let it paint before handing the grid to React. Grids
    // without plot/pie cells complete immediately and would only flash it.
    const hasRenderableCells = generatedGrid.cells?.some(
      (cell) => cell.content.kind === 'plot' || cell.content.kind === 'pie',
    );
    const rowCount = context.queryResult?.rows?.length ?? 0;
    if (
      hasRenderableCells &&
      (cellCount > 100 || rowCount >= LOADING_CONFIG.performance.immediateRenderModalRows)
    ) {
      if (process.env.NODE_ENV === 'development') {
        devLog('[useChartGeneration] Heavy render detected, showing modal before drawing', { cellCount, rowCount });
      }
      showOperationModal('rendering', true);
      await waitForPaint();
    }

    displayedContextRef.current = context;
    setGrid(generatedGrid);
    setChartInfo({ chartType: 'observable-plot' });
    setRenderingError(null);

    logOperationTiming('Chart spec generation', startTime, { mode: 'observable-plot' });
  }, [showOperationModal]);

  /**
   * Called when user chooses to proceed despite facet limit warning.
   */
  const onFacetLimitProceed = useCallback(async () => {
    const pending = pendingGenerationRef.current;
    if (!pending) {
      setFacetLimitWarning(null);
      return;
    }

    setFacetLimitWarning(null);
    acceptedRenderCostRef.current = pending.validation;
    
    try {
      if (process.env.NODE_ENV === 'development') {
        devLog('[useChartGeneration] User proceeded despite facet limit warning');
      }
      startOperation('rendering', true);
      
      // Yield to let UI update
      await new Promise(resolve => setTimeout(resolve, 0));
      
      await doGenerateChart(pending.context, pending.overrideTargets, pending.startTime);
    } catch (error: any) {
      console.error('Observable Plot generation failed:', error);
      setRenderingError(`Chart generation failed: ${error.message || 'Unknown error'}`);
      setGrid(null);
      setChartInfo(null);
      completeOperation('rendering');
    } finally {
      pendingGenerationRef.current = null;
    }
  }, [doGenerateChart, startOperation, completeOperation]);

  /**
   * Called when user cancels after seeing the facet limit warning.
   */
  const onFacetLimitCancel = useCallback(() => {
    setFacetLimitWarning(null);
    pendingGenerationRef.current = null;
    // Don't generate a chart, leave the current state
    // The user chose not to proceed
  }, []);

  // New data arrives as a new queryResult. queryVersion is deliberately not a
  // dependency: a refresh bumps it before the query runs, so regenerating on it
  // redrew the stale result once more (~1s of main thread on large scatters).
  const generateChartSpec = useCallback(async () => {
    const startTime = Date.now();

    // Prefer the canonical planner axes when available so query and render
    // share one field source (required for axis-field disable later).
    const plannedX = viewSpec?.axes?.x ?? (xAxisFields as Field[]);
    const plannedY = viewSpec?.axes?.y ?? (yAxisFields as Field[]);
    
    // Short-circuit only when there is nothing to render: no fields at all, or
    // the dedicated raw-rows view is active. All-discrete shapes are NOT
    // short-circuited here — they auto-resolve to the `'table-refactor'`
    // presentation below and render through `generateTableGrid`. The legacy
    // `useTableView` (AG Grid) path is no longer used for rendering. A map
    // with a region field draws without axis fields (a choropleth).
    if ((plannedX.length === 0 && plannedY.length === 0 && !regionField) || showTableRows) {
      setGrid(null);
      setChartInfo(null);
      setRenderingError(null);
      setFacetLimitWarning(null);
      return;
    }

    // Don't generate chart if we have fields but no query result yet
    if (!queryResult) {
      return;
    }

    // The data on screen cannot show a field that was added since: keep its chart until the new data
    // arrives. New data is always drawn, whatever it holds.
    if (
      displayedContextRef.current?.queryResult === queryResult
      && lacksAxisDimension(queryResult, [...plannedX, ...plannedY])
    ) {
      pendingGenerationRef.current = null;
      setFacetLimitWarning(null);
      return;
    }

    try {
      setRenderingError(null);

      const overrideTargets = computeOverrideTargets(
        plannedX,
        plannedY,
        measureValuesSourceFields
      );

      // Auto-route to a default chart type when the user has not picked one
      // explicitly. Today this only fires for heatmap (1 discrete X dim + 1
      // discrete Y dim + measure on color); other shapes fall through to the
      // existing per-pair detection in `coreGridGenerator`.
      const effectiveGlobalChartType =
        globalChartType ?? detectDefaultUserChartType(
          plannedX,
          plannedY,
          colorField || undefined
        ) ?? null;

      // Build the chart generation context
      const context: ChartGenerationContext = {
        xFields: plannedX,
        yFields: plannedY,
        color: {
          field: colorField,
          scheme: colorScheme,
          bias: colorBias,
          reversed: colorReversed,
          manual: manualColor,
          categories: colorCategories,
        },
        sizeField: sizeField || undefined,
        sizeRange,
        manualSize,
        bandThicknessScale,
        queryResult,
        labelFields,
        labelsEnabled,
        labelSamplingStrategy,
        labelSamplingThreshold,
        labelSampleEvery,
        labelFontSize,
        tooltipFields,
        fieldOverrides,
        fieldOverrideTargets: overrideTargets,
        globalChartType: effectiveGlobalChartType,
        lineVariant,
        stackPercent,
        areaFillOpacity,
        lineColorMode,
        lineSeriesLabels,
        distributionVariant,
        tablePage,
        tablePageSize,
        measureValuesSourceFields,
        independentDomains,
        chartViewport: viewportController?.getCommitted(),
        rebaseSeries,
        virtualColumns,
        fieldAliasLookup,
        // Facet background encoding
        facetBackgroundField: facetBackgroundField || undefined,
        facetBackgroundScheme,
        facetBackgroundOpacity,
        overlays,
        densityParams,
        mapParams,
        viewSpec,
        xAxisTickHeightPx,
        yAxisTickWidthPx,
        // Shape encoding
        shapeField: shapeField || undefined,
        manualShape,
        // Line style encoding
        lineStyleField: lineStyleField || undefined,
        manualLineStyle,
        // Map region field (map only)
        regionField: regionField || undefined,
        regionFill,
        mapRegionLayer,
        eventLayer,
        valueAxisStart,
        categoryOrders,
      };
      
      // Validate render cost before producing the grid. Heatmap and table
      // presentation handle large grids natively (pagination / cell sizing),
      // so they skip the facet/cell warning dialog.
      const facetPlan = planFacets(context);
      if (
        effectiveGlobalChartType !== 'heatmap' &&
        !isTablePresentation(effectiveGlobalChartType)
      ) {
        // A map draws its lon/lat or region field itself: only the other facet fields make cells.
        const validationPlan = effectiveGlobalChartType === 'map' ? planMapFacets(context) : facetPlan;
        const validation = validateRenderCost(
          context,
          validationPlan ?? { rowFacetFields: [], colFacetFields: [] },
          effectiveGlobalChartType,
        );
        
        if (!validation.isValid && !isWithinAcceptedRenderCost(validation, acceptedRenderCostRef.current)) {
          // Store context for potential proceed
          pendingGenerationRef.current = { context, overrideTargets, startTime, validation };
          setFacetLimitWarning(validation);
          
          if (process.env.NODE_ENV === 'development') {
            devLog('[useChartGeneration] Render-cost limit exceeded:', validation);
          }
          // Don't proceed - wait for user decision
          return;
        }
      }

      // Clear any previous warning
      setFacetLimitWarning(null);

      if (process.env.NODE_ENV === 'development') {
        devLog('[useChartGeneration] Starting rendering operation');
      }
      startOperation('rendering', true);

      // Yield so the loading state commits before the synchronous grid
      // generation. (Heavy renders show the modal explicitly in doGenerateChart.)
      await new Promise(resolve => setTimeout(resolve, 0));

      await doGenerateChart(context, overrideTargets, startTime);
      
      // NOTE: We don't complete the rendering operation here anymore.
      // The actual DOM rendering happens later, and ChartArea will coordinate
      // completion after all plots have rendered.
      
    } catch (error: any) {
      console.error('Observable Plot generation failed:', error);
      setRenderingError(`Chart generation failed: ${error.message || 'Unknown error'}`);
      setGrid(null);
      setChartInfo(null);
      // On error, complete the operation immediately since no rendering will happen
      completeOperation('rendering');
    }
  }, [
    xAxisFields,
    yAxisFields,
    showTableRows,
    startOperation,
    completeOperation,
    queryResult,
    fieldOverrides,
    globalChartType,
    lineVariant,
    stackPercent,
    areaFillOpacity,
    lineColorMode,
    lineSeriesLabels,
    distributionVariant,
    tablePage,
    tablePageSize,
    measureValuesSourceFields,
    independentDomains,
    doGenerateChart,
    viewportController,
    rebaseSeries,
    fieldAliasLookup,
    overlays,
    densityParams,
    mapParams,
    viewSpec,
    virtualColumns,
    colorField,
    colorScheme,
    colorBias,
    colorReversed,
    manualColor,
    colorCategories,
    sizeField,
    sizeRange,
    manualSize,
    bandThicknessScale,
    shapeField,
    manualShape,
    lineStyleField,
    manualLineStyle,
    regionField,
    regionFill,
    mapRegionLayer,
    eventLayer,
    valueAxisStart,
    categoryOrders,
    labelFields,
    labelsEnabled,
    labelSamplingStrategy,
    labelSamplingThreshold,
    labelSampleEvery,
    labelFontSize,
    tooltipFields,
    facetBackgroundField,
    facetBackgroundScheme,
    facetBackgroundOpacity,
    xAxisTickHeightPx,
    yAxisTickWidthPx,
  ]);

  const cancelGeneration = useCallback(() => {
    // No-op since Observable Plot generation is synchronous
  }, []);

  // Effect to handle chart specification generation (non-zoom changes)
  useEffect(() => {
    generateChartSpec();
  }, [generateChartSpec]);

  /**
   * Pan/zoom commit: regenerate what is on screen with the new viewport only.
   * Data and configuration are unchanged, so this skips the render-cost check
   * (already passed or accepted for this context) and the loading operation:
   * startOperation/completeOperation and the rendering modal would re-render
   * every VisualizationContext consumer and, for large results, open a dialog
   * on each zoom step.
   */
  const regenerateForViewport = useCallback(() => {
    const base = displayedContextRef.current;
    if (!base || !viewportController || pendingGenerationRef.current) return;
    const committed = viewportController.getCommitted();
    if (sameChartViewport(base.chartViewport ?? {}, committed)) return;
    const context = { ...base, chartViewport: committed };
    try {
      const next = generatePlot(context);
      next.viewportRefresh = true;
      displayedContextRef.current = context;
      setGrid(next);
    } catch (error) {
      console.error('Viewport regeneration failed:', error);
    }
  }, [viewportController]);

  useEffect(() => {
    if (!viewportController) return;
    const unsubscribe = viewportController.subscribeCommitted(() => {
      if (viewportRegenTimerRef.current) clearTimeout(viewportRegenTimerRef.current);
      viewportRegenTimerRef.current = setTimeout(() => {
        if (process.env.NODE_ENV === 'development') {
          devLog('[useChartGeneration] Viewport regeneration triggered');
        }
        regenerateForViewport();
      }, ZOOM_REGEN_DEBOUNCE_MS);
    });
    return () => {
      unsubscribe();
      if (viewportRegenTimerRef.current) clearTimeout(viewportRegenTimerRef.current);
    };
  }, [viewportController, regenerateForViewport]);

  return {
    grid,
    chartInfo,
    renderingError,
    generateChartSpec,
    cancelGeneration,
    facetLimitWarning,
    onFacetLimitProceed,
    onFacetLimitCancel,
  };
};