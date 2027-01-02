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
 * Binned map: bins hold lower bin edges and are drawn at their centres
 * (`centreMapBins`). Either the user binned lon/lat (binned virtual columns on
 * X/Y), or the map's query binned them itself (`viewSpec.mapBinning`: hidden
 * bin columns, see viewPlanner/mapBinning).
 *
 * Points on regions: with a field on Regions too, the regions are filled under
 * the points from their own query (`context.mapRegionLayer`, see
 * viewPlanner/mapRegionLayer). The Fill by field (`context.regionFill`) fills
 * the regions with literal colours, so Color keeps the plot's colour scale
 * for the points, as on a plain point map.
 *
 * Pan/zoom: each cell declares geo viewport axes under its own keys
 * (`cellViewportKey`), so facets pan independently, and narrows its
 * projection domain to the viewport itself (see viewport/chartViewport).
 */
import * as Plot from '@observablehq/plot';
import { ColorChannel, Field } from '../../types';
import {
  DEFAULT_CHART_COLOR,
  MAP_MIN_HEIGHT_PX,
  MAP_MIN_WIDTH_PX,
  SIZE_DEFAULTS_BY_CHART_TYPE,
} from '../../config/chartLayoutConfig';
import { getResultColumnName, getFieldDisplayName } from '../../utils/fieldUtils';
import {
  centreMapBins,
  computeGeoBounds,
  filterValidGeoRows,
  formatMapPlotId,
  geoBoundsToMapSpace,
  MAP_SINGLE_PLOT_ID,
  MAP_WORLD_SPACE_BOUNDS,
  pickMapAxisFields,
} from '../../utils/mapUtils';
import type { MapSpaceBounds } from '../../utils/mapUtils';
import { binWidthOf } from '../../utils/binningUtils';
import { getMapTileConfig, type MapTileConfig } from '../../utils/mapTiles';
import { applyScatterPointBudget } from './scatterChart';
import { cellViewportKey } from '../viewport/chartViewport';
import { MAP_BIN_LAT_COLUMN, MAP_BIN_LON_COLUMN } from '../../viewPlanner/mapBinning';
import type { ChartViewport, ViewportRange } from '../viewport/chartViewport';
import {
  addMapFrame,
  buildMapFacetMessageOptions,
  MAP_EMPTY_VIEW_NOTE,
  mapColorScaleOptions,
  viewportOnlyView,
} from './mapFrame';
import { cellNoteMark } from '../utils/cellNote';
import { buildChoroplethOptions, createRegionFillLayer, type RegionFillInput } from './mapChoropleth';
import { T } from '../../theme/tokens';
import { filterRowsByFacets } from '../faceting/facetUtils';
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

export { MAP_EMPTY_VIEW_NOTE };

/** Points over region fills: one colour that stands out from any fill, with a light halo. */
export const MAP_POINTS_ON_REGIONS_COLOR = T.textInk;
export const MAP_REGIONS_LOADING_NOTE = 'Loading regions…';
export const MAP_REGIONS_FAILED_NOTE = 'Regions could not be loaded';

