// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { FacetTopValuesLabelStyle } from '../../../../contexts/VisualizationContext/types';
import { buildHierarchicalHeaderSegments } from '../utils/hierarchicalHeaderUtils';
import { renderWithBreaks } from '../utils/labelUtils';
import {
  formatFacetValue,
  getOrientationStyles,
  resolveDepthValue,
  resolveFlexAlignment,
  resolveTextAlignment,
} from '../utils/facetLabelUtils';

/** Value style fields shared by the top and left facet value bands. */
export type FacetValuesStyle = Pick<
  FacetTopValuesLabelStyle,
  | 'fontSize'
  | 'orientation'
  | 'orientationByDepth'
  | 'horizontalAlign'
  | 'verticalAlign'
  | 'horizontalAlignByDepth'
  | 'verticalAlignByDepth'
  | 'wrapMode'
  | 'wrapModeByDepth'
>;

interface FacetValueLevelProps {
  /** `rows`: segments run down the left band; `cols`: across the top band. */
  axis: 'rows' | 'cols';
  levelIdx: number;
  orderedTuples: any[][];
  /** Cell tracks contributed by each tuple along the header axis. */
  baseSpan: number;
  valuesStyle: FacetValuesStyle;
  defaultOrientation: 'horizontal' | 'vertical';
  /** Axis-specific cell styling (borders, fixed track size). */
  cellStyle?: React.CSSProperties;
  onValueClick: (event: React.MouseEvent<HTMLDivElement>, levelIdx: number, label: string) => void;
}

/**
 * Renders the value cells of one facet hierarchy level. Track 1 of the
 * cross axis holds the facet title, so level `n` sits on track `n + 2`.
 */
const FacetValueLevel: React.FC<FacetValueLevelProps> = ({
  axis,
  levelIdx,
  orderedTuples,
  baseSpan,
  valuesStyle,
  defaultOrientation,
  cellStyle,
  onValueClick,
}) => {
  const horizontalAlign = resolveDepthValue(
    valuesStyle.horizontalAlignByDepth,
    valuesStyle.horizontalAlign,
    levelIdx,
    'center',
  );
  const verticalAlign = resolveDepthValue(
    valuesStyle.verticalAlignByDepth,
    valuesStyle.verticalAlign,
    levelIdx,
    'center',
  );
  const wrapMode = resolveDepthValue(
    valuesStyle.wrapModeByDepth,
    valuesStyle.wrapMode,
    levelIdx,
    'wrap',
  );
  const orientation = resolveDepthValue(
    valuesStyle.orientationByDepth,
    valuesStyle.orientation,
    levelIdx,
    defaultOrientation,
  );
  const shouldWrap = wrapMode === 'wrap';
  const isVerticalOrientation = orientation === 'vertical';
  const orientationStyles = getOrientationStyles(orientation, valuesStyle.fontSize);
  const segments = buildHierarchicalHeaderSegments(orderedTuples, levelIdx, baseSpan, 1);
  const crossTrack = levelIdx + 2;

  // The label sticks to the visible edge(s) of the scroll layer while its
  // segment is on screen. It must not fill the cell along the scroll axis,
  // otherwise it has no room to move.
  const scrollAxisAlign = axis === 'rows' ? verticalAlign : horizontalAlign;
  const stickToStart = scrollAxisAlign !== 'end' ? 0 : undefined;
  const stickToEnd = scrollAxisAlign !== 'start' ? 0 : undefined;
  const stickyOffsets: React.CSSProperties = axis === 'rows'
    ? { top: stickToStart, bottom: stickToEnd }
    : { left: stickToStart, right: stickToEnd };
  const wrapsHorizontally = shouldWrap && !isVerticalOrientation;
  const wrapsVertically = shouldWrap && isVerticalOrientation;

  return (
    <>
      {segments.map((seg) => {
        const label = formatFacetValue(seg.value);
        const span = `${seg.startIndex} / span ${seg.span}`;
        return (
          <div
            key={`${axis}-level-${levelIdx}-tuple-${seg.firstTupleIndex}`}
            onClick={(event) => onValueClick(event, levelIdx, label)}
            title={label}
            style={{
              gridColumn: axis === 'rows' ? crossTrack : span,
              gridRow: axis === 'rows' ? span : crossTrack,
              display: 'flex',
              alignItems: resolveFlexAlignment(verticalAlign),
              justifyContent: resolveFlexAlignment(horizontalAlign),
              background: 'transparent',
              padding: shouldWrap ? '2px 4px' : 0,
              // `clip` instead of `hidden`: a `hidden` cell becomes the scroll
              // container of the sticky label and pins it to the cell itself.
              overflow: 'clip',
              cursor: 'pointer',
              ...cellStyle,
            }}
          >
            <div
              style={{
                position: 'sticky',
                ...stickyOffsets,
                whiteSpace: shouldWrap ? 'normal' : 'nowrap',
                overflowWrap: shouldWrap ? 'anywhere' : undefined,
                wordBreak: shouldWrap ? 'break-word' : undefined,
                width: wrapsHorizontally && axis === 'rows' ? '100%' : undefined,
                maxWidth: wrapsHorizontally && axis === 'cols' ? '100%' : undefined,
                height: wrapsVertically && axis === 'cols' ? '100%' : undefined,
                maxHeight: wrapsVertically ? '100%' : undefined,
                textAlign: resolveTextAlignment(horizontalAlign),
                padding: shouldWrap ? 0 : '2px 0',
                ...orientationStyles,
              }}
            >
              {renderWithBreaks(label)}
            </div>
          </div>
        );
      })}
    </>
  );
};

export default FacetValueLevel;
