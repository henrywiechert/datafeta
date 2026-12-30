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
import { backgroundSchemeIdFor } from '../../../observable-plot-generator/utils/facetBackgroundUtils';

type LegendFilterHandler = (action: LegendFilterAction, values: any[], allDomainValues: any[]) => void;

export interface ChartLegendsProps {
  channels: Channels;
  queryResult: QueryResult | null;
  /** Rows of a map's region fills (their own query), for the Fill by legend. */
  regionFillQueryResult?: QueryResult | null;
  /**
   * A measure on Background (table cells): its value per cell, which the
   * gradient spans. The query's rows are finer where another field splits the cells.
   */
  backgroundCellResult?: QueryResult | null;
  showColorLegend: boolean;
  showRegionFillLegend?: boolean;
  showBackgroundLegend: boolean;
  showShapeLegend: boolean;
  showLineStyleLegend: boolean;
  showSizeLegend: boolean;
  /** How the chart draws size; null when it does not size individual marks. */
  sizeLegendGlyph: SizeLegendGlyph | null;
  onColorFilterAction: LegendFilterHandler;
  /** Give values of the color field a manual color, or null: back to automatic. */
  onCategoryColorChange?: (values: any[], color: string | null) => void;
  onShapeFilterAction: LegendFilterHandler;
  onLineStyleFilterAction: LegendFilterHandler;
  onSizeFilterAction: LegendFilterHandler;
  onHighlightChange: (values: any[] | null) => void;
  clearSelectionRef: React.MutableRefObject<(() => void) | null>;
}

/**
 * The legends of one chart: color, a map's region fill, facet background,
 * shape, line style and size.
 * Shown filters are not part of it; the editor stacks them above these
 * legends, and a dashboard gives them their own panel.
 */
const ChartLegends: React.FC<ChartLegendsProps> = ({
  channels,
  queryResult,
  regionFillQueryResult = null,
  backgroundCellResult = null,
  showColorLegend,
  showRegionFillLegend = false,
  showBackgroundLegend,
  showShapeLegend,
  showLineStyleLegend,
  showSizeLegend,
  sizeLegendGlyph,
  onColorFilterAction,
  onCategoryColorChange,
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
        queryResult={queryResult}
        colorScheme={channels.color.scheme}
        colorBias={channels.color.bias}
        colorReversed={channels.color.reversed}
        categories={channels.color.categories}
        onCategoryColorChange={channels.color.categories ? onCategoryColorChange : undefined}
        onFilterAction={
          channels.color.field?.flavour === 'discrete' ? onColorFilterAction : undefined
        }
        onHighlightChange={
          channels.color.field?.flavour === 'discrete' ? onHighlightChange : undefined
        }
        clearSelectionRef={clearSelectionRef}
      />
    )}
    {showRegionFillLegend && (
      <LegendPanel
        colorField={channels.regionFill.field}
        queryResult={regionFillQueryResult}
        colorScheme={channels.regionFill.scheme}
        colorBias={channels.regionFill.bias}
        colorReversed={channels.regionFill.reversed}
      />
    )}
    {/* A measure on Background (table cells) is a gradient, read like the one of Color. */}
    {showBackgroundLegend && channels.facetBackground.field?.flavour === 'continuous' && (
      <LegendPanel
        channelLabel="Background"
        colorField={channels.facetBackground.field}
        queryResult={backgroundCellResult ?? queryResult}
        colorScheme={backgroundSchemeIdFor(channels.facetBackground.field, channels.facetBackground.scheme)}
      />
    )}
    {showBackgroundLegend && channels.facetBackground.field?.flavour !== 'continuous' && (
      <BackgroundLegendPanel
        backgroundField={channels.facetBackground.field}
        queryResult={queryResult}
        colorScheme={backgroundSchemeIdFor(channels.facetBackground.field, channels.facetBackground.scheme)}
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
