// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { v4 as uuidv4 } from 'uuid';
import { Field, FieldOverrideState, MeasureGroup } from '../types';
import { getResultColumnNameForDateTime } from '../datetime/datetimeUtils';

/**
 * Constants for synthetic field names
 */
export const MEASURE_NAMES_FIELD = 'MeasureNames';
export const MEASURE_VALUES_FIELD = 'MeasureValues';
export const DEFAULT_MEASURE_GROUP_ID = '__all_measures__';
export const DEFAULT_MEASURE_GROUP_NAME = 'Measure Group';

/**
 * Provenance columns the backend appends to every table's column list (and
 * fills per row in a UNION). Bookkeeping, not data: never a column of the
 * table itself and never a useful visual encoding.
 */
export const SOURCE_PROVENANCE_COLUMNS: ReadonlySet<string> = new Set(['_source_database', '_source_table']);

export function createMeasureGroup(members: Field[] = [], name: string = DEFAULT_MEASURE_GROUP_NAME): MeasureGroup {
  return { id: uuidv4(), name, members };
}

/** Wrap a legacy flat measureGroupFields array, keeping field ids so per-member overrides survive. */
export function migrateLegacyMeasureGroup(legacyFields: Field[] | undefined): MeasureGroup {
  return createMeasureGroup(legacyFields ? [...legacyFields] : []);
}

/**
 * Result-column identity of a group member (e.g. "SUM(sales)").
 * Two members with the same identity would collide in the wide query,
 * so exact duplicates are rejected on add/update.
 */
export function getMeasureMemberIdentity(member: Field): string {
  return getResultColumnNameForDateTime({ ...member, aggregation: member.aggregation || 'sum' });
}

/**
 * Label used as the MeasureNames value for a group member.
 * Plain column name unless the column appears more than once in the group
 * (then aggregation-qualified, Tableau-style) or a displayAlias is set.
 */
export function getMeasureMemberLabel(member: Field, members: Field[]): string {
  if (member.displayAlias) return member.displayAlias;
  const duplicated = members.some(
    (other) => other.id !== member.id && other.columnName === member.columnName
  );
  return duplicated ? getMeasureMemberIdentity(member) : member.columnName;
}

/**
 * Check if a field is synthetic (MeasureNames or MeasureValues)
 */
export function isSyntheticField(field: Field): boolean {
  return field.isSynthetic === true;
}

/**
 * Check if a field is MeasureNames
 */
export function isMeasureNamesField(field: Field): boolean {
  return field.syntheticType === 'MeasureNames';
}

/**
 * Check if a field is MeasureValues
 */
export function isMeasureValuesField(field: Field): boolean {
  return field.syntheticType === 'MeasureValues';
}

/**
 * Check if synthetic fields can be generated (i.e., if anything in the dataset is or can be a measure)
 */
export function canGenerateSyntheticFields(availableFields: Field[]): boolean {
  // A numeric column counts also while it is a dimension: it can become a
  // measure, and it starts as a dimension when it holds few distinct values.
  return availableFields.some(field => !field.isSynthetic
    && (field.type === 'measure' || field.dataType === 'integer' || field.dataType === 'float'));
}

/**
 * Create fresh member instances (new ids) for all non-synthetic measures.
 * Used to auto-populate an empty measure group when MeasureValues is placed on an axis.
 */
export function createMembersFromAllMeasures(availableFields: Field[]): Field[] {
  return availableFields
    .filter(field => field.type === 'measure' && !field.isSynthetic)
    .map(field => ({ ...field, id: uuidv4(), axis: undefined }));
}

/**
 * Generate synthetic MeasureNames and MeasureValues fields.
 * Returns an array with both fields if any measure exists, otherwise empty array.
 * Membership of the (per-sheet) measure group does not affect generation.
 */
