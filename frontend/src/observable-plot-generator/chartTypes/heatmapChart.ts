// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Heatmap Chart
 *
 * Renders a 2-D matrix of cells via Observable Plot's `Plot.cell` mark.
 *
 * Shape: discrete dimension on X, discrete dimension on Y, optional measure (or
 * any field) on the color shelf for the fill encoding. Empty (xField, yField,
 * fill) is supported but produces a degenerate single-color grid. With a
 * discrete field on one axis only, the cells form a single strip.
 *
 * Notes:
 * - X/Y axes use `band` scales so they line up with discrete categories.
 * - Aggregation is expected to happen upstream (the query path GROUPs BY when a
 *   measure with an aggregation is present); we do not aggregate here.
 * - Color uses the existing `deriveColorScaleInfo` so heatmap shares scale,
 *   bias, and per-measure overrides with the rest of the app.
 *
 * Performance note (for the PR description, not behaviour):
 * - `Plot.cell` renders one SVG `<rect>` per row, so cost is roughly O(rows).
 *   For a typical heatmap (a few hundred to a few thousand cells) it
 *   outperforms a CSS grid wrapping React components, which adds DOM/layout
 *   overhead per cell. CSS-grid only starts to win when you need rich per-cell
 *   React content (text, multiple shapes, tooltips with custom UI), which is
 *   what the `table-refactor` chart type is for.
 */
import * as Plot from '@observablehq/plot';
import { ColorChannel } from '../../types';
import {
  DEFAULT_CHART_COLOR,
  HEATMAP_MIN_CELL_SIZE_PX,
  MIN_CELL_HEIGHT_PX,
  MIN_CELL_WIDTH_PX,
  SIZE_DEFAULTS_BY_CHART_TYPE,
} from '../../config/chartLayoutConfig';
import { Field } from '../../types';
import { formatDateCategoryOf } from '../utils/dateFormatUtils';
import { getResultColumnName, getFieldDisplayName } from '../../utils/fieldUtils';
import { deriveColorScaleInfo, ColorScaleInfo, getContrastTextColor, resolveColorForRow, resolveContextColorChannel } from '../utils/colorSchemeUtils';
import { createSizeScale, HEATMAP_MANUAL_SIZE_MAX, normalizeHeatmapCellScale } from '../utils/sizeUtils';
import { createTooltipFieldsGetter } from '../utils/tooltipUtils';
import { ChartGenerationContext, PlotResult, SharedDomains } from '../types';
import { FacetPlan, planFacets } from '../faceting/facetPlanner';
import { compareCategoryValues } from '../utils/categoryOrder';
import { declareCategoryAxis } from '../domains/categoryAxis';
import { computeSharedCategoricalDomains } from '../domains/numericDomains';
import {
  coordinateFacetedGrid,
  CellGenerator,
  CellResult,
  FacetCellContext,
} from '../faceting/facetCoordinator';
import { T } from '../../theme/tokens';

export interface HeatmapOptionsInput {
  data: any[];
  /** Null on one of the two axes: a strip of cells along the other one. */
  xField: Field | null;
  yField: Field | null;
  xDomain?: any[];
  yDomain?: any[];
  xTickFormat?: (d: any) => string;
  yTickFormat?: (d: any) => string;
  color?: ColorChannel;
  /**
   * When provided, switches the heatmap from a band-filling `Plot.cell` to a
   * `Plot.dot` with `symbol: 'square'` so the size-shelf measure can scale
   * each square (Tableau-style "size on heatmap"). Without a size field the
   * cell mark is preferred because it fills its band cleanly.
   */
  sizeField?: Field | null;
  sizeRange?: [number, number];
  manualSize?: number;
  /**
   * Full dataset used to derive the size-scale domain. When provided (e.g. in
   * a faceted chart), the domain is computed from all rows so that every facet
   * cell maps the same value to the same square size.
   */
  sizeScaleData?: any[];
  /**
   * Optional fields whose per-row values are rendered as text labels on each
   * cell. The first label field's column drives the visible text; further
   * fields could be supported by stacking marks if needed in the future.
   */
  labelFields?: Field[];
  labelFontSize?: number;
  tooltipFields?: Field[];
  facetFields?: Field[];
  colorScaleInfo?: ColorScaleInfo | null;
}

