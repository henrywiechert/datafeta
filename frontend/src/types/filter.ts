// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Filter Types
 * Filter configuration and metadata
 */

import { DateTimePart, DateTimeMode } from './field';

export type FilterType = 'discrete' | 'continuous' | 'datetime' | 'measure';
export type DiscreteFilterMatchMode = 'selection' | 'pattern';
export type DiscretePatternOperator = 'like' | 'ilike';
/** How a discrete filter's checkbox list is loaded. Missing ⇒ 'all'. */
export type DiscreteValueListMode = 'all' | 'relevant';
/**
 * What the ticked values of a discrete filter mean. Missing ⇒ 'include'.
 * 'exclude' stores the ticked values in `excludedValues` (with an empty `selectedValues`),
 * so values that appear later are kept instead of dropped.
 */
export type DiscreteSelectionMode = 'include' | 'exclude';

// Filter scope: sheet (per-sheet, persisted) or session (global, ephemeral)
export type FilterScope = 'sheet' | 'session';

// Base filter configuration
interface BaseFilterConfig {
  fieldId: string;
  columnName: string;
  type: FilterType;
  dateTimePart?: DateTimePart;
  dateTimeMode?: DateTimeMode;
  // Scope of the filter - 'sheet' (default) or 'session' (global, ephemeral)
  scope?: FilterScope;
  // Whether this filter was created by the chart zoom brush
  isZoomFilter?: boolean;
}

// Discrete filter: user selects from available values
export interface DiscreteFilterConfig extends BaseFilterConfig {
  type: 'discrete';
  selectedValues: any[];
  matchMode?: DiscreteFilterMatchMode;
  pattern?: string;
  patternOperator?: DiscretePatternOperator;
  isInversePattern?: boolean;
  // Optimization: when excluding fewer values than including, store the exclusion list
  // so the query builder can use NOT IN instead of IN for a smaller query payload.
  excludedValues?: any[];
  /** Missing ⇒ 'include'. See DiscreteSelectionMode. */
  selectionMode?: DiscreteSelectionMode;
  totalAvailableCount?: number;
  /**
   * Value-list mode for the discrete picker.
   * - 'all': full column distinct values (default when missing)
   * - 'relevant': distinct values constrained by other discrete filters
   */
  valueListMode?: DiscreteValueListMode;
}

// Continuous filter: user sets min/max range
export interface ContinuousFilterConfig extends BaseFilterConfig {
  type: 'continuous';
  min: number | null;
  max: number | null;
  /**
   * True when bounds sitting at the dataset extreme should be stored as null so
   * they follow the loaded dataset. Missing ⇒ derived from the bounds themselves
   * (an unbounded end implies adapt), so configurations saved before this flag
   * existed — and zoom filters, which always pin both ends — keep their behaviour.
   */
  adaptToRange?: boolean;
  /**
   * Also keep rows where the column is NULL, e.g. rows of stacked or joined
   * tables that do not carry the column. Missing ⇒ NULL rows are filtered out.
   */
  includeNulls?: boolean;
  /**
   * Stacked (union) tables only: names of the tables the filter applies to. The
   * others skip it even when they carry the column. Missing ⇒ every table that
   * has the column.
   */
  unionTables?: string[];
}

// DateTime filter: user sets date range
export interface DateTimeFilterConfig extends BaseFilterConfig {
  type: 'datetime';
  startDate: string | null;
  endDate: string | null;
  /**
   * Label of the preset the range came from (e.g. 'Last 7 Days'), or undefined
   * for a hand-picked range. Relative presets are recalculated against the
   * current time when a saved configuration is loaded, so "Last 7 Days" stays
   * the last 7 days instead of freezing the week it was saved in.
   */
  preset?: string;
}

// Measure filter: filters on the aggregated value of a measure (→ HAVING clause).
// 'columnName' must equal the measure alias (e.g. "SUM(revenue)").
export interface MeasureFilterConfig extends BaseFilterConfig {
  type: 'measure';
  min: number | null;
  max: number | null;
}

// Union type for all filter configurations
export type FilterConfig = DiscreteFilterConfig | ContinuousFilterConfig | DateTimeFilterConfig | MeasureFilterConfig;

// Metadata for filter configuration (available values or ranges)
interface BaseFilterMetadata {
  fieldId: string;
  columnName: string;
  type: FilterType;
  loading: boolean;
  error?: string;
}

export interface DiscreteFilterMetadata extends BaseFilterMetadata {
  type: 'discrete';
  availableValues: any[];
  totalCount?: number;
  originalTotalCount?: number;
  isPartial?: boolean;
  warningMessage?: string;
  appliedRegexQuery?: string;
  /**
   * True when `availableValues` was fetched under sibling discrete filters (Relevant
   * mode), i.e. it is a subset of the column's real value universe. Consumers must not
   * derive `totalAvailableCount` or `excludedValues` from such a list.
   */
  constrainedByOtherFilters?: boolean;
}

export interface ContinuousFilterMetadata extends BaseFilterMetadata {
  type: 'continuous';
  /**
   * Dataset range. Null when the column holds no non-NULL value, because the
   * range comes straight from SQL MIN()/MAX(), which return NULL for an
   * all-NULL (or empty) column.
   */
  min: number | null;
  max: number | null;
}

export interface DateTimeFilterMetadata extends BaseFilterMetadata {
  type: 'datetime';
  min: string;
  max: string;
}

export interface MeasureFilterMetadata extends BaseFilterMetadata {
  type: 'measure';
  min: number;
  max: number;
}

export type FilterMetadata = DiscreteFilterMetadata | ContinuousFilterMetadata | DateTimeFilterMetadata | MeasureFilterMetadata;
