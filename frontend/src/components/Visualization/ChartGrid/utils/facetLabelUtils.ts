// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { formatDateCategory } from '../../../../observable-plot-generator/utils/dateFormatUtils';
import { FacetLabelAlign, FacetLabelStyles } from '../../../../contexts/VisualizationContext/types';
import { formatBin } from '../../../../utils/binningUtils';
import { timelinePartOf } from '../../../../datetime/datetimeSemantics';
import { formatTimelineValue } from '../../../../datetime/datetimeDisplayFormat';
import { Field, UserChartType } from '../../../../types';

/**
 * Format a value of a facet field. Uses ISO-style format for Dates, cut to the
 * unit of a timeline ("2025-01" for a month), ranges for bins, otherwise String().
 */
export function formatFacetValue(val: any, field?: Field): string {
  if (val instanceof Date) {
    const timelinePart = timelinePartOf(field);
    return (timelinePart && formatTimelineValue(val, timelinePart)) || formatDateCategory(val);
  }
  return (field?.binWidth !== undefined ? formatBin(val, field.binWidth) : null) ?? String(val);
}

export function formatFacetAxisTitle(levels: Array<{ fieldLabel: string }> | undefined): string {
  return (levels || [])
    .map((level) => level.fieldLabel)
    .filter((label) => label && label.length > 0)
    .join(' | ');
}

/**
 * Get CSS properties for text orientation.
 */
export function getOrientationStyles(
  orientation: 'horizontal' | 'vertical' | 'angled',
  fontSize: number,
): React.CSSProperties {
  switch (orientation) {
    case 'vertical':
      return {
        writingMode: 'vertical-rl',
        transform: 'rotate(180deg)',
        fontSize: `${fontSize}px`,
      };
    case 'angled':
      return {
        transform: 'rotate(-45deg)',
        transformOrigin: 'center',
        fontSize: `${fontSize}px`,
      };
    case 'horizontal':
    default:
      return {
        fontSize: `${fontSize}px`,
      };
  }
}

export function resolveDepthValue<T>(
  byDepth: readonly T[] | undefined,
  shared: T | undefined,
  depthIndex: number,
  fallback: T,
): T {
  return byDepth?.[depthIndex] ?? shared ?? fallback;
}

export function resolveFlexAlignment(alignment: FacetLabelAlign): React.CSSProperties['justifyContent'] {
  switch (alignment) {
    case 'start':
      return 'flex-start';
    case 'end':
      return 'flex-end';
    case 'center':
    default:
      return 'center';
  }
}

export function resolveTextAlignment(alignment: FacetLabelAlign): React.CSSProperties['textAlign'] {
  switch (alignment) {
    case 'start':
      return 'left';
    case 'end':
      return 'right';
    case 'center':
    default:
      return 'center';
  }
}

export function updateDepthOverride<T>(
  values: T[] | undefined,
  depthIndex: number,
  nextValue: T,
): T[] {
  const currentValues = values ?? [];
  if (currentValues[depthIndex] === nextValue) return currentValues;

  const nextValues = [...currentValues];
  nextValues[depthIndex] = nextValue;
  return nextValues;
}

function shouldUseTableHorizontalFacetValues(style: FacetLabelStyles['leftValues']): boolean {
  return style.orientation === 'vertical' && (style.orientationByDepth?.length ?? 0) === 0;
}

export function getEffectiveFacetLabelStyles(
  facetLabelStyles: FacetLabelStyles,
  globalChartType: UserChartType | null | undefined,
): FacetLabelStyles {
  if (globalChartType !== 'table-refactor' || !shouldUseTableHorizontalFacetValues(facetLabelStyles.leftValues)) {
    return facetLabelStyles;
  }

  return {
    ...facetLabelStyles,
    leftValues: {
      ...facetLabelStyles.leftValues,
      orientation: 'horizontal',
    },
  };
}
