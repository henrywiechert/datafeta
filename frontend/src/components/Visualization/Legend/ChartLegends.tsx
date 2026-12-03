// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Channels, QueryResult } from '../../../types';
import LegendPanel from './LegendPanel';
import type { LegendFilterAction } from './LegendPanel';
import BackgroundLegendPanel from './BackgroundLegendPanel';
import ShapeLegendPanel from './ShapeLegendPanel';
import LineStyleLegendPanel from './LineStyleLegendPanel';

type LegendFilterHandler = (action: LegendFilterAction, values: any[], allDomainValues: any[]) => void;

export interface ChartLegendsProps {
  channels: Channels;
  queryResult: QueryResult | null;
  showColorLegend: boolean;
  showBackgroundLegend: boolean;
  showShapeLegend: boolean;
  showLineStyleLegend: boolean;
  onColorFilterAction: LegendFilterHandler;
  onShapeFilterAction: LegendFilterHandler;
  onLineStyleFilterAction: LegendFilterHandler;
  onHighlightChange: (values: any[] | null) => void;
  clearSelectionRef: React.MutableRefObject<(() => void) | null>;
}

/**
 * The legends of one chart: color, facet background, shape and line style.
 * Shown filters are not part of it; the editor stacks them above these
 * legends, and a dashboard gives them their own panel.
 */
const ChartLegends: React.FC<ChartLegendsProps> = ({
  channels,
  queryResult,
  showColorLegend,
  showBackgroundLegend,
  showShapeLegend,
  showLineStyleLegend,
  onColorFilterAction,
  onShapeFilterAction,
  onLineStyleFilterAction,
  onHighlightChange,
  clearSelectionRef,
}) => (
  <>
    {showColorLegend && (
      <LegendPanel
        colorField={channels.color.field}
        queryResult={queryResult}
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
  </>
);

export default ChartLegends;
