// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Map chart — point map with bundled country outlines.
 *
 * X = longitude, Y = latitude (WGS84). Uses Observable Plot projection +
 * Plot.geo for outlines and Plot.dot for data marks.
 *
 * Pan/zoom: each cell declares geo viewport axes under its own keys
 * (`cellViewportKey`), so facets pan independently, and narrows its
 * projection domain to the viewport itself (see viewport/chartViewport).
 */
import * as Plot from '@observablehq/plot';
import { ColorChannel, Field, MapExtentMode, MapViewBounds } from '../../types';
import {
  DEFAULT_CHART_COLOR,
  MAP_MIN_HEIGHT_PX,
  MAP_MIN_WIDTH_PX,
  SIZE_DEFAULTS_BY_CHART_TYPE,
} from '../../config/chartLayoutConfig';
import { getResultColumnName, getFieldDisplayName } from '../../utils/fieldUtils';
import { T } from '../../theme/tokens';
import {
  boundsToProjectionDomain,
  computeGeoBounds,
  computeMapHomeBounds,
  filterValidGeoRows,
  formatMapPlotId,
  getWorldCountries,
  MAP_EQUAL_EARTH_ASPECT_RATIO,
  MAP_SINGLE_PLOT_ID,
  pickMapAxisFields,
  resolveMapProjectionDomain,
} from '../../utils/mapUtils';
import { computeProjectedAspectRatioForBounds, projectedViewAxisRange } from '../../utils/mapProjectionFit';
import { citiesInView } from '../../utils/mapCities';
import { applyScatterPointBudget } from './scatterChart';
import { cellViewportKey, declareViewportAxis } from '../viewport/chartViewport';
import type { ChartViewport, ViewportRange } from '../viewport/chartViewport';
import { deriveColorScaleInfo, ColorScaleInfo, resolveContextColorChannel } from '../utils/colorSchemeUtils';
import { createSizeScale } from '../utils/sizeUtils';
import { createTooltipFieldsGetter } from '../utils/tooltipUtils';
import {
  DEFAULT_MANUAL_SHAPE,
  deriveShapeScaleInfo,
  getSymbolForValue,
  MANUAL_NO_SHAPE,
  resolveManualShapeOption,
} from '../utils/shapeUtils';
import { ChartGenerationContext, PlotResult, SharedDomains } from '../types';
import { FacetPlan, planFacets } from '../faceting/facetPlanner';
import {
  coordinateFacetedGrid,
  CellGenerator,
  CellResult,
  FacetCellContext,
} from '../faceting/facetCoordinator';

const DEFAULT_PROJECTION = 'equal-earth';
const MAP_EMPTY_FACET_MESSAGE = 'No coordinates';

function buildMapFacetMessageOptions(message: string = MAP_EMPTY_FACET_MESSAGE): Plot.PlotOptions {
  return {
    marks: [
      Plot.text([message], {
        frameAnchor: 'middle',
        fontSize: 10,
        fill: T.textMuted,
        lineWidth: 9,
        textAnchor: 'middle',
        textOverflow: 'clip',
      }),
    ],
    style: { overflow: 'hidden' },
    __hideExternalAxes: true,
  } as Plot.PlotOptions;
}

/** Private metadata attached to map Plot.PlotOptions for layout. */
export interface MapPlotOptionsMetadata {
  /** Height÷width of the home view; the cell keeps it while zoomed. */
  __mapAspectRatio?: number;
}

export interface MapOptionsInput {
  data: any[];
  lonField: Field;
  latField: Field;
  color?: ColorChannel;
  sizeField?: Field | null;
  sizeRange?: [number, number];
  manualSize?: number;
  sizeScaleData?: any[];
  shapeField?: Field | null;
  manualShape?: string;
  tooltipFields?: Field[];
  facetFields?: Field[];
  colorScaleInfo?: ColorScaleInfo | null;
  outlineOpacity?: number;
  extentMode?: MapExtentMode;
  /** Pan/zoom viewport; this cell's entries are keyed by `cellViewportKey(column, plotId)`. */
  chartViewport?: ChartViewport | null;
  /** Stable plot cell id matching gridModel plot ids. */
  plotId?: string;
}