const HEATMAP_X_INDEX_COL = '__heatmapXIndex';
const HEATMAP_Y_INDEX_COL = '__heatmapYIndex';
const HEATMAP_SCALE_COL = '__heatmapCellScale';
/** The only category of an axis without a field, as in bar charts without a category. */
const BLANK_CATEGORY = ' ';

function domainValueKey(value: any): string {
  if (value instanceof Date) return `date:${value.getTime()}`;
  return `${typeof value}:${String(value)}`;
}

function getOrderedDistinctValues(data: any[], column: string): any[] {
  const values: any[] = [];
  const seen = new Set<string>();
  data.forEach((row) => {
    const value = row?.[column];
    const key = domainValueKey(value);
    if (seen.has(key)) return;
    seen.add(key);
    values.push(value);
  });

  return values.sort(compareCategoryValues);
}

/** Scale of an axis without a field: one unlabelled category, no ticks. */
function blankAxisOptions(indexed: boolean): Plot.ScaleOptions {
  return {
    ...(indexed ? { type: 'linear', domain: [-0.5, 0.5] } : { type: 'band', domain: [BLANK_CATEGORY] }),
    label: null,
    ticks: [],
    tickFormat: () => '',
  } as Plot.ScaleOptions;
}

function computeHeatmapCellSizing(data: any[], xField: Field | null, yField: Field | null): {
  minWidth: number;
  minHeight: number;
} {
  const countOf = (field: Field | null) =>
    field ? Math.max(1, getOrderedDistinctValues(data, getResultColumnName(field)).length) : 1;
  const xCount = countOf(xField);
  const yCount = countOf(yField);

  return {
    minWidth: Math.max(MIN_CELL_WIDTH_PX, xCount * HEATMAP_MIN_CELL_SIZE_PX),
    minHeight: Math.max(MIN_CELL_HEIGHT_PX, yCount * HEATMAP_MIN_CELL_SIZE_PX),
  };
}

