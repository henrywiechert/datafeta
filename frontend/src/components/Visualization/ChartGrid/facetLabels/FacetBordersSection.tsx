// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import type { GridHeaderLevel } from '../../../../observable-plot-generator/gridModel';
import { LabelPopoverAction, LabelPopoverSection, ToggleRow } from '../labelPopoverControls';
import { updateDepthOverride } from '../utils/facetLabelUtils';
import { borderWidthOfLevel, FACET_BORDER_WIDTHS_PX, gradedBorderWidths } from '../utils/facetDividers';

const WIDTH_OPTIONS = FACET_BORDER_WIDTHS_PX.map((width) => ({
  value: String(width),
  label: width === 0 ? 'None' : String(width),
}));

interface FacetBordersSectionProps {
  /** All header levels of the direction, outermost first. */
  levels: readonly GridHeaderLevel[];
  /** Show this level only; without it every level gets a row. */
  onlyLevel?: number;
  widthByDepth: number[] | undefined;
  onChange: (widthByDepth: number[]) => void;
}

/**
 * Widths of the lines between facets, one row per header level. A line takes
 * the width of the outermost level that changes there (see `facetDividers`).
 */
const FacetBordersSection: React.FC<FacetBordersSectionProps> = ({ levels, onlyLevel, widthByDepth, onChange }) => {
  const shown = levels
    .map((level, depthIndex) => ({ depthIndex, label: level.fieldLabel || `Level ${depthIndex + 1}` }))
    .filter(({ depthIndex }) => onlyLevel === undefined || depthIndex === onlyLevel);
  if (shown.length === 0) return null;

  return (
    <LabelPopoverSection
      title="Border width (px)"
      action={shown.length > 1 && (
        <LabelPopoverAction onClick={() => onChange(gradedBorderWidths(levels.length))}>Graded</LabelPopoverAction>
      )}
    >
      {shown.map(({ depthIndex, label }) => (
        <ToggleRow
          key={depthIndex}
          label={label}
          value={String(borderWidthOfLevel(widthByDepth, depthIndex))}
          options={WIDTH_OPTIONS}
          onChange={(value) => onChange(updateDepthOverride(widthByDepth, depthIndex, Number(value)))}
        />
      ))}
    </LabelPopoverSection>
  );
};

export default FacetBordersSection;
