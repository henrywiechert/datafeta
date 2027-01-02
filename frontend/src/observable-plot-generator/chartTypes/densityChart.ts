// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { DEFAULT_CHART_COLOR } from '../../config/chartLayoutConfig';
import { ColorChannel, DEFAULT_DENSITY_PARAMS, DensityParams, Field } from '../../types';
import { getResultColumnName } from '../../utils/fieldUtils';
import { computeKde1d, Kde1dOptions, Kde1dPoint } from '../../utils/kde1d';
import { ColorScaleInfo, buildPlotColorScaleOptions, deriveColorScaleInfo, resolveContextColorChannel } from '../utils/colorSchemeUtils';
import { attachLineDomainMetadata, attachLineDomainReceiver } from './lineChart/domains';
import { T } from '../../theme/tokens';

export interface DensityBuildParams {
  data: any[];
  valueColumn: string;
  valueLabel: string;
  color?: ColorChannel;
  densityParams?: DensityParams;
  colorScaleInfo?: ColorScaleInfo | null;
  /** X domain shared with other cells; has to contain the values. Without it, the axis fits the curves. */
  xDomain?: [number, number];
}

interface DensitySeries {
  points: Kde1dPoint[];
  stroke?: string;
  category?: any;
}

function resolveKdeOptions(params: Required<Pick<DensityParams, 'bandwidth' | 'thresholds'>>) {
  // Bandwidth slider (default 20) acts as a smoothing multiplier on Scott's rule.
  const bandwidthMultiplier = params.bandwidth / 20;
  // Thresholds slider controls curve resolution (points along x).
  const points = Math.max(30, params.thresholds * 5);
  return { bandwidthMultiplier, points };
}

function buildDensitySeries(
  data: any[],
  valueColumn: string,
  colorField: Field | undefined,
  colorColumnName: string | undefined,
  kdeOptions: Kde1dOptions,
): DensitySeries[] {
  if (colorField?.flavour === 'discrete' && colorColumnName) {
    const groups = new Map<any, any[]>();
    for (const row of data) {
      const cat = row[colorColumnName];
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat)!.push(row);
    }
    return Array.from(groups.entries()).map(([category, rows]) => ({
      category,
      stroke: colorColumnName,
      points: computeKde1d(
        rows.map((row) => row[valueColumn] as number),
        kdeOptions,
      ),
    }));
  }

  return [{
    points: computeKde1d(
      data.map((row) => row[valueColumn] as number),
      kdeOptions,
    ),
  }];
}

/** All values of all cells are the same if the ends are equal; an axis needs some width. */
function widenEqualEnds([min, max]: [number, number]): [number, number] {
  return min < max ? [min, max] : [min - 1, max + 1];
}

/** The curve with its zero density drawn up to both ends of the axis. */
function extendToDomain(points: Kde1dPoint[], [min, max]: [number, number]): Kde1dPoint[] {
  if (points.length === 0) return points;
  return [
    ...(points[0].x > min ? [{ x: min, y: 0 }] : []),
    ...points,
    ...(points[points.length - 1].x < max ? [{ x: max, y: 0 }] : []),
  ];
}

function buildSeriesMarks(
  series: DensitySeries[],
  params: Required<Pick<DensityParams, 'filled' | 'opacity' | 'strokeWidth'>>,
  fallbackColor: string,
  colorColumnName?: string,
): { marks: Plot.Markish[]; curveData?: any[] } {
  const { filled, opacity, strokeWidth } = params;
  const marks: Plot.Markish[] = [];

  if (colorColumnName) {
    const curveData = series.flatMap((s) =>
      s.points.map((p) => ({ ...p, [colorColumnName]: s.category })),
    );
    if (curveData.length === 0) return { marks };

    marks.push(Plot.line(curveData, {
      x: 'x',
      y: 'y',
      stroke: colorColumnName,
      strokeWidth,
      z: colorColumnName,
      className: 'overlay-no-tooltip',
    }));

    if (filled) {
      marks.push(Plot.areaY(curveData, {
        x: 'x',
        y: 'y',
        fill: colorColumnName,
        fillOpacity: opacity,
        z: colorColumnName,
        className: 'overlay-no-tooltip',
      }));
    }
    return { marks, curveData };
  }

  for (const s of series) {
    if (s.points.length === 0) continue;
    marks.push(Plot.line(s.points, {
      x: 'x',
      y: 'y',
      stroke: fallbackColor,
      strokeWidth,
      className: 'overlay-no-tooltip',
    }));

    if (filled) {
      marks.push(Plot.areaY(s.points, {
        x: 'x',
        y: 'y',
        fill: fallbackColor,
        fillOpacity: opacity,
        className: 'overlay-no-tooltip',
      }));
    }
  }

  return { marks };
}