export function buildHeatmapOptions(input: HeatmapOptionsInput): Plot.PlotOptions {
  const {
    data,
    xField,
    yField,
    xDomain,
    yDomain,
    xTickFormat,
    yTickFormat,
    sizeField,
    sizeRange,
    manualSize,
    labelFields,
    labelFontSize,
    tooltipFields,
    facetFields,
    colorScaleInfo,
    sizeScaleData,
  } = input;
  const color = resolveContextColorChannel(input as any);
  const colorField = color.field ?? undefined;
  const manualColor = color.manual || undefined;

  const xCol = xField ? getResultColumnName(xField) : undefined;
  const yCol = yField ? getResultColumnName(yField) : undefined;
  const xValueOf = (row: any) => (xCol === undefined ? BLANK_CATEGORY : row?.[xCol]);
  const yValueOf = (row: any) => (yCol === undefined ? BLANK_CATEGORY : row?.[yCol]);
  const cellKeyOf = (row: any) => `${domainValueKey(xValueOf(row))}||${domainValueKey(yValueOf(row))}`;
  const fillCol = colorField ? getResultColumnName(colorField) : undefined;

  const colorScale = colorField
    ? (colorScaleInfo ?? deriveColorScaleInfo(data, color))
    : null;

  // Build the color scale config for Plot. For continuous (typical for
  // measures), use a linear scale; for categorical, pass an ordinal scale.
  let colorOption: Plot.ScaleOptions | undefined;
  const continuousBiasFill =
    colorField &&
    colorScale &&
    colorScale.kind === 'continuous' &&
    color.bias !== 0 &&
    colorScale.accessor
      ? (row: any) => {
          const numeric = colorScale.accessor?.(row);
          if (numeric == null) return null;
          const [min, max] = colorScale.domain as [number, number];
          const span = max - min;
          if (!Number.isFinite(span) || span <= 0) return min;
          const t = (numeric - min) / span;
          const biasedT = Math.pow(Math.max(0, Math.min(1, t)), Math.pow(2, -color.bias));
          return min + biasedT * span;
        }
      : undefined;

  if (colorScale && fillCol) {
    if (colorScale.kind === 'continuous') {
      colorOption = {
        type: 'linear',
        domain: colorScale.domain as [number, number],
        range: colorScale.range,
        label: getFieldDisplayName(colorField as Field),
      };
    } else {
      colorOption = {
        type: 'categorical',
        domain: colorScale.domain as any[],
        range: colorScale.range,
        label: getFieldDisplayName(colorField as Field),
      };
    }
  }

  // Resolve a manual fallback fill when there is no color field.
  const effectiveManualFill = manualColor || DEFAULT_CHART_COLOR;

  // Tooltip plumbing — mirrors other chart types so tooltip-driven filtering
  // continues to work.
  const baseTooltipGetter = createTooltipFieldsGetter(
    [xField, yField]
      .filter((field): field is Field => field !== null)
      .map((field) => ({ label: getFieldDisplayName(field), column: getResultColumnName(field), sourceField: field })),
    colorField || undefined,
    sizeField || undefined,
    tooltipFields,
    [],
    facetFields,
  );

  // For tooltip-panel fields that are not part of the cell key (X/Y), multiple
  // rows can map to the same cell. Pre-compute how many distinct values each
  // such column has per (xCol, yCol) pair so the tooltip can signal "N more".
  const tooltipOnlyFields = tooltipFields ?? [];
  const multiValueMap = new Map<string, number>();
  if (tooltipOnlyFields.length > 0) {
    // Group distinct values per (xVal, yVal, col).
    const cellSets = new Map<string, Set<string>>();
    data.forEach((row) => {
      const cellKey = cellKeyOf(row);
      tooltipOnlyFields.forEach((tf) => {
        const col = getResultColumnName(tf);
        const mapKey = `${cellKey}||${col}`;
        let s = cellSets.get(mapKey);
        if (!s) { s = new Set(); cellSets.set(mapKey, s); }
        s.add(domainValueKey(row?.[col]));
      });
    });
    cellSets.forEach((set, key) => {
      if (set.size > 1) multiValueMap.set(key, set.size);
    });
  }

  const tooltipGetter = (d: any) => {
    const fields = baseTooltipGetter(d);
    if (multiValueMap.size === 0) return fields;
    const cellKey = cellKeyOf(d);
    return fields.map((f) => {
      if (!f.sourceField) return f;
      const col = getResultColumnName(f.sourceField);
      const count = multiValueMap.get(`${cellKey}||${col}`);
      return count != null ? { ...f, extraCount: count - 1 } : f;
    });
  };

  // Pick the primary mark. With size-shelf encoding we render rects so each
  // square shrinks/grows with the field. For manual size, keep the same mark
  // across the whole 1..50 slider range so values around the heatmap default
  // remain monotonic instead of flipping between Plot.rect and Plot.cell.
  const heatmapDefaultManualSize = SIZE_DEFAULTS_BY_CHART_TYPE.heatmap;
  const hasExplicitManualSize = Number.isFinite(manualSize as number) && (manualSize as number) > 0;
  const useScaledRectMark = !!sizeField || hasExplicitManualSize;
  const sizeCol = sizeField ? getResultColumnName(sizeField) : undefined;
  const xDomainValues = xCol === undefined
    ? [BLANK_CATEGORY]
    : Array.isArray(xDomain) ? xDomain : getOrderedDistinctValues(data, xCol);
  const yDomainValues = yCol === undefined
    ? [BLANK_CATEGORY]
    : Array.isArray(yDomain) ? yDomain : getOrderedDistinctValues(data, yCol);
  const xIndexByValue = new Map(xDomainValues.map((value, index) => [domainValueKey(value), index]));
  const yIndexByValue = new Map(yDomainValues.map((value, index) => [domainValueKey(value), index]));
  const effectiveSizeRange = sizeRange ?? [4, 20];
  const sizeScale = createSizeScale(
    sizeScaleData ?? data,
    sizeField || null,
    effectiveSizeRange,
    manualSize ?? heatmapDefaultManualSize,
  );
  const sizedHeatmapData = data.map((row) => {
    const scaledSize = sizeField
      ? sizeScale.getSizeForValue(row?.[sizeCol as string])
      : (manualSize ?? heatmapDefaultManualSize);
    return {
      ...row,
      [HEATMAP_X_INDEX_COL]: xIndexByValue.get(domainValueKey(xValueOf(row))) ?? 0,
      [HEATMAP_Y_INDEX_COL]: yIndexByValue.get(domainValueKey(yValueOf(row))) ?? 0,
      [HEATMAP_SCALE_COL]: normalizeHeatmapCellScale(scaledSize, HEATMAP_MANUAL_SIZE_MAX),
    };
  });
  // Paint largest-first so smaller same-cell rects stay on top instead of being occluded.
  sizedHeatmapData.sort((a, b) => b[HEATMAP_SCALE_COL] - a[HEATMAP_SCALE_COL]);

  const primaryMark = useScaledRectMark
    ? Plot.rect(sizedHeatmapData, {
        x1: (d: any) => d[HEATMAP_X_INDEX_COL] - d[HEATMAP_SCALE_COL] / 2,
        x2: (d: any) => d[HEATMAP_X_INDEX_COL] + d[HEATMAP_SCALE_COL] / 2,
        y1: (d: any) => d[HEATMAP_Y_INDEX_COL] - d[HEATMAP_SCALE_COL] / 2,
        y2: (d: any) => d[HEATMAP_Y_INDEX_COL] + d[HEATMAP_SCALE_COL] / 2,
        ...(fillCol
          ? { fill: continuousBiasFill ?? fillCol }
          : { fill: effectiveManualFill }),
        inset: 0,
      } as Plot.RectOptions)
    : Plot.cell(data, {
        x: xCol ?? xValueOf,
        y: yCol ?? yValueOf,
        ...(fillCol
          ? { fill: continuousBiasFill ?? fillCol }
          : { fill: effectiveManualFill }),
        inset: 0.5,
      } as Plot.CellOptions);

  // Optional text overlay: render the first label field's value (or, if it's
  // a measure, its formatted value) inside each cell. A multi-source label
  // model exists for the table chart type but is overkill here — heatmaps
  // typically display a single value per cell.
  const marks: any[] = [primaryMark];
  const primaryLabelField = labelFields?.[0];
  if (primaryLabelField) {
    const labelCol = getResultColumnName(primaryLabelField);
    const getLabelFill = (d: any) => {
      const backgroundColor = colorField && colorScale
        ? resolveColorForRow(d, colorScale, colorField, effectiveManualFill)
        : effectiveManualFill;
      return getContrastTextColor(backgroundColor);
    };
    marks.push(
      Plot.text(useScaledRectMark ? sizedHeatmapData : data, {
        x: useScaledRectMark ? HEATMAP_X_INDEX_COL : xCol ?? xValueOf,
        y: useScaledRectMark ? HEATMAP_Y_INDEX_COL : yCol ?? yValueOf,
        text: (d: any) => formatHeatmapLabel(d?.[labelCol], primaryLabelField),
        fill: getLabelFill,
        fontSize: labelFontSize ?? 11,
        frameAnchor: 'middle',
        // The label covers most of a small cell; without this it takes the
        // hover and the cell's tooltip only shows at the uncovered border.
        pointerEvents: 'none',
      } as Plot.TextOptions),
    );
  }

  const xTickPositions = xDomainValues.map((_, index) => index);
  const yTickPositions = yDomainValues.map((_, index) => index);

  const options: Plot.PlotOptions = {
    x: !xField
      ? blankAxisOptions(useScaledRectMark)
      : useScaledRectMark
      ? {
          type: 'linear',
          label: getFieldDisplayName(xField),
          domain: [-0.5, Math.max(0.5, xDomainValues.length - 0.5)],
          ticks: xTickPositions,
          tickFormat: (value: any) => {
            const label = formatHeatmapLabel(xDomainValues[Math.round(Number(value))], xField);
            return xTickFormat ? xTickFormat(label) : label;
          },
        }
      : { 
          type: 'band', 
          label: getFieldDisplayName(xField), 
          domain: xDomainValues,
          ...(xTickFormat ? { tickFormat: (val: any) => xTickFormat(formatHeatmapLabel(val, xField)) } : {})
        },
    y: !yField
      ? blankAxisOptions(useScaledRectMark)
      : useScaledRectMark
      ? {
          type: 'linear',
          label: getFieldDisplayName(yField),
          domain: [-0.5, Math.max(0.5, yDomainValues.length - 0.5)],
          ticks: yTickPositions,
          tickFormat: (value: any) => {
            const label = formatHeatmapLabel(yDomainValues[Math.round(Number(value))], yField);
            return yTickFormat ? yTickFormat(label) : label;
          },
        }
      : { 
          type: 'band', 
          label: getFieldDisplayName(yField), 
          domain: yDomainValues,
          ...(yTickFormat ? { tickFormat: (val: any) => yTickFormat(formatHeatmapLabel(val, yField)) } : {})
        },
    ...(colorOption ? { color: colorOption } : {}),
    marks,
  };

  // Size-encoded heatmaps use a linear scale for the x/y axes (rect mark), but
  // the tick labels are still discrete categories mapped via tickFormat. Flag
  // them so the axis renderer treats their ticks as categorical (and applies the
  // configured category orientation) rather than as continuous numeric ticks.
  if (useScaledRectMark) {
    (options as any).__discreteAxes = { x: true, y: true };
  }
  declareCategoryAxis(options, 'x', xField, xDomainValues);
  declareCategoryAxis(options, 'y', yField, yDomainValues);

  // Plot binds each element's `__data__` to its index in the mark's own data,
  // so the tooltip must resolve against the (re-sorted) array the mark renders.
  (options as any).__customTooltip = {
    enabled: true,
    data: useScaledRectMark ? sizedHeatmapData : data,
    getFields: tooltipGetter,
  };

  return options;
}