/** The cell's pan/zoom view clamped to its home bounds, or null when it shows home. */
function resolveMapView(
  home: MapViewBounds,
  lon: ViewportRange | undefined,
  lat: ViewportRange | undefined,
): MapViewBounds | null {
  if (!lon && !lat) return null;
  const clamp = (range: ViewportRange | undefined, min: number, max: number): [number, number] => {
    if (!range) return [min, max];
    const a = Math.max(range.min, min);
    const b = Math.min(range.max, max);
    return b > a ? [a, b] : [min, max];
  };
  const [lonMin, lonMax] = clamp(lon, home[0], home[2]);
  const [latMin, latMax] = clamp(lat, home[1], home[3]);
  return [lonMin, latMin, lonMax, latMax];
}

export function buildMapOptions(input: MapOptionsInput): Plot.PlotOptions {
  const {
    data,
    lonField,
    latField,
    color,
    sizeField,
    sizeRange,
    manualSize,
    sizeScaleData,
    shapeField,
    manualShape,
    tooltipFields = [],
    facetFields = [],
    colorScaleInfo,
    outlineOpacity = 0.35,
    extentMode = 'data',
    chartViewport = null,
    plotId = MAP_SINGLE_PLOT_ID,
  } = input;

  const lonColumn = getResultColumnName(lonField);
  const latColumn = getResultColumnName(latField);
  const lonLabel = getFieldDisplayName(lonField);
  const latLabel = getFieldDisplayName(latField);
  const colorField = color?.field || undefined;

  const clean = filterValidGeoRows(data, lonColumn, latColumn);
  const bounds = computeGeoBounds(clean, lonColumn, latColumn);
  if (!bounds) {
    return buildMapFacetMessageOptions();
  }

  const budgeted = applyScatterPointBudget(clean, colorField);
  const world = getWorldCountries();
  const homeBounds = computeMapHomeBounds(bounds, extentMode);
  const lonKey = cellViewportKey(lonColumn, plotId);
  const latKey = cellViewportKey(latColumn, plotId);
  const view = resolveMapView(homeBounds, chartViewport?.[lonKey], chartViewport?.[latKey]);
  const renderedView = view ?? homeBounds;
  const projectionDomain = view
    ? boundsToProjectionDomain(view)
    : resolveMapProjectionDomain(bounds, extentMode);
  const mapAspectRatio = extentMode === 'world'
    ? MAP_EQUAL_EARTH_ASPECT_RATIO
    : computeProjectedAspectRatioForBounds(bounds);

  const dotConfig: any = {
    x: lonColumn,
    y: latColumn,
    channels: {
      [lonLabel]: { value: lonColumn, label: lonLabel },
      [latLabel]: { value: latColumn, label: latLabel },
    },
  };

  const colorInfo = colorField && color
    ? (colorScaleInfo || deriveColorScaleInfo(budgeted, color))
    : null;

  if (colorField && colorInfo) {
    const colorColumnName = getResultColumnName(colorField);
    dotConfig.channels[colorField.columnName] = {
      value: colorColumnName,
      label: getFieldDisplayName(colorField),
    };
    if (colorInfo.kind === 'continuous' && colorInfo.accessor) {
      dotConfig.fill = (d: any) => colorInfo.accessor?.(d) ?? null;
    } else {
      dotConfig.fill = colorColumnName;
    }
  } else {
    dotConfig.fill = color?.manual || DEFAULT_CHART_COLOR;
  }

  const defaultDotRadius = manualSize ?? SIZE_DEFAULTS_BY_CHART_TYPE.map;
  if (sizeField && sizeRange) {
    const sizeScaleSource = Array.isArray(sizeScaleData) && sizeScaleData.length > 0 ? sizeScaleData : clean;
    const sizeScale = createSizeScale(sizeScaleSource, sizeField, sizeRange, defaultDotRadius);
    let sizeColumnName = getResultColumnName(sizeField);
    if (sizeField.type === 'measure' && !sizeField.aggregation) {
      const sumAlias = `SUM(${sizeField.columnName})`;
      if (clean.length && Object.prototype.hasOwnProperty.call(clean[0], sumAlias)) {
        sizeColumnName = sumAlias;
      }
    }
    dotConfig.r = (d: any) => sizeScale.getSizeForValue(d[sizeColumnName]);
    dotConfig.channels[sizeField.columnName] = {
      value: sizeColumnName,
      label: getFieldDisplayName(sizeField),
    };
  } else {
    dotConfig.r = defaultDotRadius;
  }

  const effectiveManualShape = resolveManualShapeOption(manualShape || DEFAULT_MANUAL_SHAPE);
  const hasManualShapeOverride = effectiveManualShape !== MANUAL_NO_SHAPE;
  if (shapeField) {
    const shapeColumnName = getResultColumnName(shapeField);
    const shapeInfo = deriveShapeScaleInfo(budgeted, shapeField);
    dotConfig.symbol = (d: any) => getSymbolForValue(d[shapeColumnName], shapeInfo);
    dotConfig.channels[shapeField.columnName] = {
      value: shapeColumnName,
      label: getFieldDisplayName(shapeField),
    };
    dotConfig.stroke = dotConfig.fill;
    dotConfig.fill = 'none';
    dotConfig.strokeWidth = 1.5;
  } else if (hasManualShapeOverride) {
    dotConfig.symbol = effectiveManualShape;
    dotConfig.stroke = dotConfig.fill;
    dotConfig.fill = 'none';
    dotConfig.strokeWidth = 1.5;
  }

  const cities = citiesInView(renderedView);
  const marks: Plot.PlotOptions['marks'] = [
    Plot.geo(world, {
      stroke: T.textMuted,
      strokeOpacity: outlineOpacity,
      fill: 'none',
    }),
  ];
  if (cities.length > 0) {
    marks.push(Plot.text(cities, {
      x: 'lon',
      y: 'lat',
      text: 'name',
      fontSize: 10,
      fill: T.textMuted,
      stroke: T.chartPlotBg,
      strokeWidth: 3,
      textAnchor: 'middle',
      dy: -6,
      pointerEvents: 'none',
    }));
  }
  marks.push(Plot.dot(budgeted, dotConfig));

  const plotOptions: Plot.PlotOptions = {
    projection: {
      type: DEFAULT_PROJECTION,
      domain: projectionDomain,
    },
    marks,
    r: { type: 'identity' } as any,
  };

  if (colorField && colorInfo) {
    if (colorInfo.kind === 'continuous') {
      plotOptions.color = {
        type: 'linear',
        domain: colorInfo.domain as [number, number],
        range: colorInfo.range,
        clamp: true,
        label: getFieldDisplayName(colorField),
      } as any;
    } else {
      plotOptions.color = {
        type: 'ordinal' as any,
        domain: colorInfo.domain as any[],
        range: colorInfo.range,
        label: getFieldDisplayName(colorField),
      } as any;
    }
  }

  (plotOptions as MapPlotOptionsMetadata).__mapAspectRatio = mapAspectRatio;
  (plotOptions as any).__hideExternalAxes = true;

  const geoAxis = (axis: 'x' | 'y') => ({
    rendered: axis === 'x'
      ? { min: renderedView[0], max: renderedView[2] }
      : { min: renderedView[1], max: renderedView[3] },
    svgRange: (width: number, height: number) =>
      projectedViewAxisRange(projectionDomain, renderedView, axis, width, height),
  });
  declareViewportAxis(plotOptions, 'x', { column: lonKey, extent: [homeBounds[0], homeBounds[2]], geo: geoAxis('x') });
  declareViewportAxis(plotOptions, 'y', { column: latKey, extent: [homeBounds[1], homeBounds[3]], geo: geoAxis('y') });

  (plotOptions as any).__customTooltip = {
    enabled: true,
    data: budgeted,
    getFields: createTooltipFieldsGetter(
      [
        { label: lonLabel, column: lonColumn },
        { label: latLabel, column: latColumn },
      ],
      colorField,
      sizeField || undefined,
      tooltipFields,
      undefined,
      facetFields,
      [shapeField || undefined],
    ),
  };

  if (shapeField || hasManualShapeOverride) {
    const hoverR = typeof dotConfig.r === 'function' ? defaultDotRadius : (dotConfig.r || defaultDotRadius);
    (plotOptions.marks as any[]).push(
      Plot.dot(budgeted, {
        x: lonColumn,
        y: latColumn,
        r: hoverR,
        fill: 'transparent',
        stroke: 'transparent',
      }),
    );
  }

  return plotOptions;
}