/**
 * Build Observable Plot options for a pairplot-style 1D KDE curve.
 * X-axis: field values; Y-axis: estimated density (smooth line/area).
 */
export function buildDensityOptions(params: DensityBuildParams): Plot.PlotOptions {
  const {
    data,
    valueColumn,
    valueLabel,
    densityParams,
    colorScaleInfo,
  } = params;
  const xDomain = params.xDomain && widenEqualEnds(params.xDomain);
  const color = resolveContextColorChannel(params as any);
  const colorField = color.field ?? undefined;
  const manualColor = color.manual || undefined;

  const resolvedParams = {
    bandwidth: densityParams?.bandwidth ?? DEFAULT_DENSITY_PARAMS.bandwidth!,
    thresholds: densityParams?.thresholds ?? DEFAULT_DENSITY_PARAMS.thresholds!,
    filled: densityParams?.filled ?? DEFAULT_DENSITY_PARAMS.filled!,
    opacity: densityParams?.opacity ?? DEFAULT_DENSITY_PARAMS.opacity!,
    strokeWidth: densityParams?.strokeWidth ?? DEFAULT_DENSITY_PARAMS.strokeWidth!,
  };

  const clean = data.filter((row) => Number.isFinite(row[valueColumn]));

  const densityAxis = { label: 'Density', grid: true, tickFormat: () => '' };

  if (clean.length === 0) {
    const emptyOptions: Plot.PlotOptions = {
      // The shared axes are drawn from the first cell of a column or row, also if that is empty.
      ...(xDomain && { x: { label: valueLabel, domain: xDomain }, y: { ...densityAxis } as any }),
      marks: [
        Plot.text([data.length > 0 ? 'No numeric values for density estimate' : 'No data available.'], {
          frameAnchor: 'middle',
          fontSize: 14,
          fill: T.textMuted,
        }),
      ],
    };
    attachLineDomainReceiver({ plotOptions: emptyOptions, axis: 'y', column: valueColumn });
    return emptyOptions;
  }

  const colorColumnName = colorField ? getResultColumnName(colorField) : undefined;
  const colorInfo = colorField
    ? colorScaleInfo || deriveColorScaleInfo(clean, color)
    : null;
  const fallbackColor = manualColor || DEFAULT_CHART_COLOR;

  const kdeOptions = { ...resolveKdeOptions(resolvedParams), extent: xDomain };
  const series = buildDensitySeries(clean, valueColumn, colorField, colorColumnName, kdeOptions);

  const allPoints = series.flatMap((s) => s.points);
  if (allPoints.length === 0) {
    return {
      marks: [
        Plot.text(['Unable to compute density curve'], {
          frameAnchor: 'middle',
          fontSize: 14,
          fill: T.textMuted,
        }),
      ],
    };
  }

  const xMin = Math.min(...allPoints.map((p) => p.x));
  const xMax = Math.max(...allPoints.map((p) => p.x));
  const yMax = Math.max(...allPoints.map((p) => p.y));

  const yDomain: [number, number] = [0, yMax * 1.05];

  const { marks, curveData } = buildSeriesMarks(
    xDomain ? series.map((s) => ({ ...s, points: extendToDomain(s.points, xDomain) })) : series,
    resolvedParams,
    fallbackColor,
    colorField?.flavour === 'discrete' ? colorColumnName : undefined,
  );

  const plotOptions: Plot.PlotOptions = {
    x: {
      label: valueLabel,
      grid: true,
      domain: xDomain ?? [xMin, xMax],
    } as any,
    y: {
      ...densityAxis,
      domain: yDomain,
    } as any,
    marks,
  };
  // The curves bind their points, not the query's rows; the color legend finds their category here.
  if (curveData) (plotOptions as any).__seriesHighlightData = curveData;

  // Facet cells share the highest peak per field, unless Y is independent (harmonizeLineChartDomains).
  attachLineDomainMetadata({ plotOptions, axis: 'y', column: valueColumn, domain: yDomain });

  if (xDomain) {
    // The curves cover the shared domain, so the Zoom facet dialog can't tell this cell's range from them.
    (plotOptions as any).__cellDomains = { x: [xMin, xMax] };
  }

  if (colorField) {
    const colorScale = buildPlotColorScaleOptions(colorField, colorInfo);
    if (colorScale) plotOptions.color = colorScale as any;
  }

  return plotOptions;
}
