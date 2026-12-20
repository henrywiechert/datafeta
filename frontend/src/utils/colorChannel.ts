// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { ColorChannel, Field, FieldOverrideState } from '../types';
import { DEFAULT_MANUAL_COLOR, DEFAULT_CATEGORICAL_SCHEME, DEFAULT_SEQUENTIAL_SCHEME, categoricalSchemes } from '../config/colorSchemes';

/**
 * Merge a per-field color override onto the global color channel and return the
 * effective ColorChannel.
 *
 * This is the single source of truth for color-attribute precedence:
 * - categorical/string attributes (`scheme`, `manual`) fall back with `||`,
 *   so an empty string defers to the next level;
 * - numeric/boolean toggles (`bias`, `reversed`) fall back with `??`,
 *   so an explicit `0`/`false` override is honored.
 *
 * `field` lets callers pass an already-resolved color field (e.g. resolved by
 * id from the field registry). Pass `null` to force "no field"; omit the
 * argument entirely to inherit the global field.
 */
export function resolveColorChannel(
  global: ColorChannel,
  override?: FieldOverrideState,
  field?: Field | null,
): ColorChannel {
  return {
    field: field !== undefined ? field : global.field,
    scheme: override?.colorScheme || global.scheme || DEFAULT_CATEGORICAL_SCHEME,
    bias: override?.colorBias ?? global.bias ?? 0,
    reversed: override?.colorReversed ?? global.reversed ?? false,
    manual: override?.manualColor || global.manual || DEFAULT_MANUAL_COLOR,
  };
}

/** Region fills under points with a discrete field: light colours, so the points stand out. */
export const REGION_FILL_CATEGORICAL_SCHEME = 'pastel1';
/** Region fills with a continuous field, when the points' Color already uses the default ramp. */
export const REGION_FILL_ALTERNATE_SEQUENTIAL_SCHEME = 'oranges';

/**
 * The region fill's scheme after `field` is put on Fill by: kept when it suits
 * the field (categorical for discrete, sequential/diverging for continuous),
 * else a default that stays apart from the points' Color (`pointColor`).
 */
export function regionFillSchemeFor(field: Field, currentScheme: string, pointColor: ColorChannel): string {
  const isCategorical = categoricalSchemes.some((scheme) => scheme.id === currentScheme);
  if (field.flavour !== 'continuous') return isCategorical ? currentScheme : REGION_FILL_CATEGORICAL_SCHEME;
  if (!isCategorical && currentScheme) return currentScheme;
  const pointsUseDefaultRamp = pointColor.field?.flavour === 'continuous' && pointColor.scheme === DEFAULT_SEQUENTIAL_SCHEME;
  return pointsUseDefaultRamp ? REGION_FILL_ALTERNATE_SEQUENTIAL_SCHEME : DEFAULT_SEQUENTIAL_SCHEME;
}