function createMapMessage(message: string): PlotResult {
  return {
    library: 'observable-plot',
    plots: [
      {
        id: 'map-message',
        title: '',
        options: buildMapFacetMessageOptions(message),
        position: { row: 0, col: 0 },
      },
    ],
    layout: {
      type: 'grid',
      columns: 1,
      rows: 1,
      columnSizes: ['fr'],
      rowSizes: ['fr'],
    },
  };
}

function filterMapFacetPlan(
  plan: FacetPlan | null,
  lonField: Field,
  latField: Field,
): FacetPlan | null {
  if (!plan) return null;
  return {
    rowFacetFields: plan.rowFacetFields.filter((f) => f.id !== latField.id),
    colFacetFields: plan.colFacetFields.filter((f) => f.id !== lonField.id),
  };
}

function createMapCellGenerator(
  context: ChartGenerationContext,
  lonField: Field,
  latField: Field,
  isFaceted: boolean,
): CellGenerator {
  return (
    cellData: any[],
    _cellContext: ChartGenerationContext,
    sharedDomains: SharedDomains,
    facetPosition: { row: number; col: number },
    facetCellContext?: FacetCellContext,
  ): CellResult => {
    const color = resolveContextColorChannel(context);
    const facetFields = facetCellContext
      ? [...facetCellContext.rowFacetFields, ...facetCellContext.colFacetFields]
      : [];
    const plotId = formatMapPlotId(facetPosition, isFaceted);

    const options = buildMapOptions({
      data: cellData,
      lonField,
      latField,
      color,
      sizeField: context.sizeField || null,
      sizeRange: context.sizeRange,
      manualSize: context.manualSize,
      sizeScaleData: context.queryResult.rows,
      shapeField: context.shapeField || null,
      manualShape: context.manualShape,
      tooltipFields: context.tooltipFields,
      facetFields,
      colorScaleInfo: sharedDomains.colorScale,
      extentMode: context.mapExtentMode ?? 'data',
      chartViewport: context.chartViewport,
      plotId,
    });

    return {
      plots: [
        {
          id: 'map',
          title: '',
          options: options as any,
          position: { row: 0, col: 0 },
        },
      ],
      columns: 1,
      rows: 1,
      columnSizes: ['fr'],
      rowSizes: ['fr'],
      minColumnSizes: [MAP_MIN_WIDTH_PX],
      minRowSizes: [MAP_MIN_HEIGHT_PX],
    };
  };
}

