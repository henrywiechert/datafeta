// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Map chart — point map with bundled country outlines.
 *
 * X = longitude, Y = latitude (WGS84) on a Mercator projection. Uses
 * Observable Plot projection + Plot.geo for outlines and Plot.dot for data marks.
 *
 * The map fills its cell: the projection, basemap and city names depend on
 * the frame size, so they are resolved at render (`__forFrame`, called by
 * ObservablePlot), the view widened to the frame's aspect ratio. Outlines and
 * city names are loaded on demand: the map draws without them, and
 * `__redrawWhen` has ObservablePlot draw again once they have arrived.
 *
 * Pan/zoom: each cell declares geo viewport axes under its own keys
 * (`cellViewportKey`), so facets pan independently, and narrows its
 * projection domain to the viewport itself (see viewport/chartViewport).
 */
import * as Plot from '@observablehq/plot';
import { ColorChannel, Field, MapViewBounds } from '../../types';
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
  filterValidGeoRows,
  formatMapPlotId,
  geoBoundsToMapSpace,
  MAP_SINGLE_PLOT_ID,
  MAP_WORLD_SPACE_BOUNDS,
  MapSpaceBounds,
  mapSpaceToGeoBounds,
  pickMapAxisFields,
} from '../../utils/mapUtils';
import { fitViewToFrame } from '../../utils/mapProjectionFit';
import { basemapPending, getBasemapLines } from '../../utils/mapBasemap';
import { citiesInView, citiesPending } from '../../utils/mapCities';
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

const DEFAULT_PROJECTION = 'mercator';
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
  /** Pan/zoom viewport; this cell's entries are keyed by `cellViewportKey(column, plotId)`. */
  chartViewport?: ChartViewport | null;
  /** Stable plot cell id matching gridModel plot ids. */
  plotId?: string;
}

/**
 * The view the cell asks for, in map space: its pan/zoom viewport, or the home
 * view. An axis without a usable entry keeps its home range.
 */
function resolveMapView(
  home: MapSpaceBounds,
  x: ViewportRange | undefined,
  y: ViewportRange | undefined,
): MapSpaceBounds {
  const pick = (range: ViewportRange | undefined, fallback: [number, number]): [number, number] =>
    range && Number.isFinite(range.min) && Number.isFinite(range.max) && range.max > range.min
      ? [range.min, range.max]
      : fallback;
  const [xMin, xMax] = pick(x, [home[0], home[2]]);
  const [yMin, yMax] = pick(y, [home[1], home[3]]);
  return [xMin, yMin, xMax, yMax];
}

/** Country borders, coasts and city names for the lon/lat region a frame shows. */
function mapContextMarks(frame: MapViewBounds, outlineOpacity: number): Plot.Markish[] {
  const marks: Plot.Markish[] = [
    Plot.geo(getBasemapLines(frame, frame), {
      stroke: T.textMuted,
      strokeOpacity: outlineOpacity,
      fill: 'none',
    }),
  ];
  const cities = citiesInView(frame);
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
  return marks;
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
  const homeSpace = geoBoundsToMapSpace(bounds);
  // The lat viewport key holds Mercator y, not degrees, so pan/zoom is linear on screen.
  const lonKey = cellViewportKey(lonColumn, plotId);
  const latKey = cellViewportKey(latColumn, plotId);
  const viewSpace = resolveMapView(homeSpace, chartViewport?.[lonKey], chartViewport?.[latKey]);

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

  const dataMarks: Plot.Markish[] = [Plot.dot(budgeted, dotConfig)];
  if (shapeField || hasManualShapeOverride) {
    // Invisible filled dots, so hollow symbols still catch the pointer.
    const hoverR = typeof dotConfig.r === 'function' ? defaultDotRadius : (dotConfig.r || defaultDotRadius);
    dataMarks.push(
      Plot.dot(budgeted, {
        x: lonColumn,
        y: latColumn,
        r: hoverR,
        fill: 'transparent',
        stroke: 'transparent',
      }),
    );
  }

  const plotOptions: Plot.PlotOptions = {
    // No margin: the projection fills the frame (see fitViewToFrame).
    margin: 0,
    // Until __forFrame fits it to the frame size: the view alone, no basemap.
    projection: { type: DEFAULT_PROJECTION, domain: boundsToProjectionDomain(mapSpaceToGeoBounds(viewSpace)) },
    marks: dataMarks,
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

  (plotOptions as any).__hideExternalAxes = true;
  (plotOptions as any).__forFrame = (width: number, height: number): Partial<Plot.PlotOptions> => {
    const frame = mapSpaceToGeoBounds(fitViewToFrame(viewSpace, height / width));
    const pending = [basemapPending(frame), citiesPending()].filter((load) => load !== null);
    return {
      projection: { type: DEFAULT_PROJECTION, domain: boundsToProjectionDomain(frame) },
      marks: [...mapContextMarks(frame, outlineOpacity), ...dataMarks],
      ...(pending.length > 0 && { __redrawWhen: Promise.all(pending) }),
    };
  };

  const axisRange = (region: MapSpaceBounds, axis: 'x' | 'y'): ViewportRange =>
    axis === 'x' ? { min: region[0], max: region[2] } : { min: region[1], max: region[3] };
  const geoAxis = (axis: 'x' | 'y') => ({
    drawn: (width: number, height: number) => axisRange(fitViewToFrame(viewSpace, height / width), axis),
    home: (width: number, height: number) => axisRange(fitViewToFrame(homeSpace, height / width), axis),
  });
  const [worldX0, worldY0, worldX1, worldY1] = MAP_WORLD_SPACE_BOUNDS;
  declareViewportAxis(plotOptions, 'x', { column: lonKey, extent: [worldX0, worldX1], geo: geoAxis('x') });
  declareViewportAxis(plotOptions, 'y', { column: latKey, extent: [worldY0, worldY1], geo: geoAxis('y') });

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
