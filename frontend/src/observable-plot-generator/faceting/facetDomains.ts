// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { CategoryColors, CategoryOrders, Field, FieldOverrideState } from '../../types';
import { SharedDomains } from '../types';
import { computeSharedMeasureDomains } from '../domains/measureDomains';
import { computeSharedNumericDomains, computeSharedCategoricalDomains } from '../domains/numericDomains';
import { deriveColorScaleInfo, applyMeasureNameColorOverrides, resolveContextColorChannel } from '../utils/colorSchemeUtils';

// Re-export SharedDomains for backward compatibility
export type { SharedDomains };

/**
 * Compute all shared domains needed for faceting.
 * This centralizes domain computation logic that was duplicated across facetGenerator and coreGridGenerator.
 * 
 * @param measureValuesSourceFields - Optional source measures for MeasureValues (for per-measure color overrides)
 * @param fieldOverrides - Optional per-field overrides (for per-measure color overrides)
 * @param stacked - Whether rows sharing a cell/category stack (see computeSharedMeasureDomains).
 *   Without a categoryField, bars stand at the values of the continuous dimensions on the other axis
 * @param fitsData - Which measure domains are fitted to the data instead of starting at zero
 * @param categoryOrders - Orders of the categorical domains
 */
export function computeSharedDomainsForFaceting(
  data: any[],
  xFields: Field[],
  yFields: Field[],
  colorField?: Field,
  categoryField?: Field,
  facetFields?: Field[],
  colorSchemeId?: string,
  colorBias?: number,
  colorReversed?: boolean,
  measureValuesSourceFields?: Field[],
  fieldOverrides?: Record<string, FieldOverrideState>,
  stacked?: boolean,
  colorCategories?: CategoryColors,
  fitsData?: (field: Field) => boolean,
  categoryOrders?: CategoryOrders
): SharedDomains {
  // Compute shared measure domains
  const continuousOf = (fields: Field[], type: Field['type']) =>
    fields.filter((f) => f.type === type && f.flavour === 'continuous');
  const measureDomainsOf = (measures: Field[], categories: Field | Field[] | undefined) =>
    computeSharedMeasureDomains(data, measures, [], colorField, categories, facetFields, stacked, fitsData);
  const measureDomains = stacked && !categoryField
    ? {
        ...measureDomainsOf(continuousOf(xFields, 'measure'), continuousOf(yFields, 'dimension')),
        ...measureDomainsOf(continuousOf(yFields, 'measure'), continuousOf(xFields, 'dimension')),
      }
    : measureDomainsOf(continuousOf([...xFields, ...yFields], 'measure'), categoryField);

  // Compute shared numeric domains (for continuous dimensions and measures)
  const numericDomains = computeSharedNumericDomains(data, xFields as any[], yFields as any[]);

  // Compute categorical domains for ALL discrete dimensions (xFields, yFields, and categoryField)
  // This ensures shared X/Y domain across facets for discrete dimensions
  const discreteFields = [
    ...xFields.filter((f: any) => f.type === 'dimension' && f.flavour === 'discrete'),
    ...yFields.filter((f: any) => f.type === 'dimension' && f.flavour === 'discrete'),
    ...(categoryField ? [categoryField] : [])
  ];
  const categoricalDomains = discreteFields.length > 0
    ? computeSharedCategoricalDomains(data, discreteFields, categoryOrders)
    : {};

  // Compute shared color domain
  let colorScale = colorField ? deriveColorScaleInfo(data, resolveContextColorChannel({ colorField, colorScheme: colorSchemeId, colorBias, colorReversed, colorCategories })) : null;
  
  // Apply per-measure color overrides if color field is MeasureNames and we have source fields
  colorScale = applyMeasureNameColorOverrides(
    colorScale,
    colorField,
    measureValuesSourceFields,
    fieldOverrides
  );

  return {
    measure: measureDomains as Record<string, [number, number]>,
    numeric: numericDomains,
    categorical: categoricalDomains,
    colorScale,
  };
}

