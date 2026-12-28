// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { formatPercent } from '../../utils/valueFormat';
import { formatBin } from '../../utils/binningUtils';
import type * as Plot from '@observablehq/plot';
import { getAggregationSpec } from '../../aggregations';
import { TooltipField, Field } from '../../types';
import type { ChartGenerationContext } from '../types';
import { resolveContextColorChannel } from './colorSchemeUtils';
import { getResultColumnName, getFieldDisplayName } from '../../utils/fieldUtils';
import { getFieldColumnName } from '../helpers/fields';
import { formatDateTimeDisplay } from '../../datetime/datetimeDisplayFormat';
import { originalValue } from '../../datetime/dateTimeValueModel';
import { resolveDateTime } from '../../datetime/datetimeSemantics';

/**
 * Class name for a transparent hover-dot mark whose circles stand in for the
 * rect bound to the same row. The tooltip listener highlights that rect (and
 * takes its colour) instead of the invisible circle.
 */
export const RECT_HOVER_PROXY_CLASS = 'rect-hover-proxy';

/**
 * Set on the rendered group of a mark whose rows are not the chart's rows
 * (e.g. the event layer): the tooltip fields of its row at an index. Plot binds
 * each element to its row index, which only means something in the mark's own data.
 */
const OWN_TOOLTIP_PROPERTY = '__ownTooltipFields';

/** A mark `render` option giving the mark's elements tooltips from `rows`, the mark's data. */
export function ownTooltipRender(rows: any[], getFields: (row: any) => TooltipField[]): Plot.RenderFunction {
  return (index, scales, values, dimensions, context, next) => {
    const group = next!(index, scales, values, dimensions, context);
    if (group) (group as any)[OWN_TOOLTIP_PROPERTY] = (i: number) => getFields(rows[i]);
    return group;
  };
}

/**
 * The tooltip fields of `el` when its mark has tooltips of its own (see
 * ownTooltipRender); null for every other element. Plot may wrap the
 * elements (clipping), so the mark's group is searched up to the SVG root.
 */
export function ownTooltipFieldsOf(el: Element): (() => TooltipField[]) | null {
  const i = (el as any).__data__;
  if (typeof i !== 'number') return null;
  for (let node = el.parentElement; node && node.tagName.toLowerCase() !== 'svg'; node = node.parentElement) {
    const getFields = (node as any)[OWN_TOOLTIP_PROPERTY];
    if (typeof getFields === 'function') return () => getFields(i);
  }
  return null;
}

/**
 * Build a tooltip-specific label for a field.
 * For measures with an aggregation, appends the aggregation: "myVar(sum)".
 * For dimensions or fields without aggregation, returns the plain display name.
 */
function tooltipLabel(field: Field, aliasLookup?: Record<string, string>): string {
  const base = getFieldDisplayName(field, aliasLookup);
  if (field.type === 'measure' && field.aggregation) {
    return `${base}(${field.aggregation})`;
  }
  return base;
}

/**
 * Enhance a pre-computed label with aggregation info from a sourceField.
 * When the sourceField is a measure with an aggregation and the label doesn't
 * already contain the aggregation suffix, the suffix is appended.
 */
function enrichLabelWithAggregation(label: string, sourceField?: Field): string {
  if (sourceField?.type === 'measure' && sourceField.aggregation) {
    const suffix = `(${sourceField.aggregation})`;
    if (!label.endsWith(suffix)) {
      return `${label}${suffix}`;
    }
  }
  return label;
}

/**
 * Whether a field's tooltip value represents a full timestamp that should be
 * rendered as a human-readable date/time.
 *
 * Datetime fields extracted as a distinct part (e.g. hour 0-23, weekday 1-7)
 * carry small integer values, not timestamps, so they are excluded.
 */
function isDateTimeDisplayField(field?: Field): boolean {
  if (!resolveDateTime(field).isTemporalValue) return false;
  // An aggregate only stays a timestamp if it keeps the column's type: MEDIAN or
  // MIN of a datetime is still a date, COUNT of one is an integer.
  const spec = getAggregationSpec(field!.aggregation);
  if (spec && !spec.preservesColumnType) return false;
  return true;
}

/**
 * Format a value for tooltip display with appropriate precision and formatting.
 *
 * Datetime values (Date instances, or raw timestamps on datetime fields) are
 * rendered as human-readable UTC strings, consistent with axis ticks and the
 * table view. Everything else keeps its numeric/string formatting.
 */
export function formatTooltipValue(val: any, sourceField?: Field, valueFormat = sourceField?.valueFormat): string {
  if (val == null) return 'null';
  const bin = sourceField?.binWidth !== undefined ? formatBin(val, sourceField.binWidth) : null;
  if (bin !== null) return bin;
  // 'auto' shows only the precision the value actually carries: whole seconds
  // stay as-is, while a DateTime64(6) column keeps its microseconds.
  if (val instanceof Date) {
    return formatDateTimeDisplay(val, { precision: 'auto' }) ?? String(val);
  }
  if (isDateTimeDisplayField(sourceField)) {
    const formatted = formatDateTimeDisplay(val, { precision: 'auto' });
    if (formatted != null) return formatted;
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return String(val);
    if (valueFormat === 'percent') return formatPercent(val);
    return Number.isInteger(val) ? val.toString() : val.toFixed(2);
  }
  return String(val);
}