export function generateSyntheticFields(baseFields: Field[]): Field[] {
  if (!canGenerateSyntheticFields(baseFields)) {
    return [];
  }

  const syntheticGroupId = DEFAULT_MEASURE_GROUP_ID;
  const syntheticFields: Field[] = [];

  // Create MeasureNames field (discrete dimension)
  const measureNamesField: Field = {
    id: uuidv4(),
    columnName: MEASURE_NAMES_FIELD,
    type: 'dimension',
    flavour: 'discrete',
    dataType: 'string',
    isSynthetic: true,
    syntheticType: 'MeasureNames',
    syntheticGroupId,
    isTypeChangeable: false,
    isFlavourChangeable: false,
  };

  // Create MeasureValues field (continuous measure)
  const measureValuesField: Field = {
    id: uuidv4(),
    columnName: MEASURE_VALUES_FIELD,
    type: 'measure',
    flavour: 'continuous',
    dataType: 'float',
    aggregation: 'sum', // Default aggregation
    isSynthetic: true,
    syntheticType: 'MeasureValues',
    syntheticGroupId,
    isTypeChangeable: false,
    isFlavourChangeable: false,
  };

  syntheticFields.push(measureNamesField, measureValuesField);

  return syntheticFields;
}

/**
 * Get the names of all measures (for use in MeasureNames dimension values)
 */
export function getMeasureNames(availableFields: Field[]): string[] {
  return availableFields
    .filter(field => field.type === 'measure' && !field.isSynthetic)
    .map(field => field.columnName);
}

/**
 * Check if any field in the array uses synthetic fields
 */
export function hasSyntheticFieldUsage(fields: Field[]): boolean {
  return fields.some(field => field.isSynthetic === true);
}

/**
 * Build a mapping from MeasureNames string values to their field overrides.
 * This allows chart generators to apply per-measure colors/styles when rendering unpivoted data.
 * 
 * @param measureValuesSourceFields - Group members contributing to MeasureValues
 * @param fieldOverrides - Per-field overrides keyed by member ID
 * @returns Map from member label (the MeasureNames value) to its override
 */
export function buildMeasureNamesOverrideMap(
  measureValuesSourceFields: Field[],
  fieldOverrides: Record<string, FieldOverrideState>
): Map<string, FieldOverrideState> {
  const overrideMap = new Map<string, FieldOverrideState>();
  
  for (const sourceField of measureValuesSourceFields) {
    const override = fieldOverrides[sourceField.id];
    if (override) {
      overrideMap.set(getMeasureMemberLabel(sourceField, measureValuesSourceFields), override);
    }
  }
  
  return overrideMap;
}

/**
 * Get the color override for a specific MeasureNames value.
 * Returns undefined if no override is set.
 * 
 * @param measureName - The MeasureNames value (e.g., "Revenue")
 * @param overrideMap - Map built by buildMeasureNamesOverrideMap
 * @returns The manual color override, or undefined
 */
export function getMeasureNameColor(
  measureName: string,
  overrideMap: Map<string, FieldOverrideState>
): string | undefined {
  const override = overrideMap.get(measureName);
  return override?.manualColor;
}

/**
 * Build an explicit color mapping from MeasureNames values to colors.
 * This creates a domain/range pair for Observable Plot categorical color scales.
 * 
 * @param measureValuesSourceFields - Group members contributing to MeasureValues
 * @param fieldOverrides - Per-field overrides keyed by member ID
 * @returns Object with domain (member labels) and range (colors), or null if no overrides
 */
export function buildMeasureNamesColorScale(
  measureValuesSourceFields: Field[],
  fieldOverrides: Record<string, FieldOverrideState>
): { domain: string[]; range: string[] } | null {
  const domain: string[] = [];
  const range: string[] = [];
  let hasOverrides = false;
  
  for (const sourceField of measureValuesSourceFields) {
    domain.push(getMeasureMemberLabel(sourceField, measureValuesSourceFields));
    const override = fieldOverrides[sourceField.id];
    if (override?.manualColor) {
      range.push(override.manualColor);
      hasOverrides = true;
    } else {
      // Push undefined placeholder - will use default scheme color
      range.push('');
    }
  }
  
  // Only return if at least one override was found
  return hasOverrides ? { domain, range } : null;
}
