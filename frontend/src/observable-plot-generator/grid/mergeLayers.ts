// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Combines the options of several charts into one plot, drawn on top of each
 * other on the same axes.
 */
import type * as Plot from '@observablehq/plot';
import type { CustomTooltipConfig } from '../../types';
import { attachLineDomainMetadata, type LineDomainInfo } from '../chartTypes/lineChart/domains';
import { declareValueAxis, getValueAxes } from '../domains/axisRange';
import { declareViewportAxis, domainExtent, getViewportAxes, viewportDate } from '../viewport/chartViewport';

/** The single marks of a plot; `Plot.Markish` allows nested arrays and gaps. */
const flatMarks = (options: Plot.PlotOptions): any[] =>
  (options.marks ?? [] as any[]).flat(Infinity).filter((mark: any) => mark != null);

/** The mark with some properties replaced; the original stays as it is. */
const withProperties = (mark: any, properties: Record<string, unknown>): any =>
  Object.assign(Object.create(mark), properties);

/**
 * Binds the mark's elements to their rows. Plot binds them to row indices,
 * which mean nothing next to the marks of other layers with other rows.
 */
function bindRows(mark: any, onRow: (row: object) => void): any {
  const rows = mark.data;
  if (typeof mark.render !== 'function' || !Array.isArray(rows)) return mark;
  const rowAt = (i: any) => {
    const row = typeof i === 'number' ? rows[i] : undefined;
    if (row === null || typeof row !== 'object') return i;
    onRow(row);
    return row;
  };
  return withProperties(mark, {
    render(this: any, ...args: any[]) {
      const node = mark.render.apply(this, args);
      node?.querySelectorAll('*').forEach((element: any) => {
        const bound = element.__data__;
        if (bound === undefined) return;
        element.__data__ = Array.isArray(bound) ? bound.map(rowAt) : rowAt(bound);
      });
      return node;
    },
  });
}

function mergeTooltips(tooltips: CustomTooltipConfig[], layerOfRow: WeakMap<object, CustomTooltipConfig>): CustomTooltipConfig | undefined {
  if (tooltips.length === 0) return undefined;
  const tooltipOf = (row: any) => layerOfRow.get(row) ?? tooltips[0];
  return {
    enabled: true,
    data: tooltips.flatMap((tooltip) => tooltip.data ?? []),
    showVerticalGuideLine: tooltips.some((tooltip) => tooltip.showVerticalGuideLine),
    allowFilterVisible: tooltips.some((tooltip) => tooltip.allowFilterVisible),
    getFields: (row) => tooltipOf(row).getFields(row),
    getPinnedComparison: (row) => tooltipOf(row).getPinnedComparison?.(row),
  };
}

/** The smallest domain that covers those of all layers; undefined unless all are continuous. */
function coveringDomain(domains: unknown[]): any[] | undefined {
  const extents = domains.map(domainExtent);
  if (extents.length === 0 || extents.some((extent) => extent === null)) return undefined;
  const min = Math.min(...extents.map((extent) => extent![0]));
  const max = Math.max(...extents.map((extent) => extent![1]));
  return (domains[0] as any[])[0] instanceof Date ? [viewportDate(min), viewportDate(max)] : [min, max];
}

export interface MergeLayersParams {
  /** In drawing order. The first one also gives the axes their look (and bands their width). */
  layers: Plot.PlotOptions[];
  /** The axis the layers share their values on. */
  valueAxis: 'x' | 'y';
  valueColumn: string;
  valueDomain: [number, number];
  /** How far the value axis can be panned: its domain without a viewport. */
  valueExtent?: [number, number];
}

export function mergeLayers({ layers, valueAxis, valueColumn, valueDomain, valueExtent = valueDomain }: MergeLayersParams): Plot.PlotOptions {
  const otherAxis = valueAxis === 'x' ? 'y' : 'x';
  const axisOf = (options: any, axis: 'x' | 'y') => options[axis] ?? {};
  const internal = layers as any[];

  const layerOfRow = new WeakMap<object, CustomTooltipConfig>();
  const marks = internal.flatMap((options) =>
    flatMarks(options).map((mark) => bindRows(mark, (row) => {
      if (options.__customTooltip) layerOfRow.set(row, options.__customTooltip);
    })));

  const lead = axisOf(internal[0], otherAxis);
  const otherDomain = lead.type === 'band'
    ? lead.domain
    : coveringDomain(internal.map((options) => axisOf(options, otherAxis).domain)) ?? lead.domain;

  const {
    __customTooltip, __seriesHighlightData, __lineChartDomainInfo, __viewport, __valueAxes, ...rest
  } = Object.assign({}, ...[...internal].reverse());
  const merged = {
    ...rest,
    marks,
    [valueAxis]: { ...axisOf(internal[0], valueAxis), domain: valueDomain },
    [otherAxis]: { ...lead, ...(otherDomain && { domain: otherDomain }) },
    __customTooltip: mergeTooltips(internal.map((options) => options.__customTooltip).filter(Boolean), layerOfRow),
  } as Plot.PlotOptions;

  attachLineDomainMetadata({ plotOptions: merged, axis: valueAxis, column: valueColumn, domain: valueDomain });
  for (const options of internal) {
    for (const info of (options.__lineChartDomainInfo ?? []) as LineDomainInfo[]) {
      if (info.axis === otherAxis) attachLineDomainMetadata({ plotOptions: merged, ...info });
    }
  }

  const valueAxes = layers.flatMap((options) => getValueAxes(options)?.[valueAxis] ?? []);
  if (valueAxes.length > 0) {
    declareValueAxis(merged, valueAxis, {
      ...valueAxes[0],
      keepsZero: valueAxes.some((info) => info.keepsZero),
      drawsBars: valueAxes.some((info) => info.drawsBars),
    });
  }

  for (const axis of ['x', 'y'] as const) {
    const infos = layers.flatMap((options) => getViewportAxes(options)?.[axis] ?? []);
    if (infos.length === 0) continue;
    const extents = infos.flatMap((info) => (info.extent ? [info.extent] : []));
    declareViewportAxis(merged, axis, {
      ...infos[0],
      extent: axis === valueAxis
        ? valueExtent
        : extents.length > 0
          ? [Math.min(...extents.map(([min]) => min)), Math.max(...extents.map(([, max]) => max))]
          : undefined,
    });
  }
  return merged;
}