/**
 * Find the Field in a chart context (axes, color, tooltip dropzone) that produced
 * a result column, so tooltip rows can carry `sourceField` (needed for filter icons).
 */
export function resolveFieldByColumn(context: ChartGenerationContext, columnName?: string): Field | undefined {
  if (!columnName) return undefined;
  const color = resolveContextColorChannel(context);
  const candidates = [
    ...context.xFields,
    ...context.yFields,
    ...(color.field ? [color.field] : []),
    ...(context.tooltipFields || []),
  ];
  return candidates.find((field) => getResultColumnName(field) === columnName || field.columnName === columnName);
}

/**
 * Create tooltip field configuration for chart types
 * 
 * @param mainFields - Primary fields to show (e.g., X, Y, dimension). `valueFormat` formats the value where
 *   no `sourceField` is given.
 *   Each entry may optionally carry the originating `sourceField` so that
 *   downstream consumers (e.g. filter-from-tooltip) have full metadata.
 * @param colorField - Optional color encoding field
 * @param sizeField - Optional size encoding field
 * @param tooltipFields - Additional user-selected tooltip fields
 * @param excludeColumns - Columns to exclude from tooltip
 * @param facetFields - Fields used for faceting (shown at top of tooltip for context)
 * @param encodingFields - Further encoding fields (e.g. shape, line style), shown after size
 */
export function createTooltipFieldsGetter(
  mainFields: { label: string; column: string; sourceField?: Field; valueFormat?: Field['valueFormat'] }[],
  colorField?: Field,
  sizeField?: Field,
  tooltipFields?: Field[],
  excludeColumns?: string[],
  facetFields?: Field[],
  encodingFields: Array<Field | undefined> = []
): (d: any) => TooltipField[] {
  return (d: any): TooltipField[] => {
    const fields: TooltipField[] = [];
    const exclude = new Set(excludeColumns || []);
    
    // Add facet fields first (at top for context)
    if (facetFields && facetFields.length > 0) {
      facetFields.forEach((f) => {
        const colName = getFieldColumnName(f);
        if (!exclude.has(colName)) {
          const value = originalValue(d, colName);
          fields.push({
            label: getFieldDisplayName(f),
            value: value,
            formattedValue: formatTooltipValue(value, f),
            sourceField: f,
            rawValue: value,
          });
          exclude.add(colName);
        }
      });
    }
    
    // Add main fields (e.g., X, Y, dimension, etc.)
    mainFields.forEach(({ label, column, sourceField, valueFormat }) => {
      if (!exclude.has(column)) {
        const value = originalValue(d, column);
        fields.push({ 
          label: enrichLabelWithAggregation(label, sourceField), 
          value: value,
          formattedValue: formatTooltipValue(value, sourceField, valueFormat),
          sourceField,
          rawValue: value,
        });
        // A field also dropped in the tooltip zone must not be listed twice
        exclude.add(column);
      }
    });
    
    // Add color field if present
    if (colorField) {
      const colorColumnName = getResultColumnName(colorField);
      if (!exclude.has(colorColumnName)) {
        const value = originalValue(d, colorColumnName);
        fields.push({ 
          label: tooltipLabel(colorField), 
          value: value,
          formattedValue: formatTooltipValue(value, colorField),
          sourceField: colorField,
          rawValue: value,
        });
        exclude.add(colorColumnName);
      }
    }
    
    // Add size field if present
    if (sizeField) {
      const sizeColumnName = getResultColumnName(sizeField);
      if (!exclude.has(sizeColumnName)) {
        const value = originalValue(d, sizeColumnName);
        fields.push({ 
          label: tooltipLabel(sizeField), 
          value: value,
          formattedValue: formatTooltipValue(value, sizeField),
          sourceField: sizeField,
          rawValue: value,
        });
        exclude.add(sizeColumnName);
      }
    }

    // Add further encoding fields (shape, line style) if present
    for (const encodingField of encodingFields) {
      if (!encodingField) continue;
      const columnName = getResultColumnName(encodingField);
      if (!exclude.has(columnName)) {
        const value = originalValue(d, columnName);
        fields.push({
          label: tooltipLabel(encodingField),
          value: value,
          formattedValue: formatTooltipValue(value, encodingField),
          sourceField: encodingField,
          rawValue: value,
        });
        exclude.add(columnName);
      }
    }
    
    // Add additional tooltip fields (avoid duplicates)
    if (tooltipFields) {
      tooltipFields.forEach(tf => {
        const colName = getResultColumnName(tf);
        if (colName && !exclude.has(colName)) {
          const value = originalValue(d, colName);
          fields.push({ 
            label: tooltipLabel(tf), 
            value: value,
            formattedValue: formatTooltipValue(value, tf),
            sourceField: tf,
            rawValue: value,
          });
        }
      });
    }
    
    return fields;
  };
}

