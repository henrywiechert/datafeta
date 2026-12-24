// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render } from '@testing-library/react';
import YAxes from './YAxes';
import XAxes from './XAxes';
import { GridResultModel } from '../../../observable-plot-generator/gridModel';
import { buildCategoryTickFormatter } from '../../../observable-plot-generator/utils/categoryTickFormatter';

const mockReceivedOptions: any[] = [];

jest.mock('@observablehq/plot', () => ({
  axisY: (opts: any) => ({ type: 'axisY', opts }),
  axisX: (opts: any) => ({ type: 'axisX', opts }),
}));

jest.mock('../ObservablePlot', () => ({
  __esModule: true,
  default: ({ options }: { options?: any }) => {
    mockReceivedOptions.push(options);
    return <div />;
  },
}));

const LONG_LABEL = 'A category name that is far too long for any gutter';

const gridWith = (axis: 'x' | 'y', axisOptions: any): GridResultModel => ({
  cells: [{
    id: 'cell-0',
    position: { row: 0, col: 0 },
    content: { kind: 'plot', options: { [axis]: axisOptions } },
  }],
} as unknown as GridResultModel);

const renderY = (axisOptions: any, dynamicYAxisPx: number) => {
  render(<YAxes grid={gridWith('y', axisOptions)} rows={1} dynamicYAxisPx={dynamicYAxisPx} rowHeights={[100]} hasRowFacets={false} />);
  return mockReceivedOptions[mockReceivedOptions.length - 1].y.tickFormat;
};

const renderX = (axisOptions: any, dynamicXAxisPx: number) => {
  render(
    <XAxes
      grid={gridWith('x', axisOptions)}
      columns={1}
      dynamicXAxisPx={dynamicXAxisPx}
      plotTemplateColumns="1fr"
      totalContentWidthPx={300}
      xLabelRowPx={20}
      xAxisLabelStyle={{ fontSize: 12, orientation: 'horizontal' } as any}
      onXAxisLabelStyleChange={() => {}}
    />,
  );
  return mockReceivedOptions[mockReceivedOptions.length - 1].x.tickFormat;
};

describe('external axes: category ticks are cut to the gutter', () => {
  beforeEach(() => {
    mockReceivedOptions.length = 0;
  });

  // The chart is generated without the gutter size; the strip, which has it,
  // cuts the labels. Before, the size was fed back and the chart regenerated.
  it('cuts a band y tick to what the gutter holds', () => {
    const tickFormat = renderY(
      { type: 'band', domain: [LONG_LABEL], tickFormat: buildCategoryTickFormatter('y') },
      70,
    );
    expect(tickFormat(LONG_LABEL)).toBe(buildCategoryTickFormatter('y', undefined, 70)(LONG_LABEL));
    expect(tickFormat(LONG_LABEL)).toBe('A categ...');
  });

  it('cuts a band x tick to what the gutter holds', () => {
    const tickFormat = renderX(
      { type: 'band', domain: [LONG_LABEL], tickFormat: buildCategoryTickFormatter('x') },
      60,
    );
    expect(tickFormat(LONG_LABEL)).toBe(buildCategoryTickFormatter('x', undefined, 60)(LONG_LABEL));
  });

  it("leaves a numeric axis's own format alone", () => {
    const percent = (value: number) => `${value * 100}%`;
    const tickFormat = renderY({ domain: [0, 1], tickFormat: percent }, 40);
    expect(tickFormat).toBe(percent);
  });
});
