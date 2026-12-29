// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, UserChartType } from '../../types';
import { getResultColumnName } from '../../utils/fieldUtils';
import { categoryIdentity, compareCategoryValues } from './categoryOrder';
import { toNumeric } from './colorSchemeUtils';
import { dateCategoryFormatOf } from './dateFormatUtils';
import type { DiscretePaletteScale } from './discretePaletteScale';

/**
 * Maps field values to size scale
 */
export interface SizeScale {
  getSizeForValue: (value: any) => number;
  getDefaultSize: () => number;
}

/**
 * The values a size scale maps from: distinct discrete values, or the numeric extent.
 * Dates count by their time; `rawMin` and `rawMax` are the values as the rows hold them.
 */
type SizeDomain =
  | { kind: 'discrete'; values: any[]; hasNull: boolean }
  | { kind: 'continuous'; min: number; max: number; rawMin: any; rawMax: any };

function deriveSizeDomain(data: any[], field: Field): SizeDomain | null {
  // Determine the column name present in the result set.
  // If this is a measure without an explicit aggregation (user dropped a raw measure as size)
  // and the query was aggregated due to other measures, the backend will have applied a default
  // aggregation (we inject SUM in the query layer). In that case, the actual column in the
  // result rows is the aggregated alias (e.g., SUM(col)).
  let columnName = getResultColumnName(field);
  if (field.type === 'measure' && !field.aggregation) {
    const sumAlias = `SUM(${field.columnName})`;
    if (Array.isArray(data) && data.length > 0 && Object.prototype.hasOwnProperty.call(data[0], sumAlias)) {
      columnName = sumAlias; // Use aggregated alias actually returned
    }
  }

  if (field.flavour === 'discrete') {
    // Unique values in their natural order; equal dates are one value.
    const distinctValues = Array.from(
      new Map(data.map(row => [categoryIdentity(row[columnName]), row[columnName]])).values(),
    );
    const values = distinctValues
      .filter(val => val !== null && val !== undefined)
      .sort(compareCategoryValues);
    return { kind: 'discrete', values, hasNull: values.length < distinctValues.length };
  }

  let domain: Extract<SizeDomain, { kind: 'continuous' }> | null = null;
  for (const row of data) {
    const raw = row[columnName];
    const value = toNumeric(raw);
    if (value === null) continue;
    if (!domain) domain = { kind: 'continuous', min: value, max: value, rawMin: raw, rawMax: raw };
    if (value < domain.min) { domain.min = value; domain.rawMin = raw; }
    if (value > domain.max) { domain.max = value; domain.rawMax = raw; }
  }
  return domain;
}

function buildSizeScale(
  domain: SizeDomain | null,
  sizeRange: [number, number],
  manualSize: number
): SizeScale {
  if (!domain || (domain.kind === 'discrete' && domain.values.length === 0)) {
    return {
      getSizeForValue: () => manualSize,
      getDefaultSize: () => manualSize,
    };
  }
  const [minSize, maxSize] = sizeRange;

  if (domain.kind === 'discrete') {
    const uniqueValues = domain.values;

    if (uniqueValues.length === 1) {
      return {
        getSizeForValue: () => (minSize + maxSize) / 2,
        getDefaultSize: () => (minSize + maxSize) / 2,
      };
    }

    // Create mapping where values are equally distributed across the size range
    const sizeStep = (maxSize - minSize) / (uniqueValues.length - 1);
    const valueToSize = new Map<any, number>();
    
    uniqueValues.forEach((value, index) => {
      valueToSize.set(categoryIdentity(value), minSize + (index * sizeStep));
    });

    return {
      getSizeForValue: (value: any) => valueToSize.get(categoryIdentity(value)) ?? manualSize,
      getDefaultSize: () => manualSize,
    };
  } else {
    // Continuous field - linear mapping
    const { min: minValue, max: maxValue } = domain;

    if (minValue === maxValue) {
      return {
        getSizeForValue: () => (minSize + maxSize) / 2,
        getDefaultSize: () => (minSize + maxSize) / 2,
      };
    }

    const scale = (maxSize - minSize) / (maxValue - minValue);

    return {
      getSizeForValue: (value: any) => {
        const numeric = toNumeric(value);
        return numeric === null ? manualSize : minSize + ((numeric - minValue) * scale);
      },
      getDefaultSize: () => manualSize,
    };
  }
}

