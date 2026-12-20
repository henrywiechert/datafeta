// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Channels, QueryResult } from '../../../types';
import LegendPanel from './LegendPanel';
import type { LegendFilterAction } from './LegendPanel';
import BackgroundLegendPanel from './BackgroundLegendPanel';
import ShapeLegendPanel from './ShapeLegendPanel';
import LineStyleLegendPanel from './LineStyleLegendPanel';
import SizeLegendPanel from './SizeLegendPanel';
import type { SizeLegendGlyph } from '../../../observable-plot-generator/utils/sizeUtils';

type LegendFilterHandler = (action: LegendFilterAction, values: any[], allDomainValues: any[]) => void;

export interface ChartLegendsProps {
  channels: Channels;
  queryResult: QueryResult | null;
  /** Rows the colour legend reads when Color is not in `queryResult` (a map's region fills). */
  colorQueryResult?: QueryResult | null;
  showColorLegend: boolean;
  showBackgroundLegend: boolean;
  showShapeLegend: boolean;
  showLineStyleLegend: boolean;
  showSizeLegend: boolean;
  /** How the chart draws size; null when it does not size individual marks. */
  sizeLegendGlyph: SizeLegendGlyph | null;
  onColorFilterAction: LegendFilterHandler;
  onShapeFilterAction: LegendFilterHandler;
  onLineStyleFilterAction: LegendFilterHandler;
  onSizeFilterAction: LegendFilterHandler;
  onHighlightChange: (values: any[] | null) => void;
  clearSelectionRef: React.MutableRefObject<(() => void) | null>;
}

/**
 * The legends of one chart: color, facet background, shape, line style and size.
 * Shown filters are not part of it; the editor stacks them above these
 * legends, and a dashboard gives them their own panel.
 */
const ChartLegends: React.FC<ChartLegendsProps> = ({
  channels,
  queryResult,
  colorQueryResult,
  showColorLegend,
  showBackgroundLegend,
  showShapeLegend,
  showLineStyleLegend,
  showSizeLegend,
  sizeLegendGlyph,
  onColorFilterAction,
  onShapeFilterAction,
  onLineStyleFilterAction,
  onSizeFilterAction,
  onHighlightChange,
  clearSelectionRef,
}) => (
  <>
    {showColorLegend && (
      <LegendPanel
        colorField={channels.color.field}
        queryResult={colorQueryResult ?? queryResult}
        colorScheme={channels.color.scheme}
        colorBias={channels.color.bias}
        colorReversed={channels.color.reversed}
        onFilterAction={
          channels.color.field?.flavour === 'discrete' ? onColorFilterAction : undefined
        }
        onHighlightChange={
          channels.color.field?.flavour === 'discrete' ? onHighlightChange : undefined
        }
        clearSelectionRef={clearSelectionRef}
      />
    )}
    {showBackgroundLegend && (
      <BackgroundLegendPanel
        backgroundField={channels.facetBackground.field}
        queryResult={queryResult}
        colorScheme={channels.facetBackground.scheme}
        opacity={channels.facetBackground.opacity}
      />
    )}
    {showShapeLegend && (
      <ShapeLegendPanel
        shapeField={channels.shape.field}
        queryResult={queryResult}
        onFilterAction={onShapeFilterAction}
      />
    )}
    {showLineStyleLegend && (
      <LineStyleLegendPanel
        lineStyleField={channels.lineStyle.field}
        queryResult={queryResult}
        onFilterAction={onLineStyleFilterAction}
      />
    )}
    {showSizeLegend && sizeLegendGlyph && (
      <SizeLegendPanel
        sizeField={channels.size.field}
        queryResult={queryResult}
        glyph={sizeLegendGlyph}
        sizeRange={channels.size.range}
        manualSize={channels.size.manual}
        onFilterAction={onSizeFilterAction}
      />
    )}
  </>
);

export default ChartLegends;
