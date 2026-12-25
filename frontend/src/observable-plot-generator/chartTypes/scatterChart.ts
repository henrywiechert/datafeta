// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { DEFAULT_CHART_COLOR, DOMAIN_PAD_RATIO } from '../../config/chartLayoutConfig';
import { ColorChannel, Field } from '../../types';
import { getResultColumnName, getFieldDisplayName } from '../../utils/fieldUtils';
import { deriveColorScaleInfo } from '../utils/colorSchemeUtils';
import { createSizeScale } from '../utils/sizeUtils';
import { LabelConfig } from '../types';
// Label utilities
import { createLegacyLabelMark, prepareLabelData, LabelRenderConfig } from '../utils';
import { createTooltipFieldsGetter } from '../utils/tooltipUtils';
import {
  DEFAULT_MANUAL_SHAPE,
  deriveShapeScaleInfo,
  getSymbolForValue,
  MANUAL_NO_SHAPE,
  resolveManualShapeOption,
} from '../utils/shapeUtils';
import { formatDateAxisTick } from '../utils/dateFormatUtils';
import { cullRange, declareViewportAxis, domainExtent, toViewportNumber, viewportDate } from '../viewport/chartViewport';
import type { ChartViewport, ViewportRange } from '../viewport/chartViewport';
import { parseDateTimeText } from '../../datetime/datetimeDisplayFormat';
import { minMax } from '../utils/minMax';

type ScatterResultBudget = {
  maxPoints: number;
  // If discrete color is present, we sample per category to preserve representation
  stratifyBy?: string;
  minPerStratum: number;
};

function computeScatterBudget(clean: any[], colorField?: Field): ScatterResultBudget {
  const hasDiscreteColor = !!colorField && colorField.flavour === 'discrete';
  // Heuristic: Observable Plot struggles earlier when there is discrete color (multiple series).
  // Keep this conservative; backend/local reduction should normally keep us under this anyway.
  const maxPoints = hasDiscreteColor ? 20_000 : 100_000;
  const minPerStratum = hasDiscreteColor ? 200 : 0;
  const stratifyBy = hasDiscreteColor && colorField ? getResultColumnName(colorField) : undefined;
  return { maxPoints, stratifyBy, minPerStratum };
}

/**
 * Seeded PRNG (mulberry32). Sampling must be stable across regenerations:
 * pan/zoom regenerates the chart repeatedly, and a fresh random sample each
 * time would make points flicker.
 */
