// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * What every map cell shares, points or regions: the Mercator projection fitted
 * to the frame at render (`__forFrame`, called by ObservablePlot), the basemap
 * (outlines and city names, or raster tiles) around the data marks, the geo
 * viewport axes for pan/zoom, the colour scale, and the note in the corner.
 *
 * A cell gives its home view and data marks as functions: a choropleth knows
 * them only once its regions and shapes have loaded, and returns the load as
 * `pending`, which becomes `__redrawWhen`.
 */
import * as Plot from '@observablehq/plot';
import { Field, MapViewBounds } from '../../types';
import { getFieldDisplayName } from '../../utils/fieldUtils';
import { T } from '../../theme/tokens';
import {
  boundsToProjectionDomain,
  MAP_WORLD_SPACE_BOUNDS,
  MapSpaceBounds,
  mapSpaceToGeoBounds,
} from '../../utils/mapUtils';
import { fitViewToFrame } from '../../utils/mapProjectionFit';
import { basemapPending, getBasemapLines } from '../../utils/mapBasemap';
import { citiesInView, citiesPending } from '../../utils/mapCities';
import { tileLayerMark, tilesForFrame, type MapTileConfig } from '../../utils/mapTiles';
import { declareViewportAxis } from '../viewport/chartViewport';
import type { ChartViewport, ViewportRange } from '../viewport/chartViewport';
import type { ColorScaleInfo } from '../utils/colorSchemeUtils';

const DEFAULT_PROJECTION = 'mercator';

export const MAP_EMPTY_FACET_MESSAGE = 'No coordinates';
export const MAP_EMPTY_VIEW_NOTE = 'No data in this view';