/** Union of two map-space boxes; either may be missing. */
function unionSpace(a: MapSpaceBounds | null, b: MapSpaceBounds | null): MapSpaceBounds | null {
  if (!a || !b) return a ?? b;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Facet cells share one query, so zooming one does not fetch finer data. */
export const MAP_FACET_ZOOM_NOTE = 'Zoom does not refine data in faceted maps';

/** Whether the cell's pan/zoom view is clearly smaller than its home view. */
function isZoomedIn(x: ViewportRange | undefined, y: ViewportRange | undefined, home: MapSpaceBounds): boolean {
  const view = viewportOnlyView(x, y);
  return !!view && view[2] - view[0] < (home[2] - home[0]) * 0.9;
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
  /** Bin width when the lon / lat field is binned: values are bin lower edges. */
  lonBinWidth?: number | null;
  latBinWidth?: number | null;
  /** Row columns holding lon / lat when not the fields' own (the query's hidden bin columns). */
  lonDataColumn?: string;
  latDataColumn?: string;
  /** Small note in the cell's corner, e.g. the bin width. */
  note?: string;
  /** The map has facet cells: they share one query, which a zoom does not refine. */
  faceted?: boolean;
  /** Raster tiles instead of the country outlines and city names; null = outlines. */
  tiles?: MapTileConfig | null;
  /**
   * The map has a field on Regions too: the points get a light halo, and
   * without a Color field one dark colour, also while the regions' rows are
   * not there yet.
   */
  overRegions?: boolean;
  /** Regions filled under the points, once their rows are there. */
  regions?: Omit<RegionFillInput, 'tiles' | 'noteLine' | 'underPoints'> | null;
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
    lonBinWidth = null,
    latBinWidth = null,
    note,
    faceted = false,
    tiles = null,
    regions = null,
  } = input;
  const overRegions = input.overRegions || !!regions;

  // Viewport keys stay on the fields' columns, so a view survives switching
  // between points and bins; the rows may hold lon/lat under other columns.
  const lonKeyColumn = getResultColumnName(lonField);
  const latKeyColumn = getResultColumnName(latField);
  const lonColumn = input.lonDataColumn ?? lonKeyColumn;
  const latColumn = input.latDataColumn ?? latKeyColumn;
  const lonLabel = getFieldDisplayName(lonField);
  const latLabel = getFieldDisplayName(latField);
  const colorField = color?.field || undefined;

  // Dots are positioned by xColumn / yColumn: the bin centres for a binned field.
  const positioned = centreMapBins(data, lonColumn, latColumn, lonBinWidth, latBinWidth);
  const { lonColumn: xColumn, latColumn: yColumn } = positioned;
  const clean = filterValidGeoRows(positioned.rows, xColumn, yColumn);
  const bounds = computeGeoBounds(clean, xColumn, yColumn);
  // The lat viewport key holds Mercator y, not degrees, so pan/zoom is linear on screen.
  const lonKey = cellViewportKey(lonKeyColumn, plotId);
  const latKey = cellViewportKey(latKeyColumn, plotId);
  // Zoomed into an area without data (a region query can return no rows):
  // still draw the map of that view, so it can be panned and zoomed out of.
  const emptyView = bounds ? null : viewportOnlyView(chartViewport?.[lonKey], chartViewport?.[latKey]);
  if (!bounds && !emptyView && !regions) {
    return buildMapFacetMessageOptions();
  }

  const budgeted = applyScatterPointBudget(clean, colorField);
  const pointsHome = bounds ? geoBoundsToMapSpace(bounds) : emptyView;
  const homeSpace = pointsHome ?? MAP_WORLD_SPACE_BOUNDS;
  const zoomedFacet = faceted && isZoomedIn(chartViewport?.[lonKey], chartViewport?.[latKey], homeSpace);
  const shownNote = [emptyView ? MAP_EMPTY_VIEW_NOTE : null, note, zoomedFacet ? MAP_FACET_ZOOM_NOTE : null]
    .filter(Boolean)
    .join(' · ');

  const dotConfig: any = {
    x: xColumn,
    y: yColumn,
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
  } else if (overRegions) {
    dotConfig.fill = MAP_POINTS_ON_REGIONS_COLOR;
  } else {
    dotConfig.fill = color?.manual || DEFAULT_CHART_COLOR;
  }
  if (overRegions) {
    dotConfig.stroke = T.chartHalo;
    dotConfig.strokeWidth = 1;
  }

  const defaultDotRadius = manualSize ?? SIZE_DEFAULTS_BY_CHART_TYPE.map;
  // All rows of the chart, so size and shape are the same in every facet and match the legends.
  const scaleRows = Array.isArray(sizeScaleData) && sizeScaleData.length > 0 ? sizeScaleData : clean;
  if (sizeField && sizeRange) {
    const sizeScale = createSizeScale(scaleRows, sizeField, sizeRange, defaultDotRadius);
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
    const shapeInfo = deriveShapeScaleInfo(scaleRows, shapeField);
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
        x: xColumn,
        y: yColumn,
        r: hoverR,
        fill: 'transparent',
        stroke: 'transparent',
      }),
    );
  }

  if (shownNote) dataMarks.push(cellNoteMark(shownNote));

  // The tooltip resolves a hovered mark by its index in the mark's data: the
  // dots index `budgeted`, the region fills this array, which starts with the
  // same points and gets the regions appended once they resolve.
  const tooltipData: any[] = regions ? [...budgeted] : budgeted;
  const regionLayer = regions
    ? createRegionFillLayer({ ...regions, tiles, noteLine: shownNote ? 1 : 0, underPoints: true }, tooltipData)
    : null;

  const plotOptions: Plot.PlotOptions = { marks: dataMarks };
  if (colorField && colorInfo) plotOptions.color = mapColorScaleOptions(colorField, colorInfo);
  addMapFrame(plotOptions, {
    home: () => unionSpace(pointsHome, regionLayer?.home() ?? null) ?? MAP_WORLD_SPACE_BOUNDS,
    xKey: lonKey,
    yKey: latKey,
    chartViewport,
    dataMarks: (frame) => {
      if (!regionLayer) return { marks: dataMarks };
      const { fills, notes, pending } = regionLayer.draw(frame);
      return { fills, marks: [...dataMarks, ...notes], pending };
    },
    tiles,
    outlineOpacity,
  });
  const pointFields = createTooltipFieldsGetter(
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
  );
  (plotOptions as any).__customTooltip = {
    enabled: true,
    data: tooltipData,
    getFields: regionLayer
      ? (d: any) => (regionLayer.isRegion(d) ? regionLayer.tooltipFields(d) : pointFields(d))
      : pointFields,
  };

  return plotOptions;
}