/**
 * Format a value for display as a heatmap cell label.
 *
 * Numeric values use `toLocaleString` so large measures get thousands
 * separators, dates are written in UTC like on the other charts, everything
 * else falls back to `String(...)`. Null / undefined render as an empty label
 * so empty cells stay visually clean.
 */
function formatHeatmapLabel(value: any, field?: Field | null): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && Number.isFinite(value)) return value.toLocaleString();
  if (value instanceof Date) return formatDateCategoryOf(value, field);
  return String(value);
}

/**
 * Build the message used by the heatmap entry point when the field
 * configuration cannot be resolved into a single (x, y) chart.
 */
function createHeatmapMessage(message: string): PlotResult {
  return {
    library: 'observable-plot',
    plots: [
      {
        id: 'heatmap-message',
        title: '',
        options: {
          marks: [
            Plot.text([message], {
              frameAnchor: 'middle',
              fontSize: 14,
              fill: T.textMuted,
            }),
          ],
        },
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

/**
 * Pick the heatmap's X / Y axis fields from the user's shelf configuration.
 *
 * Tableau convention: the *innermost* field on each shelf (last one on X, last
 * on Y) drives the chart axes; any *outer* fields ahead of it become row /
 * column facets stacked around the heatmap. We pick the last field on each
 * axis here so the user can drag a higher-level dimension to the left of the
 * heatmap field to wrap the chart in facets.
 *
 * We don't restrict to discrete dims because Plot's `band` scale renders any
 * field reasonably, and constraining the input would make the chart silently
 * disappear for borderline configurations.
 *
 * One axis may be empty if the other one has a discrete field: the cells then
 * form a strip. A continuous field alone has no categories to make cells of.
 */
function pickHeatmapAxisFields(
  context: ChartGenerationContext,
): { xField: Field | null; yField: Field | null } | null {
  const xField = context.xFields[context.xFields.length - 1] ?? null;
  const yField = context.yFields[context.yFields.length - 1] ?? null;
  if ((!xField || !yField) && (xField ?? yField)?.flavour !== 'discrete') return null;
  return { xField, yField };
}

function createHeatmapCellGenerator(
  context: ChartGenerationContext,
  xField: Field | null,
  yField: Field | null,
): CellGenerator {
  const sizing = computeHeatmapCellSizing(context.queryResult.rows, xField, yField);

  return (
    cellData: any[],
    _cellContext: ChartGenerationContext,
    sharedDomains: SharedDomains,
    _facetPosition: { row: number; col: number },
    facetCellContext?: FacetCellContext,
  ): CellResult => {
    const color = resolveContextColorChannel(context);
    const facetFields = facetCellContext
      ? [...facetCellContext.rowFacetFields, ...facetCellContext.colFacetFields]
      : [];

    const options = buildHeatmapOptions({
      data: cellData,
      xField,
      yField,
      xDomain: xField ? sharedDomains.categorical?.[getResultColumnName(xField)] : undefined,
      yDomain: yField ? sharedDomains.categorical?.[getResultColumnName(yField)] : undefined,
      color,
      sizeField: context.sizeField || null,
      sizeRange: context.sizeRange,
      manualSize: context.manualSize,
      sizeScaleData: context.queryResult.rows,
      labelFields: context.labelFields,
      labelFontSize: context.labelFontSize,
      tooltipFields: context.tooltipFields,
      facetFields,
      colorScaleInfo: sharedDomains.colorScale,
    });

    return {
      plots: [
        {
          id: 'heatmap',
          title: '',
          options: options as any,
          position: { row: 0, col: 0 },
        },
      ],
      columns: 1,
      rows: 1,
      columnSizes: ['fr'],
      rowSizes: ['fr'],
      minColumnSizes: [sizing.minWidth],
      minRowSizes: [sizing.minHeight],
    };
  };
}

/**
 * Drop the heatmap's chosen X / Y axis fields from the facet plan: those
 * dimensions belong to the heatmap's band axes, not to the surrounding
 * facet grid. Any extra discrete dims remain as facets.
 */
function filterHeatmapFacetPlan(
  plan: FacetPlan | null,
  xField: Field | null,
  yField: Field | null,
): FacetPlan | null {
  if (!plan) return null;
  const filtered: FacetPlan = {
    rowFacetFields: plan.rowFacetFields.filter((f) => f.id !== yField?.id),
    colFacetFields: plan.colFacetFields.filter((f) => f.id !== xField?.id),
  };
  return filtered;
}

/**
 * Public entry point for the `'heatmap'` global chart type. Bypasses the
 * default cartesian / cell-pair pipeline because heatmaps consume the innermost
 * discrete dimension of each axis as a band axis (rather than as a facet).
 */
export function generateHeatmapGrid(context: ChartGenerationContext): PlotResult {
  const picked = pickHeatmapAxisFields(context);
  if (!picked) {
    return createHeatmapMessage('Heatmap needs a discrete field on X or Y.');
  }
  const { xField, yField } = picked;

  const cellGenerator = createHeatmapCellGenerator(context, xField, yField);
  const filteredPlan = filterHeatmapFacetPlan(planFacets(context), xField, yField);

  if (
    filteredPlan &&
    (filteredPlan.rowFacetFields.length > 0 || filteredPlan.colFacetFields.length > 0)
  ) {
    return coordinateFacetedGrid({
      context,
      plan: filteredPlan,
      cellGenerator,
    });
  }

  // No remaining facets → render a single full-size heatmap.
  const cell = cellGenerator(
    context.queryResult.rows,
    context,
    {
      measure: {},
      numeric: {},
      categorical: computeSharedCategoricalDomains(context.queryResult.rows, [xField, yField], context.categoryOrders),
      colorScale: null,
    },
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