export function buildMapFacetMessageOptions(message: string = MAP_EMPTY_FACET_MESSAGE): Plot.PlotOptions {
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

/**
 * The view the cell asks for, in map space: its pan/zoom viewport, or the home
 * view. An axis without a usable entry keeps its home range.
 */
export function resolveMapView(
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

/** The pan/zoom view when both axes have one, else null. */
export function viewportOnlyView(x: ViewportRange | undefined, y: ViewportRange | undefined): MapSpaceBounds | null {
  const usable = (r: ViewportRange | undefined) => !!r && Number.isFinite(r.min) && Number.isFinite(r.max) && r.max > r.min;
  return usable(x) && usable(y) ? [x!.min, y!.min, x!.max, y!.max] : null;
}

/** Country borders, coasts and city names for the lon/lat region a frame shows. */
function mapContextMarks(frame: MapViewBounds, outlineOpacity: number): Plot.Markish[] {
  const marks: Plot.Markish[] = [
    Plot.geo(getBasemapLines(frame, frame), {
      stroke: T.textMuted,
      strokeOpacity: outlineOpacity,
      fill: 'none',
      // Borders drawn over a choropleth's regions must not take their hover.
      pointerEvents: 'none',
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

/** A credit (tile provider, shape source) in the cell's bottom-right corner. */
export function mapCreditMark(credit: string): Plot.Markish {
  return Plot.text([credit], {
    frameAnchor: 'bottom-right',
    dx: -4,
    dy: -4,
    fontSize: 9,
    fill: T.textMuted,
    stroke: T.chartPlotBg,
    strokeWidth: 3,
    textAnchor: 'end',
    pointerEvents: 'none',
  });
}

function tileAttributionMarks(tiles: MapTileConfig): Plot.Markish[] {
  return tiles.attribution ? [mapCreditMark(tiles.attribution)] : [];
}

/** Height of a line of corner notes. */
const MAP_NOTE_LINE_PX = 14;

/**
 * Small note in the cell's bottom-left corner (bin width, empty view, values
 * not shown). With `title`, hovering the note shows that text. `line` stacks
 * notes from different sources: 0 is the bottom line.
 */
export function mapNoteMark(note: string, title?: string, line = 0): Plot.Markish {
  return Plot.text([note], {
    frameAnchor: 'bottom-left',
    dx: 6,
    dy: -6 - line * MAP_NOTE_LINE_PX,
    fontSize: 10,
    fill: T.textMuted,
    stroke: T.chartPlotBg,
    strokeWidth: 3,
    textAnchor: 'start',
    ...(title ? { title: () => title } : { pointerEvents: 'none' }),
  });
}

/** The map's colour scale for a colour field (continuous or categorical). */
export function mapColorScaleOptions(colorField: Field, colorInfo: ColorScaleInfo): Plot.ScaleOptions {
  if (colorInfo.kind === 'continuous') {
    return {
      type: 'linear',
      domain: colorInfo.domain as [number, number],
      range: colorInfo.range,
      clamp: true,
      label: getFieldDisplayName(colorField),
    } as any;
  }
  return {
    type: 'ordinal' as any,
    domain: colorInfo.domain as any[],
    range: colorInfo.range,
    label: getFieldDisplayName(colorField),
  } as any;
}

/** Marks of a cell for the lon/lat region a frame shows; `pending` while something it needs loads. */
export interface MapFrameMarks {
  /** Under the basemap's borders and city names (region fills). */
  fills?: Plot.Markish[];
  /** Over the basemap (dots, notes). */
  marks: Plot.Markish[];
  pending?: Promise<unknown> | null;
}

export interface MapFrameSpec {
  /** Home view in map space; read at every draw (a choropleth knows it once its regions load). */
  home: () => MapSpaceBounds;
  /** Viewport keys of the cell's two geo axes. */
  xKey: string;
  yKey: string;
  chartViewport: ChartViewport | null;
  dataMarks: (frame: MapViewBounds) => MapFrameMarks;
  tiles: MapTileConfig | null;
  outlineOpacity: number;
}

/**
 * Completes a map cell's plot options: the initial projection, `__forFrame`
 * (projection fitted to the frame, basemap or tiles, data marks), and the geo
 * viewport axes pan/zoom uses.
 */
export function addMapFrame(plotOptions: Plot.PlotOptions, spec: MapFrameSpec): Plot.PlotOptions {
  const { home, xKey, yKey, chartViewport, dataMarks, tiles, outlineOpacity } = spec;
  const view = () => resolveMapView(home(), chartViewport?.[xKey], chartViewport?.[yKey]);

  // No margin: the projection fills the frame (see fitViewToFrame).
  plotOptions.margin = 0;
  // Until __forFrame fits it to the frame size: the view alone, no basemap.
  plotOptions.projection = { type: DEFAULT_PROJECTION, domain: boundsToProjectionDomain(mapSpaceToGeoBounds(view())) };
  plotOptions.r = { type: 'identity' } as any;
  (plotOptions as any).__hideExternalAxes = true;

  (plotOptions as any).__forFrame = (width: number, height: number): Partial<Plot.PlotOptions> => {
    const frameSpace = fitViewToFrame(view(), height / width);
    const frame = mapSpaceToGeoBounds(frameSpace);
    const projection = { type: DEFAULT_PROJECTION, domain: boundsToProjectionDomain(frame) };
    const { fills = [], marks, pending: dataPending } = dataMarks(frame);
    if (tiles) {
      // Tiles carry their own borders and place names: no outlines or cities.
      return {
        projection,
        marks: [tileLayerMark(tilesForFrame(frameSpace, width, height, tiles)), ...fills, ...marks, ...tileAttributionMarks(tiles)],
        ...(dataPending && { __redrawWhen: dataPending }),
      };
    }
    const pending = [basemapPending(frame), citiesPending(), dataPending ?? null].filter((load) => load !== null);
    return {
      projection,
      marks: [...fills, ...mapContextMarks(frame, outlineOpacity), ...marks],
      ...(pending.length > 0 && { __redrawWhen: Promise.all(pending) }),
    };
  };

  const axisRange = (region: MapSpaceBounds, axis: 'x' | 'y'): ViewportRange =>
    axis === 'x' ? { min: region[0], max: region[2] } : { min: region[1], max: region[3] };
  const geoAxis = (axis: 'x' | 'y') => ({
    drawn: (width: number, height: number) => axisRange(fitViewToFrame(view(), height / width), axis),
    home: (width: number, height: number) => axisRange(fitViewToFrame(home(), height / width), axis),
    fit: (width: number, height: number, x: ViewportRange | undefined, y: ViewportRange | undefined) =>
      axisRange(fitViewToFrame(resolveMapView(home(), x, y), height / width), axis),
  });
  const [worldX0, worldY0, worldX1, worldY1] = MAP_WORLD_SPACE_BOUNDS;
  declareViewportAxis(plotOptions, 'x', { column: xKey, extent: [worldX0, worldX1], geo: geoAxis('x') });
  declareViewportAxis(plotOptions, 'y', { column: yKey, extent: [worldY0, worldY1], geo: geoAxis('y') });
  return plotOptions;
}