export const MAP_NEEDS_FIELDS_MESSAGE =
  'Map needs a numeric longitude field on X and latitude field on Y, or a field of country or region names or codes on Regions.';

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

/** The facet plan without the lon/lat fields, which the map draws itself. */
function filterMapFacetPlan(
  plan: FacetPlan | null,
  rowField: Field,
  colField: Field,
): FacetPlan | null {
  if (!plan) return null;
  return {
    rowFacetFields: plan.rowFacetFields.filter((f) => f.id !== rowField.id),
    colFacetFields: plan.colFacetFields.filter((f) => f.id !== colField.id),
  };
}

function mapCellResult(options: Plot.PlotOptions): CellResult {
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
}

const mapTiles = (context: ChartGenerationContext) =>
  context.mapParams?.basemap === 'outlines' ? null : getMapTileConfig();

/** Degrees, without float noise from the nice-number step (0.30000000000000004). */
function formatDegrees(value: number): string {
  return `${Number(value.toPrecision(6))}°`;
}

/** "Binned 0.5°", or per axis when they differ; undefined when nothing is binned. */
export function mapBinNote(lonBinWidth: number | null, latBinWidth: number | null): string | undefined {
  if (lonBinWidth !== null && lonBinWidth === latBinWidth) return `Binned ${formatDegrees(lonBinWidth)}`;
  const parts = [
    lonBinWidth !== null ? `lon ${formatDegrees(lonBinWidth)}` : null,
    latBinWidth !== null ? `lat ${formatDegrees(latBinWidth)}` : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? `Binned ${parts.join(', ')}` : undefined;
}

/**
 * Bin width when the rows come from the map's own binned query, else null. Read
 * from the rows, not only the spec: after a switch between points and bins the
 * rows on screen can still be the other mode's until the new query returns.
 */
function queryBinWidth(context: ChartGenerationContext): number | null {
  const width = context.viewSpec?.mapBinning?.width ?? null;
  const first = context.queryResult.rows?.[0];
  return width !== null && first && MAP_BIN_LON_COLUMN in first ? width : null;
}

/**
 * Region fills under a map's points: the layer's rows once its query is back,
 * else the note saying why there are none yet. Undefined without a Regions field.
 */
function pointsRegionLayer(
  context: ChartGenerationContext,
): { regionField: Field; rows: any[]; colorScaleInfo: ColorScaleInfo | null } | { note: string } | undefined {
  const { regionField } = context;
  if (!regionField) return undefined;
  const layer = context.mapRegionLayer;
  if (layer?.status === 'failed') return { note: MAP_REGIONS_FAILED_NOTE };
  if (layer?.status !== 'ready') return { note: MAP_REGIONS_LOADING_NOTE };
  const fill = regionFillChannel(context);
  return {
    regionField,
    rows: layer.rows,
    // One scale for all cells, from the regions' values.
    colorScaleInfo: fill.field ? deriveColorScaleInfo(layer.rows, fill) : null,
  };
}

/** The Fill by channel of a map with points on regions; no field without one. */
function regionFillChannel(context: ChartGenerationContext): ColorChannel {
  return context.regionFill ?? { field: null, scheme: '', bias: 0, reversed: false, manual: '' };
}

function createMapCellGenerator(
  context: ChartGenerationContext,
  lonField: Field,
  latField: Field,
  isFaceted: boolean,
  planned: boolean,
): CellGenerator {
  const queryWidth = queryBinWidth(context);
  const lonBinWidth = queryWidth ?? binWidthOf(lonField, context.virtualColumns);
  const latBinWidth = queryWidth ?? binWidthOf(latField, context.virtualColumns);
  const binNote = mapBinNote(lonBinWidth, latBinWidth);
  const regionLayer = pointsRegionLayer(context);
  const regionLayerNote = regionLayer && 'note' in regionLayer ? regionLayer.note : undefined;
  const note = [binNote, regionLayerNote].filter(Boolean).join(' · ') || undefined;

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
    const plotId = formatMapPlotId(facetPosition, isFaceted, facetCellContext);
    const regions = regionLayer && 'rows' in regionLayer
      ? {
          rows: facetCellContext
            ? filterRowsByFacets(
                regionLayer.rows,
                facetCellContext.rowFacetFields,
                facetCellContext.rowValues,
                facetCellContext.colFacetFields,
                facetCellContext.colValues,
              )
            : regionLayer.rows,
          allRows: regionLayer.rows,
          regionField: regionLayer.regionField,
          regionSetting: context.mapParams?.regionLevel ?? 'auto',
          shapeSetId: context.mapParams?.shapeSetId ?? null,
          color: regionFillChannel(context),
          colorScaleInfo: regionLayer.colorScaleInfo,
          facetFields,
        }
      : null;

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
      lonBinWidth,
      latBinWidth,
      ...(queryWidth !== null && { lonDataColumn: MAP_BIN_LON_COLUMN, latDataColumn: MAP_BIN_LAT_COLUMN }),
      note,
      faceted: planned,
      tiles: mapTiles(context),
      overRegions: !!regionLayer,
      regions,
    });
    return mapCellResult(options);
  };
}

