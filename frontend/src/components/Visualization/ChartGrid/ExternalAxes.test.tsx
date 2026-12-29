// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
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

describe('external axes: range of a value axis', () => {
  const grid = (axis: 'x' | 'y') => {
    const model = gridWith(axis, { label: 'temp', domain: [0, 105] });
    (model.cells[0].content as any).options.__valueAxes = { [axis]: { fieldId: 'temp' } };
    return model;
  };
  const axes = {
    y: (props: object) => <YAxes grid={grids.y} rows={1} dynamicYAxisPx={40} rowHeights={rowHeights} hasRowFacets={false} {...props} />,
    x: (props: object) => (
      <XAxes
        grid={grids.x}
        columns={1}
        dynamicXAxisPx={40}
        plotTemplateColumns="1fr"
        totalContentWidthPx={300}
        xLabelRowPx={20}
        xAxisLabelStyle={labelStyle}
        onXAxisLabelStyleChange={noop}
        {...props}
      />
    ),
  };
  const grids = { x: grid('x'), y: grid('y') };
  const rowHeights = [100];
  const labelStyle = { fontSize: 12, orientation: 'horizontal' } as any;
  const noop = () => {};

  it.each(['x', 'y'] as const)('can be edited on %s once there is a handler', (axis) => {
    const { rerender } = render(axes[axis]({}));
    expect(screen.queryByRole('button', { name: 'Value axis of temp' })).toBeNull();

    const valueAxisActions = { onRangeChange: jest.fn(), onStartChange: jest.fn(), onStartChangeForAll: jest.fn(), onSharesChange: jest.fn() };
    rerender(axes[axis]({ valueAxisActions }));
    fireEvent.click(screen.getByRole('button', { name: 'Value axis of temp' }));
    fireEvent.change(screen.getByLabelText('Max'), { target: { value: '100' } });
    fireEvent.blur(screen.getByLabelText('Max'));
    expect(valueAxisActions.onRangeChange).toHaveBeenCalledWith('temp', { max: 100 });
  });
});

describe('external axes: while an end of a value axis is dragged', () => {
  it('the numbers follow on all scales of the measure, until the new chart arrives', () => {
    const cellAt = (row: number, fieldId: string, domain: number[]) => ({
      id: `cell-${row}`,
      position: { row, col: 0 },
      content: { kind: 'plot', options: { y: { label: fieldId, domain }, __valueAxes: { y: { fieldId } } } },
    });
    const gridOf = (max: number) => ({ cells: [cellAt(0, 'temp', [0, max]), cellAt(1, 'temp', [50, max]), cellAt(2, 'load', [0, 7])] }) as unknown as GridResultModel;
    const valueAxisActions = { onRangeChange: jest.fn(), onStartChange: jest.fn(), onStartChangeForAll: jest.fn(), onSharesChange: jest.fn() };
    const strip = (model: GridResultModel) => (
      <YAxes grid={model} rows={3} dynamicYAxisPx={40} rowHeights={[100, 100, 100]} hasRowFacets={false} valueAxisActions={valueAxisActions} />
    );
    const shown = () => mockReceivedOptions.slice(-3).map((options) => options.y.domain);

    const before = gridOf(100);
    const { rerender } = render(strip(before));
    const zone = screen.getAllByTestId('axis-range-drag-y-max')[0];
    zone.parentElement!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 40, height: 100 }) as DOMRect;
    const down = new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 5, clientY: 10 });
    Object.defineProperty(down, 'pointerType', { value: 'mouse' });
    fireEvent(zone, down);
    fireEvent.pointerMove(document, { clientX: 5, clientY: 55 });
    expect(shown()).toEqual([[0, 200], [50, 200], [0, 7]]);

    fireEvent.pointerUp(document);
    expect(valueAxisActions.onRangeChange.mock.calls).toEqual([['temp', { max: 200 }]]);
    expect(shown()).toEqual([[0, 200], [50, 200], [0, 7]]);

    rerender(strip(gridOf(150)));
    expect(shown()).toEqual([[0, 150], [50, 150], [0, 7]]);
  });
});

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

describe('external axes: font size of category labels', () => {
  const markOf = (type: string) => {
    const { marks } = mockReceivedOptions[mockReceivedOptions.length - 1];
    return marks.find((mark: any) => mark.type === type).opts;
  };
  const yAxes = (axisOptions: any, categoryFontSize?: number) => (
    <YAxes grid={gridWith('y', axisOptions)} rows={1} dynamicYAxisPx={70} rowHeights={[100]} hasRowFacets={false} categoryFontSize={categoryFontSize} />
  );

  it('follows the setting on y, for categories only', () => {
    const band = { type: 'band', domain: ['a'] };
    const { rerender } = render(yAxes(band));
    expect(markOf('axisY').fontSize).toBe(10);
    rerender(yAxes(band, 16));
    expect(markOf('axisY').fontSize).toBe(16);
    rerender(yAxes({ domain: [0, 5] }, 16));
    expect(markOf('axisY').fontSize).toBeUndefined();
  });

  it('follows the setting on x', () => {
    render(
      <XAxes
        grid={gridWith('x', { type: 'band', domain: ['a'] })}
        columns={1}
        dynamicXAxisPx={40}
        plotTemplateColumns="1fr"
        totalContentWidthPx={300}
        xLabelRowPx={20}
        xAxisLabelStyle={{ fontSize: 12, orientation: 'horizontal', categoryFontSize: 16 } as any}
        onXAxisLabelStyleChange={() => {}}
      />,
    );
    expect(markOf('axisX').fontSize).toBe(16);
  });
});