function seededRandom(seed: number = 0x9e3779b9): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates shuffle in place, driven by `random`. */
function shuffleInPlace<T>(arr: T[], random: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function uniformSampleRows(rows: any[], maxPoints: number): any[] {
  if (rows.length <= maxPoints) return rows;
  return shuffleInPlace(rows.slice(), seededRandom()).slice(0, maxPoints);
}

/** Keep rows whose x/y fall inside the cull windows of the active viewports. */
function cullToViewport(
  rows: any[],
  xColumn: string,
  yColumn: string,
  xWindow: ViewportRange | undefined,
  yWindow: ViewportRange | undefined
): any[] {
  const inside = (value: unknown, window: ViewportRange | undefined) => {
    if (!window) return true;
    const v = toViewportNumber(value);
    return v != null && v >= window.min && v <= window.max;
  };
  return rows.filter((d) => inside(d?.[xColumn], xWindow) && inside(d?.[yColumn], yWindow));
}

/**
 * Cap rendered points for scatter-like marks. Prefer stratified sampling when
 * a discrete color field is present so categories stay represented.
 */
export function applyScatterPointBudget(rows: any[], colorField?: Field): any[] {
  const budget = computeScatterBudget(rows, colorField);
  if (budget.stratifyBy) {
    return stratifiedSampleRows(rows, budget.stratifyBy, budget.maxPoints, budget.minPerStratum);
  }
  return uniformSampleRows(rows, budget.maxPoints);
}

function stratifiedSampleRows(rows: any[], stratifyBy: string, maxPoints: number, minPerStratum: number): any[] {
  if (rows.length <= maxPoints) return rows;
  const groups = new Map<any, any[]>();
  for (const r of rows) {
    const k = r?.[stratifyBy];
    const arr = groups.get(k) || [];
    arr.push(r);
    groups.set(k, arr);
  }

  const total = rows.length;
  const entries = Array.from(groups.entries());
  const picks: any[] = [];
  const random = seededRandom();
  const shuffle = (arr: any[]) => shuffleInPlace(arr, random);

  // First pass: proportional target with floor, but respect minPerStratum
  const targets = entries.map(([k, arr]) => {
    const proportional = Math.floor((maxPoints * arr.length) / total);
    const target = Math.min(arr.length, Math.max(minPerStratum, proportional));
    return { k, arr, target };
  });

  // Adjust down if we overshot maxPoints (common with minPerStratum)
  let currentTotal = targets.reduce((s, t) => s + t.target, 0);
  if (currentTotal > maxPoints) {
    // Reduce targets from the largest groups first, never below minPerStratum (or 1 if group exists)
    targets.sort((a, b) => b.target - a.target);
    let i = 0;
    while (currentTotal > maxPoints && targets.length > 0) {
      const t = targets[i % targets.length];
      const floorMin = Math.min(t.arr.length, Math.max(minPerStratum, 1));
      if (t.target > floorMin) {
        t.target -= 1;
        currentTotal -= 1;
      }
      i++;
      // Safety break
      if (i > 10_000_000) break;
    }
  }

  for (const t of targets) {
    const arr = shuffle(t.arr.slice());
    // `push(...arr)` spreads one argument per row, which overflows the call
    // stack somewhere north of 100k arguments — exactly the size this sampler
    // exists to handle.
    for (const row of arr.slice(0, t.target)) {
      picks.push(row);
    }
  }

  // If we undershot due to rounding, top up uniformly. Membership goes through
  // a Set: `picks.includes` inside a filter over every row is quadratic, and at
  // the row counts that reach this branch (>maxPoints) that alone wedges the tab.
  if (picks.length < maxPoints) {
    const picked = new Set(picks);
    const remaining = rows.filter(r => !picked.has(r));
    shuffle(remaining);
    for (const row of remaining.slice(0, maxPoints - picks.length)) {
      picks.push(row);
    }
  }

  return picks;
}

/**
 * Scatter chart for continuous measure vs continuous measure or dimension.
 */
export function scatterChart(
  data: any[],
  xColumn: string,
  yColumn: string,
  options?: {
    x?: string;
    y?: string;
    domain?: { x?: [number, number] | [Date, Date] | any[]; y?: [number, number] | [Date, Date] | any[] };
    /** Pan/zoom window; entries for the x/y columns apply to continuous axes. */
    viewport?: ChartViewport | null;
    /** How the tooltip shows the x/y values */
    valueFormats?: { x?: Field['valueFormat']; y?: Field['valueFormat'] };
  },
  color?: ColorChannel,
  sizeField?: Field,
  sizeRange?: [number, number],
  manualSize?: number
  , sizeScaleData?: any[]
  , labelCfg?: LabelConfig
  , tooltipFields?: Field[]
  , facetFields?: Field[]
  , shapeField?: Field
  , manualShape?: string
): Plot.PlotOptions {
  const colorChannel = color ?? { field: null, scheme: '', bias: 0, reversed: false, manual: '' };
  const colorField = colorChannel.field ?? undefined;
  const colorBias = colorChannel.bias;
  const manualColor = colorChannel.manual || undefined;
  // Detect axis value kindsby sampling up to first 20 non-null values
  const sampleValues = (column: string) => (Array.isArray(data) ? data.map(r => r?.[column]).filter(v => v !== null && v !== undefined) : []);
  const xSamples = sampleValues(xColumn);
  const ySamples = sampleValues(yColumn);
  const isDateLike = (v: any) => v instanceof Date || (typeof v === 'string' && parseDateTimeText(v) !== null);
  const xIsDate = xSamples.some(isDateLike);
  const yIsDate = ySamples.some(isDateLike);
  const isNumeric = (v: any) => typeof v === 'number' && Number.isFinite(v);
  const isString = (v: any) => typeof v === 'string';
  
  // Detect if axis is discrete (all string values that aren't dates)
  const xIsDiscrete = xSamples.length > 0 && xSamples.every(v => isString(v) && !isDateLike(v));
  const yIsDiscrete = ySamples.length > 0 && ySamples.every(v => isString(v) && !isDateLike(v));
  
  const isValid = (col: string, isDateAxis: boolean, isDiscreteAxis: boolean, val: any) => {
    if (val === null || val === undefined) return false;
    if (isDateAxis) return isDateLike(val);
    if (isDiscreteAxis) return isString(val);
    return isNumeric(val);
  };

  // Build cleaned & normalized data: convert date-like strings to Date objects so Plot time scale works
  const clean: any[] = Array.isArray(data)
    ? data.filter(d => isValid(xColumn, xIsDate, xIsDiscrete, d?.[xColumn]) && isValid(yColumn, yIsDate, yIsDiscrete, d?.[yColumn]))
        .map(d => {
          if (!xIsDate && !yIsDate) return d; // no normalization needed
          const copy: any = { ...d };
          if (xIsDate && !(copy[xColumn] instanceof Date)) copy[xColumn] = parseDateTimeText(copy[xColumn]);
          if (yIsDate && !(copy[yColumn] instanceof Date)) copy[yColumn] = parseDateTimeText(copy[yColumn]);
          return copy;
        })
    : [];

  if (clean.length === 0) {
    // Render empty axes (no points) so the cell shape matches others
    const emptyOptions: Plot.PlotOptions = {
      x: {
        label: options?.x || xColumn,
        domainKey: xColumn,
        grid: true,
        domain: options?.domain?.x,
        // If axis inferred as date, ensure time scale with concise formatting
        ...(xIsDate ? { type: 'utc' as any, tickFormat: formatDateAxisTick } : {})
      } as any,
      y: {
        label: options?.y || yColumn,
        domainKey: yColumn,
        grid: true,
        domain: options?.domain?.y,
        ...(yIsDate ? { type: 'utc' as any, tickFormat: formatDateAxisTick } : {})
      } as any,
      marks: [],
    };
    if (!xIsDiscrete) declareViewportAxis(emptyOptions, 'x', { column: xColumn });
    if (!yIsDiscrete) declareViewportAxis(emptyOptions, 'y', { column: yColumn });
    return emptyOptions;
  }

  // Pan/zoom: drop points far outside the viewport before sampling, so
  // zooming in shows more of the fetched points. Scatter culls in 2D, where a
  // full-span margin keeps up to 9x the visible area in the DOM; half a span
  // (4x) still covers a typical pan preview.
  const SCATTER_CULL_MARGIN = 0.5;
  const xViewport = xIsDiscrete ? undefined : options?.viewport?.[xColumn];
  const yViewport = yIsDiscrete ? undefined : options?.viewport?.[yColumn];
  const visible = xViewport || yViewport
    ? cullToViewport(
        clean,
        xColumn,
        yColumn,
        xViewport && cullRange(xViewport, SCATTER_CULL_MARGIN),
        yViewport && cullRange(yViewport, SCATTER_CULL_MARGIN)
      )
    : clean;

  // Result budget / safeguard: avoid rendering pathological numbers of points.
  // Prefer stratified sampling when discrete color is present.
  let budgeted = applyScatterPointBudget(visible, colorField);

  // Sort data by color field to ensure consistent z-ordering of overlapping dots.
  // This ensures the same category is always rendered on top, regardless of query result order.
  // Points are sorted in ascending order by color value, so the "last" category alphabetically
  // will be rendered on top.
  // Note: We sort for ALL color fields (not just discrete) to ensure consistent rendering.
  if (colorField) {
    const colorColumnName = getResultColumnName(colorField);
    budgeted = [...budgeted].sort((a, b) => {
      const valA = a?.[colorColumnName];
      const valB = b?.[colorColumnName];
      // Handle nulls - render them first (underneath other categories)
      if (valA == null && valB == null) return 0;
      if (valA == null) return -1;
      if (valB == null) return 1;
      // Use localeCompare for strings, numeric comparison for numbers
      if (typeof valA === 'string' && typeof valB === 'string') {
        return valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' });
      }
      if (typeof valA === 'number' && typeof valB === 'number') {
        return valA - valB;
      }
      // Fallback: string comparison
      return String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' });
    });
  }

  const xLabel = options?.x || xColumn;
  const yLabel = options?.y || yColumn;
  const effectiveManualShape = resolveManualShapeOption(manualShape || DEFAULT_MANUAL_SHAPE);
  const hasManualShapeOverride = effectiveManualShape !== MANUAL_NO_SHAPE;
  const dotConfig: any = {
    x: { value: xColumn, label: xLabel },
    y: { value: yColumn, label: yLabel },
    r: 4,
    channels: {
      [xLabel]: { value: xColumn, label: xLabel },
      [yLabel]: { value: yColumn, label: yLabel }
    },
  };
  
  const colorInfo = colorField ? deriveColorScaleInfo(budgeted, colorChannel) : null;
  if (colorField && colorInfo) {
    const colorColumnName = getResultColumnName(colorField);
    dotConfig.channels[colorField.columnName] = { value: colorColumnName, label: getFieldDisplayName(colorField) };

    if (colorInfo.kind === 'continuous') {
      // Apply bias transformation to continuous values
      if (colorBias !== undefined && colorBias !== 0) {
        const [min, max] = colorInfo.domain as [number, number];
        const range_val = max - min;
        const exponent = Math.pow(2, -colorBias);
        
        dotConfig.fill = (d: any) => {
          const value = d[colorColumnName];
          if (value == null) return null;
          // Normalize to [0, 1]
          const t = (value - min) / range_val;
          // Apply power transform
          const transformedT = Math.pow(Math.max(0, Math.min(1, t)), exponent);
          // Return denormalized value for the scale to map
          return min + transformedT * range_val;
        };
      } else if (colorInfo.accessor) {
        dotConfig.fill = (d: any) => colorInfo.accessor?.(d) ?? null;
      } else {
        dotConfig.fill = colorColumnName;
      }
    } else {
      dotConfig.fill = colorColumnName;
    }
  } else {
    // When there's no color field, fall back to a single manual color if provided
    dotConfig.fill = manualColor || DEFAULT_CHART_COLOR;
  }

  // All rows of the chart, so size and shape are the same in every facet and match the legends.
  const scaleRows = Array.isArray(sizeScaleData) && sizeScaleData.length > 0 ? sizeScaleData : clean;

  // Apply size configuration
  if (sizeField && sizeRange) {
    const sizeScale = createSizeScale(scaleRows, sizeField, sizeRange, manualSize || 4);
    // Determine actual column name (handle implicit SUM aggregation alias like sizeUtils does)
    let sizeColumnName = getResultColumnName(sizeField);
    if (sizeField.type === 'measure' && !sizeField.aggregation) {
      const sumAlias = `SUM(${sizeField.columnName})`;
      if (clean.length && Object.prototype.hasOwnProperty.call(clean[0], sumAlias)) {
        sizeColumnName = sumAlias;
      }
    }
    // Provide a direct radius in pixels so we add an identity scale at plot level
    dotConfig.r = (d: any) => sizeScale.getSizeForValue(d[sizeColumnName]);
    dotConfig.channels[sizeField.columnName] = { value: sizeColumnName, label: getFieldDisplayName(sizeField) };
  } else {
    dotConfig.r = manualSize || 4;
  }

  // Apply shape configuration
  if (shapeField) {
    const shapeColumnName = getResultColumnName(shapeField);
    const shapeInfo = deriveShapeScaleInfo(scaleRows, shapeField);
    dotConfig.symbol = (d: any) => getSymbolForValue(d[shapeColumnName], shapeInfo);
    dotConfig.channels[shapeField.columnName] = { value: shapeColumnName, label: getFieldDisplayName(shapeField) };
    // Hollow style: move color from fill → stroke so the symbol outline is visible
    dotConfig.stroke = dotConfig.fill;
    dotConfig.fill = 'none';
    dotConfig.strokeWidth = 1.5;
  } else if (hasManualShapeOverride) {
    dotConfig.symbol = effectiveManualShape;
    dotConfig.stroke = dotConfig.fill;
    dotConfig.fill = 'none';
    dotConfig.strokeWidth = 1.5;
  }
  
  // Disable built-in Observable Plot tooltip (we'll use custom tooltips)
  // dotConfig.tip is not set, which disables the default tooltip
  
  // Calculate domains: use shared domains if provided (for faceting/grids), otherwise calculate from local data.
  // Numeric padding uses DOMAIN_PAD_RATIO; date padding expands by ratio of range.
  // For discrete axes, collect unique values for band scale domain.
  let xDomain: [number, number] | [Date, Date] | string[] | undefined;
  let yDomain: [number, number] | [Date, Date] | string[] | undefined;

  const buildNumericDomain = (values: number[]): [number, number] => {
    const [min, max] = minMax(values);
    const range = max - min;
    const pad = range * DOMAIN_PAD_RATIO;
    return [min - pad, max + pad];
  };
  const buildDateDomain = (values: Date[]): [Date, Date] => {
    // valueOf, not getTime: keeps the µs of PreciseDates so same-millisecond
    // points stay inside the domain and apart.
    const [minTs, maxTs] = minMax(values.map(d => d.valueOf()));
    const range = maxTs - minTs;
    const pad = range * DOMAIN_PAD_RATIO;
    return [viewportDate(minTs - pad), viewportDate(maxTs + pad)];
  };

  if (options?.domain?.x) {
    xDomain = options.domain.x;
  } else if (xIsDiscrete) {
    // For discrete axes, collect unique values
    xDomain = Array.from(new Set(clean.map(d => d[xColumn] as string)));
  } else {
    if (xIsDate) {
      const values = clean.map(d => d[xColumn] as Date);
      xDomain = buildDateDomain(values);
    } else {
      const values = clean.map(d => d[xColumn] as number);
      xDomain = buildNumericDomain(values);
    }
  }
  if (options?.domain?.y) {
    yDomain = options.domain.y;
  } else if (yIsDiscrete) {
    // For discrete axes, collect unique values
    yDomain = Array.from(new Set(clean.map(d => d[yColumn] as string)));
  } else {
    if (yIsDate) {
      const values = clean.map(d => d[yColumn] as Date);
      yDomain = buildDateDomain(values);
    } else {
      const values = clean.map(d => d[yColumn] as number);
      yDomain = buildNumericDomain(values);
    }
  }
  
  const plotOptions: Plot.PlotOptions = {
    x: {
      label: options?.x || xColumn,
      domainKey: xColumn,
      grid: true,
      domain: xDomain,
      nice: false,
      ...(xIsDate ? { type: 'utc' as any, tickFormat: formatDateAxisTick } : {}),
      ...(xIsDiscrete ? { type: 'band' as any, padding: 0.5 } : {})
    } as any,
    y: {
      label: options?.y || yColumn,
      domainKey: yColumn,
      grid: true,
      domain: yDomain,
      nice: false,
      ...(yIsDate ? { type: 'utc' as any, tickFormat: formatDateAxisTick } : {}),
      ...(yIsDiscrete ? { type: 'band' as any, padding: 0.5 } : {})
    } as any,
    r: { type: 'identity' } as any,
    marks: [Plot.dot(budgeted, dotConfig)],
  };

  // Continuous axes are pannable; the full-data domain bounds the viewport.
  const xExtent = xIsDiscrete ? null : domainExtent(xDomain);
  const yExtent = yIsDiscrete ? null : domainExtent(yDomain);
  if (xExtent) declareViewportAxis(plotOptions, 'x', { column: xColumn, extent: xExtent, temporal: xIsDate });
  if (yExtent) declareViewportAxis(plotOptions, 'y', { column: yColumn, extent: yExtent, temporal: yIsDate });

  // Label integration
  if (labelCfg) {
    const labelConfig: LabelRenderConfig = {
      data: visible,
      xColumn,
      yColumn,
      labelFields: labelCfg.labelFields,
      labelsEnabled: labelCfg.labelsEnabled,
      samplingStrategy: labelCfg.samplingStrategy,
      samplingThreshold: labelCfg.samplingThreshold,
      sampleEvery: labelCfg.sampleEvery,
      fontSize: labelCfg.fontSize,
      percentColumns: labelCfg.percentColumns,
      chartType: 'scatter'
    };
    const prepared = prepareLabelData(labelConfig);
    const labelMark = createLegacyLabelMark(prepared, labelConfig, xColumn, yColumn);
    if (labelMark) {
      (plotOptions.marks = plotOptions.marks || []).push(labelMark as any);
    }
  }
  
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
  
  // Add custom tooltip configuration (color is read directly from DOM)
  (plotOptions as any).__customTooltip = {
    enabled: true,
    allowFilterVisible: true,
    // IMPORTANT: tooltip mark-index fallback must match rendered mark order.
    // Scatter renders `budgeted` (sampled + color-sorted), not `clean`.
    // Using `clean` here can produce incorrect tooltip rows when mark elements
    // expose numeric/indexed data (common in transformed marks).
    data: budgeted,
    getFields: createTooltipFieldsGetter(
      [
        { label: xLabel, column: xColumn, valueFormat: options?.valueFormats?.x },
        { label: yLabel, column: yColumn, valueFormat: options?.valueFormats?.y }
      ],
      colorField,
      sizeField,
      tooltipFields,
      undefined, // No excludeColumns
      facetFields,
      [shapeField]
    )
  };

  // When shape encoding is active the dots render as <path fill="none"> symbols.
  // SVG only fires pointer events on the 1.5px stroke outline, making the interior
  // impossible to hover. Add a layer of transparent circles (same position & radius)
  // so the full dot area becomes a hover target. Observable Plot binds __data__ to
  // each element, so the tooltip data lookup works regardless of mark order.
  if (shapeField || hasManualShapeOverride) {
    const hoverR = typeof dotConfig.r === 'function' ? (manualSize || 6) : (dotConfig.r || 6);
    (plotOptions.marks as any[]).push(
      Plot.dot(budgeted, {
        x: xColumn,
        y: yColumn,
        r: hoverR,
        fill: 'transparent',
        stroke: 'transparent',
      })
    );
  }

  return plotOptions;
}