export function generateMapGrid(context: ChartGenerationContext): PlotResult {
  const picked = pickMapAxisFields(context.xFields, context.yFields);
  if (!picked) {
    return createMapMessage('Map needs one numeric longitude field on X and one numeric latitude field on Y.');
  }
  const { lonField, latField } = picked;

  const filteredPlan = filterMapFacetPlan(planFacets(context), lonField, latField);
  const isFaceted = !!(
    filteredPlan &&
    (filteredPlan.rowFacetFields.length > 0 || filteredPlan.colFacetFields.length > 0)
  );
  const cellGenerator = createMapCellGenerator(context, lonField, latField, isFaceted);

  if (isFaceted && filteredPlan) {
    return coordinateFacetedGrid({
      context,
      plan: filteredPlan,
      cellGenerator,
    });
  }

  const cell = cellGenerator(
    context.queryResult.rows,
    context,
    { measure: {}, numeric: {}, categorical: {}, colorScale: null },
    { row: 0, col: 0 },
  );

  return {
    library: 'observable-plot',
    plots: cell.plots,
    layout: {
      type: 'grid',
      columns: cell.columns,
      rows: cell.rows,
      columnSizes: cell.columnSizes || ['fr'],
      rowSizes: cell.rowSizes || ['fr'],
      minColumnSizes: cell.minColumnSizes,
      minRowSizes: cell.minRowSizes,
    },
  };
}
