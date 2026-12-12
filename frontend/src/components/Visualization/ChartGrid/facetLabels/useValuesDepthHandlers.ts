// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback } from 'react';
import {
  FacetLabelAlign,
  FacetWrapMode,
} from '../../../../contexts/VisualizationContext/types';
import { updateDepthOverride } from '../utils/facetLabelUtils';

interface ValuesDepthOverrides<TOrientation extends string> {
  orientationByDepth?: TOrientation[];
  horizontalAlignByDepth?: FacetLabelAlign[];
  verticalAlignByDepth?: FacetLabelAlign[];
  wrapModeByDepth?: FacetWrapMode[];
}

/**
 * Popover handlers that write per-depth overrides for the facet value level
 * currently being edited (`activeDepth`). No-ops while no level is active.
 */
export function useValuesDepthHandlers<TOrientation extends string>(
  style: ValuesDepthOverrides<TOrientation>,
  activeDepth: { depthIndex: number } | null,
  onStyleChange: (updates: ValuesDepthOverrides<TOrientation>) => void,
) {
  const handleAlignChange = useCallback((axis: 'horizontal' | 'vertical', alignment: FacetLabelAlign) => {
    if (!activeDepth) return;

    if (axis === 'horizontal') {
      const nextValues = updateDepthOverride(style.horizontalAlignByDepth, activeDepth.depthIndex, alignment);
      if (nextValues !== style.horizontalAlignByDepth) {
        onStyleChange({ horizontalAlignByDepth: nextValues });
      }
      return;
    }

    const nextValues = updateDepthOverride(style.verticalAlignByDepth, activeDepth.depthIndex, alignment);
    if (nextValues !== style.verticalAlignByDepth) {
      onStyleChange({ verticalAlignByDepth: nextValues });
    }
  }, [activeDepth, onStyleChange, style.horizontalAlignByDepth, style.verticalAlignByDepth]);

  const handleOrientationChange = useCallback((orientation: TOrientation) => {
    if (!activeDepth) return;

    const nextValues = updateDepthOverride(style.orientationByDepth, activeDepth.depthIndex, orientation);
    if (nextValues !== style.orientationByDepth) {
      onStyleChange({ orientationByDepth: nextValues });
    }
  }, [activeDepth, onStyleChange, style.orientationByDepth]);

  const handleWrapModeChange = useCallback((wrapMode: FacetWrapMode) => {
    if (!activeDepth) return;

    const nextValues = updateDepthOverride(style.wrapModeByDepth, activeDepth.depthIndex, wrapMode);
    if (nextValues !== style.wrapModeByDepth) {
      onStyleChange({ wrapModeByDepth: nextValues });
    }
  }, [activeDepth, onStyleChange, style.wrapModeByDepth]);

  return { handleAlignChange, handleOrientationChange, handleWrapModeChange };
}