/**
 * Creates a size scale for mapping field values to sizes
 */
export function createSizeScale(
  data: any[],
  field: Field | null,
  sizeRange: [number, number],
  manualSize: number
): SizeScale {
  return buildSizeScale(field ? deriveSizeDomain(data, field) : null, sizeRange, manualSize);
}

/** Size at which a heatmap square fills its whole cell. */
export const HEATMAP_MANUAL_SIZE_MAX = 50;

/** Side of a heatmap square as a share of its cell side. */
export function normalizeHeatmapCellScale(size: number, fullCellSize: number): number {
  if (!Number.isFinite(size) || fullCellSize <= 0) return 1;
  return Math.max(0.05, Math.min(1, size / fullCellSize));
}

/** How a size legend draws one size: circle radius, stroke width, or square share of a heatmap cell. */
export type SizeLegendGlyph = 'circle' | 'stroke' | 'square';

/**
 * Size legend glyph per chart type; null where the size field does not size
 * individual marks: bar turns it into one band padding, tick ignores it,
 * gantt reads it as duration, pie has its own radius metric, and cdf and
 * density only use the manual thickness.
 */
const SIZE_LEGEND_GLYPH_BY_CHART_TYPE: Record<UserChartType, SizeLegendGlyph | null> = {
  scatter: 'circle',
  'table-refactor': 'circle',
  line: 'stroke',
  heatmap: 'square',
  map: 'circle',
  bar: null,
  tick: null,
  gantt: null,
  pie: null,
  cdf: null,
  density: null,
};

export function getSizeLegendGlyph(chartType: UserChartType | null): SizeLegendGlyph | null {
  return chartType ? SIZE_LEGEND_GLYPH_BY_CHART_TYPE[chartType] : null;
}

/** Number of glyphs a continuous size legend samples from the data minimum to maximum. */
export const SIZE_LEGEND_SAMPLE_COUNT = 5;

export type SizeLegendInfo =
  | ({ kind: 'discrete' } & Pick<DiscretePaletteScale<number>, 'legendEntries' | 'allValues' | 'otherValues'>)
  | { kind: 'continuous'; min: number; max: number; rawMin: any; rawMax: any; sizes: number[] };

/**
 * Legend for the scale `createSizeScale` builds from the same arguments.
 * Discrete: one entry per value, plus a NULL entry when nulls are present.
 * Continuous: sizes sampled at even steps from min to max (a single sample
 * when they are equal). Null when no value gets a size from the field.
 */
export function deriveSizeLegendInfo(
  data: any[],
  field: Field,
  sizeRange: [number, number],
  manualSize: number
): SizeLegendInfo | null {
  const domain = deriveSizeDomain(data, field);
  if (!domain || (domain.kind === 'discrete' && domain.values.length === 0)) return null;
  const scale = buildSizeScale(domain, sizeRange, manualSize);

  if (domain.kind === 'discrete') {
    const nullValues = domain.hasNull ? [null] : [];
    const formatDate = dateCategoryFormatOf(domain.values, field);
    return {
      kind: 'discrete',
      legendEntries: [
        ...domain.values.map(value => ({
          value,
          label: value instanceof Date ? formatDate(value) : String(value),
          item: scale.getSizeForValue(value),
          isOther: false,
        })),
        ...nullValues.map(value => ({
          value,
          label: 'NULL',
          item: scale.getSizeForValue(value),
          isOther: true,
        })),
      ],
      allValues: [...domain.values, ...nullValues],
      otherValues: nullValues,
    };
  }

  const { min, max, rawMin, rawMax } = domain;
  const count = min === max ? 1 : SIZE_LEGEND_SAMPLE_COUNT;
  const sizes = Array.from({ length: count }, (_, i) =>
    scale.getSizeForValue(count === 1 ? min : min + ((max - min) * i) / (count - 1)),
  );
  return { kind: 'continuous', min, max, rawMin, rawMax, sizes };
}
