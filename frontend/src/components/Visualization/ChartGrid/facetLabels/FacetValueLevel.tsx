// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { FacetTopValuesLabelStyle } from '../../../../contexts/VisualizationContext/types';
import { categoryValueKey } from '../../../../observable-plot-generator/utils/categoryColors';
import type { Field } from '../../../../types';
import { T } from '../../../../theme/tokens';
import type { HierarchicalHeaderSegment } from '../utils/hierarchicalHeaderUtils';
import { CATEGORY_SELECTION_ATTRIBUTE } from '../categorySelection';
import { dividerBorder, useFacetDividers } from '../utils/facetDividers';
import { renderWithBreaks } from '../utils/labelUtils';
import {
  facetValueFormatOf,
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

export interface FacetValueLevelProps {
  /** `rows`: segments run down the left band; `cols`: across the top band. */
  axis: 'rows' | 'cols';
  levelIdx: number;
  /** The field whose values the headers show. */
  field?: Field;
  segments: HierarchicalHeaderSegment[];
  valuesStyle: FacetValuesStyle;
  defaultOrientation: 'horizontal' | 'vertical';
  /** Axis-specific cell styling (borders across the levels, fixed track size). */
  cellStyle?: React.CSSProperties;
  onClick: (event: React.MouseEvent<HTMLDivElement>, segment: HierarchicalHeaderSegment) => void;
  onContextMenu?: (event: React.MouseEvent<HTMLDivElement>, segment: HierarchicalHeaderSegment) => void;
  onPointerDown?: (event: React.PointerEvent<HTMLDivElement>, segment: HierarchicalHeaderSegment) => void;
  onCell?: (segment: HierarchicalHeaderSegment, element: HTMLElement | null) => void;
  /** Keys of the selected values; set if values can be selected at all. */
  selectedKeys?: Set<string>;
  /** Where dragged headers would land: before a header, or behind it. */
  dropLine?: { segment: HierarchicalHeaderSegment; behind: boolean };
}

/**
 * Renders the value cells of one facet hierarchy level. Track 1 of the
 * cross axis holds the facet title, so level `n` sits on track `n + 2`.
 */
const FacetValueLevel: React.FC<FacetValueLevelProps> = ({
  axis,
  levelIdx,
  field,
  segments,
  valuesStyle,
  defaultOrientation,
  cellStyle,
  onClick,
  onContextMenu,
  onPointerDown,
  onCell,
  selectedKeys,
  dropLine,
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

  const format = facetValueFormatOf(segments.map((seg) => seg.value), field);
  const dividers = useFacetDividers();
  return (
    <>
      {segments.map((seg) => {
        const label = format(seg.value);
        const isSelected = selectedKeys?.has(categoryValueKey(seg.value));
        const span = `${seg.startIndex} / span ${seg.span}`;
        // The line behind the header continues the one between the facets below or beside it.
        const lastTrack = seg.startIndex + seg.span - 2;
        const endBorder: React.CSSProperties = axis === 'rows'
          ? { borderBottom: dividerBorder(dividers.afterRow, lastTrack) }
          : { borderRight: dividerBorder(dividers.afterColumn, lastTrack) };
        return (
          <div
            key={`${axis}-level-${levelIdx}-tuple-${seg.firstTupleIndex}`}
            {...(selectedKeys && { [CATEGORY_SELECTION_ATTRIBUTE]: '' })}
            ref={onCell && ((element) => onCell(seg, element))}
            onClick={(event) => onClick(event, seg)}
            onContextMenu={onContextMenu && ((event) => onContextMenu(event, seg))}
            onPointerDown={onPointerDown && ((event) => onPointerDown(event, seg))}
            title={label}
            style={{
              gridColumn: axis === 'rows' ? crossTrack : span,
              gridRow: axis === 'rows' ? span : crossTrack,
              display: 'flex',
              alignItems: resolveFlexAlignment(verticalAlign),
              justifyContent: resolveFlexAlignment(horizontalAlign),
              background: isSelected ? T.accentTintStrong : 'transparent',
              boxShadow: isSelected ? `inset 0 0 0 1px ${T.accentRing}` : undefined,
              padding: shouldWrap ? '2px 4px' : 0,
              // `clip` instead of `hidden`: a `hidden` cell becomes the scroll
              // container of the sticky label and pins it to the cell itself.
              overflow: 'clip',
              cursor: 'pointer',
              userSelect: selectedKeys ? 'none' : undefined,
              ...cellStyle,
              ...endBorder,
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
      {dropLine && (
        <div
          data-testid="facet-drop-line"
          style={{
            ...(axis === 'rows'
              ? {
                  gridColumn: crossTrack,
                  gridRow: `${dropLine.segment.startIndex} / span ${dropLine.segment.span}`,
                  alignSelf: dropLine.behind ? 'end' : 'start',
                  height: 3,
                }
              : {
                  gridColumn: `${dropLine.segment.startIndex} / span ${dropLine.segment.span}`,
                  gridRow: crossTrack,
                  justifySelf: dropLine.behind ? 'end' : 'start',
                  width: 3,
                }),
            zIndex: 1,
            pointerEvents: 'none',
            backgroundColor: T.textAccent,
          }}
        />
      )}
    </>
  );
};

export default FacetValueLevel;