function createChoroplethCellGenerator(
  context: ChartGenerationContext,
  regionField: Field,
  isFaceted: boolean,
): CellGenerator {
  return (cellData, _cellContext, sharedDomains, facetPosition, facetCellContext) => {
    const facetFields = facetCellContext
      ? [...facetCellContext.rowFacetFields, ...facetCellContext.colFacetFields]
      : [];
    const options = buildChoroplethOptions({
      rows: cellData,
      allRows: context.queryResult.rows,
      regionField,
      regionSetting: context.mapParams?.regionLevel ?? 'auto',
      shapeSetId: context.mapParams?.shapeSetId ?? null,
      color: resolveContextColorChannel(context),
      colorScaleInfo: sharedDomains.colorScale,
      tooltipFields: context.tooltipFields,
      facetFields,
      chartViewport: context.chartViewport,
      plotId: formatMapPlotId(facetPosition, isFaceted, facetCellContext),
      tiles: mapTiles(context),
    });
    return mapCellResult(options);
  };
}

/** Distinct combinations of the plan's facet values in the result: the cells the grid will have. */
function facetCellCount(context: ChartGenerationContext, plan: FacetPlan): number {
  const columns = [...plan.rowFacetFields, ...plan.colFacetFields].map(getResultColumnName);
  const seen = new Set<string>();
  for (const row of context.queryResult.rows) {
    seen.add(JSON.stringify(columns.map((column) => row?.[column] ?? null)));
    if (seen.size > 1) break;
  }
  return seen.size;
}

/**
 * One map cell, or a facet grid of them. `createCellGenerator` gets whether
 * the map has several cells (so per-cell viewport keys and zoom-wheel rules
 * apply), and whether it is planned with facets at all (its query is then
 * shared by the cells, so a zoom does not refine it): a facet field filtered
 * down to one value leaves a single cell, which is a plain map in use.
 */
function layoutMapCells(
  context: ChartGenerationContext,
  plan: FacetPlan | null,
  createCellGenerator: (isFaceted: boolean, planned: boolean) => CellGenerator,
): PlotResult {
  const planned = !!(plan && (plan.rowFacetFields.length > 0 || plan.colFacetFields.length > 0));
  const isFaceted = planned && facetCellCount(context, plan!) > 1;
  const cellGenerator = createCellGenerator(isFaceted, planned);

  if (planned && plan) {
    return coordinateFacetedGrid({ context, plan, cellGenerator });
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

/**
 * The facets a map draws as cells: the facet plan without the lon/lat fields,
 * which the map draws itself. The region field is on its own shelf, so every
 * discrete field on X/Y is a facet. Null when the fields give no map.
 */
export function planMapFacets(context: ChartGenerationContext): FacetPlan | null {
  const picked = pickMapAxisFields(context.xFields, context.yFields, context.virtualColumns);
  if (picked) return filterMapFacetPlan(planFacets(context), picked.latField, picked.lonField);
  return context.regionField ? planFacets(context) : null;
}

export function generateMapGrid(context: ChartGenerationContext): PlotResult {
  const picked = pickMapAxisFields(context.xFields, context.yFields, context.virtualColumns);
  if (picked) {
    const { lonField, latField } = picked;
    return layoutMapCells(
      context,
      filterMapFacetPlan(planFacets(context), latField, lonField),
      (isFaceted, planned) => createMapCellGenerator(context, lonField, latField, isFaceted, planned),
    );
  }

  const { regionField } = context;
  if (!regionField) {
    return createMapMessage(MAP_NEEDS_FIELDS_MESSAGE);
  }
  return layoutMapCells(
    context,
    planFacets(context),
    (isFaceted) => createChoroplethCellGenerator(context, regionField, isFaceted),
  );
}
