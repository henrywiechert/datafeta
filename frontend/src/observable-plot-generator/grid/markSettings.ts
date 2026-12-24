// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { Field, FieldOverrideState, LineVariant } from '../../types';
import { LabelConfig } from '../types';
import { LineStyleEncoding, resolveManualLineStyle } from '../utils/lineStyleUtils';

/** How marks are drawn: the sheet's settings, or those of a field with overrides. */
export interface MarkSettings {
  colorField?: Field | null;
  colorScheme?: string;
  colorBias?: number;
  colorReversed?: boolean;
  manualColor?: string;
  sizeField?: Field | null;
  sizeRange?: [number, number];
  manualSize?: number;
  lineVariant: LineVariant;
  areaFillOpacity?: number;
  lineStyle?: LineStyleEncoding;
  labels?: LabelConfig;
}

function overriddenLabels(labels: LabelConfig | undefined, override: FieldOverrideState): LabelConfig | undefined {
  if (!labels || override.dataLabelMode === 'off') return undefined;
  return {
    ...labels,
    ...(override.labelFields && override.labelFields.length > 0 && { labelFields: override.labelFields }),
    ...(typeof override.dataLabelFontSize === 'number' && { fontSize: override.dataLabelFontSize }),
    ...(override.dataLabelMode === 'on' && { labelsEnabled: true }),
  };
}

/**
 * The sheet's settings with a field's overrides applied. `fieldById` resolves
 * color and size fields that are stored by id only.
 */
export function applyMarkOverride(
  sheet: MarkSettings,
  override: FieldOverrideState | undefined,
  fieldById: Record<string, Field> = {},
): MarkSettings {
  if (!override) return sheet;
  const byId = (id: string | null | undefined) => (id ? fieldById[id] : undefined);
  return {
    colorField: override.colorField || byId(override.colorFieldId) || sheet.colorField,
    colorScheme: override.colorScheme ?? sheet.colorScheme,
    colorBias: override.colorBias ?? sheet.colorBias,
    colorReversed: override.colorReversed ?? sheet.colorReversed,
    manualColor: override.manualColor || sheet.manualColor,
    sizeField: override.sizeField || byId(override.sizeFieldId) || sheet.sizeField,
    sizeRange: override.sizeRange || sheet.sizeRange,
    manualSize: override.manualSize ?? sheet.manualSize,
    lineVariant: override.lineVariant ?? sheet.lineVariant,
    areaFillOpacity: override.areaFillOpacity ?? sheet.areaFillOpacity,
    // A line style field keeps deciding: it also splits the lines.
    lineStyle: override.manualLineStyle
      ? { scale: null, ...sheet.lineStyle, manual: resolveManualLineStyle(override.manualLineStyle) }
      : sheet.lineStyle,
    labels: overriddenLabels(sheet.labels, override),
  };
}
