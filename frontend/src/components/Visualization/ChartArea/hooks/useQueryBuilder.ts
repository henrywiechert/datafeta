// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * useQueryBuilder Hook
 * 
 * Responsible for building QueryDescription from field configurations
 * and generating optimization hints. Extracted from useQueryExecution
 * for separation of concerns.
 */

import { useMemo } from 'react';
import { buildQuery } from '../../../../queryBuilder/queryBuilder';
import { QueryDescription, Field, OptimizationHints, VirtualTableDefinition, VirtualColumnDefinition, QueryOptimizationSettings, UserChartType, DistributionVariant, LineColorMode, LineVariant, MapChartParams, DEFAULT_MAP_PARAMS } from '../../../../types';
import { needsDuplicateRows } from '../../../../utils/distributionUtils';
import { stacksLineSeries } from '../../../../utils/lineColorEncoding';
import { drawsOverlayThatCountsRows } from '../../../../observable-plot-generator/overlays/availability';
import type { OverlayConfig } from '../../../../observable-plot-generator/overlays/types';
import { generateOptimizationHintsFromFields } from '../../../../services/optimizationHintGenerator';
import { buildViewSpec, BuildViewSpecInput, ViewSpec } from '../../../../viewPlanner';
import { mapRegionKey, mapBinVirtualColumns, mapRegionFilters, MAP_POINTS_HOME_WIDTH } from '../../../../viewPlanner/mapBinning';
import { useMapAutoBinWidth } from './useMapAutoBinWidth';
import { useMapViewBinning } from './useMapViewBinning';
import type { ViewportController } from '../../ChartGrid/viewport/viewportController';
import { devLog } from '../../../../utils/devLog';
import { EncodingFields } from '../../../../utils/encodingFields';

export interface UseQueryBuilderProps {
  selectedTable: string | null;
  selectedDatabase: string | null;
  xAxisFields: Field[];
  yAxisFields: Field[];
  /** Single-field encodings; identity should only change when one of them does. */
  encodingFields: EncodingFields;
  filterConfigurations: Record<string, any>;
  labelFields: Field[];
  tooltipFields: Field[];
  virtualTable: VirtualTableDefinition | null;
  virtualColumns: VirtualColumnDefinition[];
  additionalColorFields: Field[];
  additionalSizeFields: Field[];
  additionalLabelFields: Field[];
  measureGroupMembers?: Field[];
  measureValuesSourceFields?: Field[];
  fieldOverrides?: Record<string, import('../../../../types').FieldOverrideState>;
  independentDomains?: { x?: boolean; y?: boolean };
  /** Connection type (e.g., 'clickhouse', 'csv') - used for validation */
  connectionType?: string;
  optimizationSettings?: QueryOptimizationSettings;
  /** Global chart type — used to detect CDF query mode */
  globalChartType?: UserChartType;
  distributionVariant?: DistributionVariant;
  lineVariant?: LineVariant;
  lineColorMode?: LineColorMode;
  /** An enabled overlay may need rows that the chart itself does not. */
  overlays?: OverlayConfig[];
  /** Map chart settings: lon/lat binning. */
  mapParams?: MapChartParams;
  /** Pan/zoom state: a zoomed-in binned map queries finer bins for its view. */
  viewportController?: ViewportController;
}

export interface UseQueryBuilderReturn {
  /** The built query description, or null if insufficient fields */
  queryDescription: QueryDescription | null;
  /** Generated optimization hints for the query */
  optimizationHints: OptimizationHints | null;
  /** Canonical internal view description used for planning diagnostics. */
  viewSpec: ViewSpec | null;
  /**
   * The query is waiting for something it needs (a binned map's automatic bin
   * width): do not run it, and do not clear the shown result either.
   */
  queryPending: boolean;
  /**
   * Identity of a zoomed-in map's bins (see mapRegionKey); a change (a zoom past
   * a width step, or out of the queried region) needs a re-query without a
   * queryVersion bump.
   */
  mapRegionKey: string;
  /**
   * An overlay needs the rows that occur several times. A change (switching the
   * first such overlay on or the last one off) needs a re-query without a
   * queryVersion bump.
   */
  overlaysNeedAllRows: boolean;
}

