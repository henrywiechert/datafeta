// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { VisualizationState } from './types';
import { DEFAULT_AREA_FILL_OPACITY, SIZE_DEFAULT_FALLBACK } from '../../config/chartLayoutConfig';
import { DEFAULT_MANUAL_COLOR, DEFAULT_SEQUENTIAL_SCHEME } from '../../config/colorSchemes';
import { DEFAULT_MANUAL_SHAPE } from '../../observable-plot-generator/utils/shapeUtils';
import { DEFAULT_MANUAL_LINE_STYLE } from '../../observable-plot-generator/utils/lineStyleUtils';
import { DEFAULT_OVERLAYS } from '../../observable-plot-generator/overlays/types';
import { DEFAULT_EVENT_LAYER_PARAMS } from '../../observable-plot-generator/layers/types';
import { DEFAULT_DENSITY_PARAMS, DEFAULT_MAP_PARAMS } from '../../types';
import { createMeasureGroup } from '../../utils/syntheticFields';
import { MAX_BEESWARM_DOTS } from '../../utils/distributionUtils';

// Note: Metadata (databases, tables, selectedDatabase, selectedTable, availableFields,
// isLoadingMetadata, metadataError) is now stored in DataSourceContext, not here.
export const initialState: VisualizationState = {
  xAxisFields: [],
  yAxisFields: [],
  queryResult: null,
  queryError: null,
  // Filter states
  filterFields: [],
  filterConfigurations: {},
  filterMetadata: {},
  appliedFilterConfigurations: {},
  disabledFilterIds: [],
  shownFilterIds: [],
  // Color encoding state
  colorField: null,
  colorScheme: 'tableau10',
  colorBias: 0,
  colorReversed: false,
  manualColor: DEFAULT_MANUAL_COLOR,
  categoryColors: {},
  categoryColorOrder: 'palette',
  categoryOrders: {},
  // Facet background encoding state
  facetBackgroundField: null,
  facetBackgroundScheme: 'tableau10',
  facetBackgroundOpacity: 0.12,
  // Size encoding state
  sizeField: null,
  sizeRange: [4, 20],
  manualSize: SIZE_DEFAULT_FALLBACK,
  bandThicknessScale: 1.0,
  // Shape encoding state (scatter only, discrete only)
  shapeField: null,
  manualShape: DEFAULT_MANUAL_SHAPE,
  // Line style encoding state (line charts only, discrete only)
  lineStyleField: null,
  manualLineStyle: DEFAULT_MANUAL_LINE_STYLE,
  // Map region field (map only, discrete only)
  regionField: null,
  // Map region fill (map with points and a Regions field)
  regionFillField: null,
  regionFillScheme: DEFAULT_SEQUENTIAL_SCHEME,
  regionFillBias: 0,
  regionFillReversed: false,
  manualRegionFill: DEFAULT_MANUAL_COLOR,
  // Event layer (line and scatter charts, discrete only)
  eventField: null,
  eventLayerParams: DEFAULT_EVENT_LAYER_PARAMS,
  // Label configuration defaults
  labelFields: [],
  labelsEnabled: false,
  labelSamplingStrategy: 'auto',
  labelSamplingThreshold: 300,
  labelSampleEvery: 1,
  labelFontSize: 10,
  // Tooltip configuration defaults
  tooltipFields: [],
  // Query optimization settings
  optimizationSettings: {
    forceRemote: true,
    sizeThreshold: 5_000_000,
    maxPointsSingle: 50_000,
    maxPointsFaceted: 50_000,
    maxPointsWithDiscreteColor: 20_000,
    maxPointsBeeswarm: MAX_BEESWARM_DOTS,
    minPerStratumWithDiscreteColor: 200,
    lineBudgetMaxRows: 50_000,
    enableRounding: false,
    roundingThresholdLight: 1000,
    roundingThresholdBalanced: 500,
    roundingThresholdAggressive: 200,
  },
  // Axis domain sharing defaults
  independentDomains: { x: false, y: false },
  // Per-field overrides default
  fieldOverrides: {},
  // Global chart type default (null = auto-detect)
  globalChartType: null,
  // Table rows view mode default
  showTableRows: false,
  // Table view columns default (empty until seeded/added)
  tableColumnFields: [],
  queryVersion: 0,
  restoredQueryVersion: null,
  // MeasureNames/MeasureValues source tracking defaults
  measureValuesSourceFields: [],
  // Measure group (per-sheet scope)
  measureGroup: createMeasureGroup(),
  // Axis label styling defaults
  axisLabelStyles: {
    xAxis: {
      fontSize: 10,
      orientation: 'horizontal',
      categoryOrientation: 'vertical',
      heightPx: null,
    },
    yAxis: {
      fontSize: 10,
      orientation: 'vertical',
      widthPx: null,
    },
  },
  // Category tick label styling defaults
  categoryTickStyles: {
    yWidthPx: null,
    xHeightPx: null,
  },
  // Facet label styling defaults
  facetLabelStyles: {
    topHeader: {
      fontSize: 12,
      fontSizeByDepth: [],
      orientation: 'horizontal',
      orientationByDepth: [],
      heightPx: null,
      horizontalAlign: 'center',
      verticalAlign: 'center',
      horizontalAlignByDepth: [],
      verticalAlignByDepth: [],
    },
    topValues: {
      fontSize: 10,
      orientation: 'horizontal',
      orientationByDepth: [],
      heightPx: null,
      heightPxByDepth: [],
      horizontalAlign: 'center',
      verticalAlign: 'center',
      horizontalAlignByDepth: [],
      verticalAlignByDepth: [],
      wrapMode: 'wrap',
      wrapModeByDepth: [],
    },
    leftHeader: {
      fontSize: 12,
      fontSizeByDepth: [],
      orientation: 'vertical',
      orientationByDepth: [],
      widthPx: null,
      horizontalAlign: 'center',
      verticalAlign: 'center',
      horizontalAlignByDepth: [],
      verticalAlignByDepth: [],
    },
    leftValues: {
      fontSize: 10,
      orientation: 'horizontal',
      orientationByDepth: [],
      widthPx: null,
      widthPxByDepth: [],
      horizontalAlign: 'center',
      verticalAlign: 'center',
      horizontalAlignByDepth: [],
      verticalAlignByDepth: [],
      wrapMode: 'wrap',
      wrapModeByDepth: [],
    },
  },
  // Chart area caption (hidden by default — toggle via chart controls)
  chartCaption: '## Chart Title',
  showChartCaption: false,
  // Statistical overlays (all start disabled)
  overlays: DEFAULT_OVERLAYS,
  // Per-chart-type parameters (density KDE, line/area, distribution, table)
  chartTypeParams: {
    density: DEFAULT_DENSITY_PARAMS,
    line: { variant: 'line', areaFillOpacity: DEFAULT_AREA_FILL_OPACITY, colorMode: 'alongPath', seriesLabels: 'off' },
    stack: { percent: false },
    distribution: { variant: 'tick-strip' },
    table: { page: 0 },
    map: DEFAULT_MAP_PARAMS,
  },
  valueAxisStart: 'auto',
};

