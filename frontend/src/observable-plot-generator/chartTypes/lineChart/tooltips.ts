// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import type { Field, PinnedTooltipComparison } from '../../../types';
import { resolveColorForRow, type ColorScaleInfo } from '../../utils/colorSchemeUtils';
import { createTooltipFieldsGetter, formatTooltipValue } from '../../utils/tooltipUtils';
import { normalizeTooltipComparisonKey, seriesKeyOf } from './dataPrep';
import type { LineOrientation, SeriesPart } from './types';

function buildPinnedLineComparisonResolver(params: {
  dotData: any[];
  /** Column the lines run along: the series are compared at one of its values. */
  independentColumn: string;
  dependentColumn: string;
  independentLabel: string;
  dependentLabel: string;
  seriesParts: readonly SeriesPart[];
  colorContext: {
    scale: ColorScaleInfo | null;
    field?: Field;
    fallbackColor: string;
  };
  independentField?: Field;
  dependentField?: Field;
}): (datum: any) => PinnedTooltipComparison | undefined {
  const {
    dotData, independentColumn, dependentColumn, independentLabel, dependentLabel,
    seriesParts, colorContext, independentField, dependentField,
  } = params;
  const seriesColumns = seriesParts.map((part) => part.column);

  return (datum: any): PinnedTooltipComparison | undefined => {
    const selectedKey = normalizeTooltipComparisonKey(datum?.[independentColumn]);
    const peers = dotData.filter((row) => normalizeTooltipComparisonKey(row?.[independentColumn]) === selectedKey);

    if (peers.length <= 1) {
      return undefined;
    }

    const selectedValue = datum?.[dependentColumn];
    const suppressPercentages = typeof selectedValue !== 'number' || !Number.isFinite(selectedValue) || selectedValue === 0;

    const items = peers
      .map((row) => {
        const seriesKey = seriesKeyOf(row, seriesColumns);
        const seriesLabel = seriesParts
          .map((part) => formatTooltipValue(row?.[part.column], part.field))
          .join(' · ');
        const rowValue = row?.[dependentColumn];
        const percentDifference = suppressPercentages || typeof rowValue !== 'number' || !Number.isFinite(rowValue)
          ? undefined
          : ((rowValue - selectedValue) / Math.abs(selectedValue)) * 100;

        return {
          seriesKey,
          seriesLabel,
          colorHex: resolveColorForRow(row, colorContext.scale, colorContext.field, colorContext.fallbackColor),
          value: rowValue,
          formattedValue: formatTooltipValue(rowValue, dependentField),
          percentDifference,
          isSelected: row === datum,
        };
      })
      .sort((left, right) => {
        const leftValue = typeof left.value === 'number' && Number.isFinite(left.value) ? Math.abs(left.value) : -Infinity;
        const rightValue = typeof right.value === 'number' && Number.isFinite(right.value) ? Math.abs(right.value) : -Infinity;
        return rightValue - leftValue;
      });

    return {
      title: `All Values At ${formatTooltipValue(datum?.[independentColumn], independentField)}`,
      comparisonBasis: 'plotted-dots',
      xLabel: independentLabel,
      xValue: datum?.[independentColumn],
      xFormattedValue: formatTooltipValue(datum?.[independentColumn], independentField),
      valueLabel: dependentLabel,
      items,
    };
  };
}

export function attachLineTooltipMetadata(params: {
  plotOptions: Plot.PlotOptions;
  dotData: any[];
  xColumn: string;
  yColumn: string;
  xLabel: string;
  yLabel: string;
  colorField?: Field;
  /** Columns splitting the data into lines; enables the pinned per-x comparison. */
  seriesParts: readonly SeriesPart[];
  lineStyleField?: Field;
  colorContext: {
    scale: ColorScaleInfo | null;
    field?: Field;
    fallbackColor: string;
  };
  sizeField?: Field;
  tooltipFields?: Field[];
  tooltipExcludeColumns?: string[];
  facetFields?: Field[];
  xField?: Field;
  yField?: Field;
  orientation: LineOrientation;
}): void {
  const {
    plotOptions,
    dotData,
    xColumn,
    yColumn,
    xLabel,
    yLabel,
    colorField,
    seriesParts,
    lineStyleField,
    colorContext,
    sizeField,
    tooltipFields,
    tooltipExcludeColumns = [],
    facetFields,
    xField,
    yField,
    orientation,
  } = params;

  const alongX = orientation === 'horizontal';
  const independentColumn = alongX ? xColumn : yColumn;

  // Use dotData (not budgetedSorted) because Observable Plot stores numeric
  // indices into the data array passed to Plot.dot() in __data__. The tooltip
  // resolver looks up config.data[index], so it must match the dots' data source.
  (plotOptions as any).__customTooltip = {
    enabled: true,
    data: dotData,
    showVerticalGuideLine: alongX,
    comparisonColorContext: colorContext,
    getPinnedComparison: seriesParts.length > 0 && !tooltipExcludeColumns.includes(independentColumn)
      ? buildPinnedLineComparisonResolver({
          dotData,
          independentColumn,
          dependentColumn: alongX ? yColumn : xColumn,
          independentLabel: alongX ? xLabel : yLabel,
          dependentLabel: alongX ? yLabel : xLabel,
          seriesParts,
          colorContext,
          independentField: alongX ? xField : yField,
          dependentField: alongX ? yField : xField,
        })
      : undefined,
    getFields: createTooltipFieldsGetter(
      [
        { label: xLabel, column: xColumn, sourceField: xField },
        { label: yLabel, column: yColumn, sourceField: yField }
      ],
      colorField,
      sizeField,
      tooltipFields,
      tooltipExcludeColumns,
      facetFields,
      [lineStyleField]
    )
  };
}