/**
 * Hook to build query descriptions and generate optimization hints.
 */
export const useQueryBuilder = ({
  selectedTable,
  selectedDatabase,
  xAxisFields,
  yAxisFields,
  encodingFields,
  filterConfigurations,
  labelFields,
  tooltipFields,
  virtualTable,
  virtualColumns,
  additionalColorFields,
  additionalSizeFields,
  additionalLabelFields,
  measureGroupMembers = [],
  measureValuesSourceFields = [],
  fieldOverrides = {},
  independentDomains,
  connectionType,
  optimizationSettings,
  globalChartType,
  distributionVariant = 'tick-strip',
  lineVariant,
  lineColorMode,
  overlays,
  mapParams,
  viewportController,
}: UseQueryBuilderProps): UseQueryBuilderReturn => {
  const sizeField = encodingFields.sizeField ?? null;

  const viewSpecInput = useMemo((): BuildViewSpecInput | null => {
    // A map with a region field queries without axis fields (a choropleth).
    if (xAxisFields.length === 0 && yAxisFields.length === 0 && !encodingFields.regionField) {
      return null;
    }

    return {
      xAxisFields,
      yAxisFields,
      filterConfigurations,
      ...encodingFields,
      labelFields,
      tooltipFields,
      measureGroupMembers,
      measureValuesSourceFields,
      additionalColorFields,
      additionalSizeFields,
      additionalLabelFields,
      fieldOverrides,
      globalChartType,
      distributionVariant,
      independentDomains,
      mapParams,
      virtualColumns,
    };
  }, [
    xAxisFields,
    yAxisFields,
    filterConfigurations,
    encodingFields,
    labelFields,
    tooltipFields,
    measureGroupMembers,
    measureValuesSourceFields,
    additionalColorFields,
    additionalSizeFields,
    additionalLabelFields,
    fieldOverrides,
    globalChartType,
    distributionVariant,
    independentDomains,
    mapParams,
    virtualColumns,
  ]);

  // Planned without an automatic map bin width; a binned map then needs one.
  const baseViewSpec = useMemo(
    () => (viewSpecInput ? buildViewSpec(viewSpecInput) : null),
    [viewSpecInput],
  );
  const mapAutoBinWidth = useMapAutoBinWidth({
    binning: baseViewSpec?.mapBinning,
    fixedWidth: mapParams?.binWidth ?? null,
    selectedTable,
    selectedDatabase,
    filterConfigurations,
    virtualTable,
    virtualColumns,
  });
  // A binned map follows the zoom with finer bins; a points map keeps its
  // points and only limits the query to the view (same region mechanism).
  const mapViewBinning = useMapViewBinning({
    viewportController,
    binning: baseViewSpec?.mapBinning ?? baseViewSpec?.mapPoints,
    homeWidth: baseViewSpec?.mapBinning
      ? (mapAutoBinWidth.status === 'ready' ? mapAutoBinWidth.width : null)
      : MAP_POINTS_HOME_WIDTH,
    faceted: !!baseViewSpec && (
      baseViewSpec.panePartition.rows.length > 0 || baseViewSpec.panePartition.columns.length > 0
    ),
  });
  const viewSpec = useMemo((): ViewSpec | null => {
    if (viewSpecInput && baseViewSpec?.mapPoints && mapViewBinning) {
      return buildViewSpec({ ...viewSpecInput, mapViewBinning });
    }
    if (!viewSpecInput || !baseViewSpec?.mapBinning || baseViewSpec.mapBinning.width !== null) {
      return baseViewSpec;
    }
    if (mapAutoBinWidth.status === 'ready') {
      return buildViewSpec({ ...viewSpecInput, mapAutoBinWidth: mapAutoBinWidth.width, mapViewBinning });
    }
    if (mapAutoBinWidth.status === 'failed') {
      // No extent, no width: query the map unbinned.
      return buildViewSpec({
        ...viewSpecInput,
        mapParams: { ...DEFAULT_MAP_PARAMS, ...viewSpecInput.mapParams, binning: 'points', binWidth: null },
      });
    }
    return baseViewSpec;
  }, [viewSpecInput, baseViewSpec, mapAutoBinWidth, mapViewBinning]);
  const mapBinning = viewSpec?.mapBinning;
  const queryPending = !!mapBinning && mapBinning.width === null;
  // Color and size also steer optimization hints and query shape.
  const colorField = encodingFields.colorField ?? null;

  const overlaysNeedAllRows = useMemo(() => {
    // Aggregated rows have no duplicates, and overlays need both axes.
    if (viewSpec?.queryMode !== 'raw' || !overlays) return false;
    const lineStyleField = encodingFields.lineStyleField;
    return drawsOverlayThatCountsRows(overlays, {
      xFields: viewSpec.axes.x,
      yFields: viewSpec.axes.y,
      globalChartType: globalChartType ?? null,
      colorField,
      lineStyleField,
      fieldOverrides,
      measureValuesSourceFields,
      distributionVariant,
      stacksSeries: globalChartType === 'line' && stacksLineSeries({ lineVariant, colorField, lineColorMode, lineStyleField }),
    });
  }, [viewSpec, overlays, globalChartType, colorField, encodingFields, fieldOverrides, measureValuesSourceFields, distributionVariant, lineVariant, lineColorMode]);

  // Optimization hints use planner axes so they stay in sync with query/render
  // (and with axis-field disable once filtered inside buildViewSpec).
  const optimizationHints = useMemo((): OptimizationHints | null => {
    if (!viewSpec || (viewSpec.axes.x.length === 0 && viewSpec.axes.y.length === 0)) {
      devLog('⚠️ No fields present, skipping optimization hints generation');
      return null;
    }

    const plannedX = viewSpec.axes.x;
    const plannedY = viewSpec.axes.y;

    try {
      devLog('🔧 Generating optimization hints for fields:', {
        xFields: plannedX.map(f => ({ name: f.columnName, type: f.type, flavour: f.flavour })),
        yFields: plannedY.map(f => ({ name: f.columnName, type: f.type, flavour: f.flavour })),
        color: colorField?.columnName,
        size: sizeField?.columnName,
      });

      const hints = generateOptimizationHintsFromFields({
        xAxisFields: plannedX,
        yAxisFields: plannedY,
        colorField,
        sizeField,
        userPreference: 'auto',
        keepDuplicateRows: overlaysNeedAllRows || (viewSpec.queryMode === 'raw' &&
          needsDuplicateRows(plannedX, plannedY, globalChartType, distributionVariant)),
        roundingSettings: optimizationSettings
          ? {
              enabled: optimizationSettings.enableRounding,
              thresholds: {
                light: optimizationSettings.roundingThresholdLight,
                balanced: optimizationSettings.roundingThresholdBalanced,
                aggressive: optimizationSettings.roundingThresholdAggressive,
              },
            }
          : undefined,
      });

      devLog('✅ Generated hints:', {
        field_hints: hints.field_hints?.length || 0,
        enable_global_distinct: hints.enable_global_distinct,
        level: hints.optimization_level,
      });

      return hints;
    } catch (error) {
      console.error('❌ Failed to generate optimization hints:', error);
      return null;
    }
  }, [viewSpec, colorField, sizeField, optimizationSettings, globalChartType, distributionVariant, overlaysNeedAllRows]);

  // Build the query description from the canonical view spec.
  const queryDescription = useMemo((): QueryDescription | null => {
    devLog('🔧 currentQueryDescription recalculating with virtualTable:', virtualTable);
    const plannedFields = viewSpec?.queryFields || [];
    // Validate we have sufficient fields
    if (plannedFields.length === 0 || !selectedTable || queryPending) {
      return null;
    }

    // A binned map groups by its hidden bin columns: send their definitions,
    // and keep lon/lat out of the grouping via labels or tooltips.
    const isBinnedLonLat = (field: Field) =>
      !!mapBinning && (field.id === mapBinning.lonField.id || field.id === mapBinning.latField.id);
    const queryVirtualColumns = mapBinning
      ? [...virtualColumns, ...mapBinVirtualColumns(mapBinning)]
      : virtualColumns;
    const queryLabelFields = mapBinning ? labelFields.filter((f) => !isBinnedLonLat(f)) : labelFields;
    const queryTooltipFields = mapBinning ? tooltipFields.filter((f) => !isBinnedLonLat(f)) : tooltipFields;

    // For ClickHouse, database is required; for CSV, it's not
    if (connectionType === 'clickhouse' && !selectedDatabase) {
      return null;
    }

    // Build the query — CDF/box-plot special cases read axes from viewSpec,
    // not a parallel copy of shelf state.
    const queryDesc = buildQuery({
      fields: plannedFields,
      selectedTable,
      selectedDatabase: selectedDatabase || undefined,
      filterConfigurations,
      labelFields: queryLabelFields,
      tooltipFields: queryTooltipFields,
      virtualTable,
      virtualColumns: queryVirtualColumns,
      globalChartType,
      axes: viewSpec?.axes,
      colorField,
      distributionVariant,
      queryMode: viewSpec?.queryMode,
    });

    // A zoomed-in map queries only the bins in and around its view.
    const regionFilters = mapRegionFilters(mapBinning ?? viewSpec?.mapPoints);
    if (queryDesc && regionFilters.length > 0) {
      queryDesc.filters = [...(queryDesc.filters ?? []), ...regionFilters];
    }

    if (queryDesc) {
      devLog('🧪 Query build (memo):', {
        dimensions: queryDesc.dimensions?.map(d => d.field),
        measures: queryDesc.measures?.map(m => m.alias || m.field),
        label_fields: (queryDesc as any).label_fields,
        colorField: colorField?.columnName,
        sizeField: sizeField?.columnName,
        virtualTable: virtualTable
          ? {
              mode: virtualTable.mode,
              unionTables: virtualTable.union_tables?.length || 0,
              joinedTables: virtualTable.joined_tables?.length || 0,
            }
          : null,
        viewSpec: viewSpec
          ? {
              grain: viewSpec.grain,
              queryMode: viewSpec.queryMode,
              paneRows: viewSpec.panePartition.rows.map(f => f.columnName),
              paneColumns: viewSpec.panePartition.columns.map(f => f.columnName),
            }
          : null,
      });

      if (process.env.NODE_ENV === 'development' && viewSpec) {
        const actualMode = queryDesc.query_mode
          || (viewSpec.queryMode === 'aggregated'
            ? 'aggregated'
            : (queryDesc.measures?.length ? 'aggregated' : 'raw'));
        if (actualMode !== viewSpec.queryMode) {
          console.warn('[ViewPlanner] Query mode mismatch', {
            planned: viewSpec.queryMode,
            actual: actualMode,
          });
        }
      }

      // Attach optimization hints to the query description
      if (optimizationHints) {
        queryDesc.optimization_hints = optimizationHints;
        devLog('✅ Attached optimization hints to query:', {
          field_hints_count: optimizationHints.field_hints?.length || 0,
          enable_global_distinct: optimizationHints.enable_global_distinct,
          optimization_level: optimizationHints.optimization_level,
        });
      } else {
        devLog('⚠️ No optimization hints generated for this query');
      }
    }

    return queryDesc;
  }, [
    selectedTable,
    selectedDatabase,
    colorField,
    sizeField,
    filterConfigurations,
    labelFields,
    tooltipFields,
    optimizationHints,
    virtualTable,
    virtualColumns,
    connectionType,
    globalChartType,
    distributionVariant,
    viewSpec,
    mapBinning,
    queryPending,
  ]);

  return {
    queryDescription,
    optimizationHints,
    viewSpec,
    queryPending,
    mapRegionKey: mapRegionKey(mapBinning ?? viewSpec?.mapPoints),
    overlaysNeedAllRows,
  };
};

