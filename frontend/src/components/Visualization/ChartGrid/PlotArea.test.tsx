// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import PlotArea from './PlotArea';
import { GridCellModel, GridResultModel } from '../../../observable-plot-generator/gridModel';
import { GanttMeasurementResult } from './utils/ganttMeasure';
import { FacetDividersContext } from './utils/facetDividers';

const mockReceivedOptions: any[] = [];

// The test DOM drops a border whose colour is a CSS variable, so the lines get a plain colour here.
jest.mock('../../../config/chartLayoutConfig', () => ({
  ...jest.requireActual('../../../config/chartLayoutConfig'),
  GRID_DIVIDER_COLOR: 'gray',
}));

// Jest cannot load the library; the ticks of time axes (timeAxisTicks) are not drawn here.
jest.mock('@observablehq/plot', () => ({}));
jest.mock('../ObservablePlot', () => ({
  __esModule: true,
  default: ({ plotId, options, onPlotReady }: { plotId?: string; options?: any; onPlotReady?: (el: any) => void }) => {
    mockReceivedOptions.push(options);
    // Give PlotArea a (fake) plot element so handleCellBrushEnd doesn't bail early.
    onPlotReady?.({});
    return <div data-testid={`observable-plot-${plotId ?? 'unknown'}`} />;
  },
}));

jest.mock('./renderers/PieSvgRenderer', () => ({
  __esModule: true,
  default: ({ plotId }: { plotId?: string }) => (
    <div data-testid={`pie-svg-${plotId ?? 'unknown'}`} />
  ),
}));

const mockMapRangeBetween = jest.fn();
jest.mock('./viewport/useViewportGestures', () => ({
  ...jest.requireActual('./viewport/useViewportGestures'),
  mapRangeBetween: (...args: unknown[]) => mockMapRangeBetween(...args),
}));

/** Captures the props BrushOverlay receives so tests can trigger onBrushEnd/onDragStart directly. */
const brushOverlayProps: any[] = [];

jest.mock('./BrushOverlay', () => ({
  __esModule: true,
  default: (props: { children: React.ReactNode }) => {
    brushOverlayProps.push(props);
    return <>{props.children}</>;
  },
}));

/** Lets tests control what the mocked useGanttMeasurement hook returns. */
let mockMeasurement: GanttMeasurementResult | null = null;
const mockGanttHandlers = {
  onBrushMove: jest.fn(),
  onBrushEnd: jest.fn(),
  onDragStart: jest.fn(),
  onCellClick: jest.fn(),
  onGripPointerDown: jest.fn(() => jest.fn()),
};

jest.mock('./hooks/useGanttMeasurement', () => ({
  __esModule: true,
  useGanttMeasurement: () => ({ measurement: mockMeasurement, ...mockGanttHandlers }),
}));

function buildGrid(cells: GridCellModel[]): GridResultModel {
  return {
    cells,
    layout: {
      type: 'grid',
      columns: Math.max(1, ...cells.map((c) => c.position.col + 1)),
      rows: Math.max(1, ...cells.map((c) => c.position.row + 1)),
      columnSizes: ['fr'],
      rowSizes: ['fr'],
    },
  };
}

function area(grid: GridResultModel, brushDisabled?: boolean, isGanttChart?: boolean) {
  return (
    <PlotArea
      grid={grid}
      plotsTranslateRef={React.createRef<HTMLDivElement>()}
      plotTemplateColumns="100px"
      plotRowsSpec="100px"
      totalContentWidthPx={100}
      brushDisabled={brushDisabled}
      isGanttChart={isGanttChart}
    />
  );
}

function renderArea(grid: GridResultModel) {
  return render(area(grid));
}

describe('PlotArea cell dispatch', () => {
  beforeEach(() => {
    mockReceivedOptions.length = 0;
  });
  afterEach(() => cleanup());

  it('renders ObservablePlot for plot cells', () => {
    const grid = buildGrid([
      {
        id: 'plot-1',
        position: { row: 0, col: 0 },
        content: { kind: 'plot', options: {} },
      },
    ]);

    const { getByTestId } = renderArea(grid);
    expect(getByTestId('observable-plot-plot-1')).toBeInTheDocument();
  });

  it('renders PieSvgRenderer for pie cells', () => {
    const grid = buildGrid([
      {
        id: 'pie-1',
        position: { row: 0, col: 0 },
        content: {
          kind: 'pie',
          pieSpec: { slices: [], total: 0, measureLabel: '', colorLabel: '', radiusScale: 1 } as any,
        },
      },
    ]);

    const { getByTestId } = renderArea(grid);
    expect(getByTestId('pie-svg-pie-1')).toBeInTheDocument();
  });

  it('renders a single text row with the value only (no alias prefix)', () => {
    const grid = buildGrid([
      {
        id: 'text-single',
        position: { row: 0, col: 0 },
        content: {
          kind: 'table-cell',
          symbols: [],
          rows: [{ source: 'measure', label: 'Sales', value: '$1,234' }],
        },
      },
    ]);

    const { container, getByText } = renderArea(grid);
    expect(getByText('$1,234')).toBeInTheDocument();
    expect(container.querySelectorAll('span').length).toBe(1);
    // Text-only cell renders no symbol svg.
    expect(container.querySelectorAll('svg').length).toBe(0);
  });

  it('renders stacked text rows as values only, without their field names', () => {
    const grid = buildGrid([
      {
        id: 'text-multi',
        position: { row: 0, col: 0 },
        content: {
          kind: 'table-cell',
          symbols: [],
          rows: [
            { source: 'label', label: 'Region', value: 'East' },
            { source: 'measure', label: 'Sales', value: '$1,234' },
          ],
        },
      },
    ]);

    const { container } = renderArea(grid);
    const spans = Array.from(container.querySelectorAll('span'));
    expect(spans.map((span) => span.textContent)).toEqual(['East', '$1,234']);
    expect(spans.every((span) => !span.hasAttribute('title'))).toBe(true);
  });

  it('draws the colour and style of a text row, the fill of the cell and the ink on it', () => {
    const grid = buildGrid([
      {
        id: 'styled',
        position: { row: 0, col: 0 },
        content: {
          kind: 'table-cell',
          symbols: [],
          rows: [
            { source: 'measure', label: 'Sales', value: '10', color: '#e15759', bold: true },
            { source: 'measure', label: 'Profit', value: '2', italic: true },
          ],
          facetBackground: { backgroundColor: 'rgba(8, 48, 107, 0.6)', isMixed: false },
        },
      },
    ]);

    const { container } = renderArea(grid);
    const cell = container.querySelector('[data-table-cell-id="styled"]') as HTMLElement;
    const [sales, profit] = Array.from(cell.querySelectorAll('span'));
    expect(cell.style.backgroundColor).toBe('rgba(8, 48, 107, 0.6)');
    expect(sales.style.color).toBe('rgb(225, 87, 89)');
    expect(sales.style.fontWeight).toBe('700');
    expect(profit.style.fontStyle).toBe('italic');
    // A row without a colour of its own takes the ink that reads on the fill.
    expect(profit.style.color).toBe('');
    expect((profit.parentElement as HTMLElement).style.color).toBe('white');
  });

  it('does not zoom a table cell on a touch double tap', () => {
    const onCellZoom = jest.fn();
    const grid = buildGrid([
      {
        id: 'cell',
        position: { row: 0, col: 0 },
        content: { kind: 'table-cell', symbols: [], rows: [{ source: 'measure', label: 'Sales', value: '10' }] },
      },
    ]);
    const { container } = render(
      <PlotArea
        grid={grid}
        plotsTranslateRef={React.createRef<HTMLDivElement>()}
        plotTemplateColumns="100px"
        plotRowsSpec="100px"
        totalContentWidthPx={100}
        onCellZoom={onCellZoom}
      />,
    );

    const cell = container.querySelector('[data-table-cell-id="cell"]') as HTMLElement;
    const touch = { pointerType: 'touch', isPrimary: true, clientX: 40, clientY: 60 };
    for (let tap = 0; tap < 2; tap++) {
      fireEvent.pointerDown(cell, touch);
      fireEvent.pointerUp(cell, touch);
    }
    expect(onCellZoom).not.toHaveBeenCalled();
  });

  describe('table cell tooltip', () => {
    const tooltip = () => document.querySelector('.custom-tooltip') as HTMLElement;
    const cell = () => document.querySelector('[data-table-cell-id="cell-east"]') as HTMLElement;
    /** The text inside the cell: events on it must find the cell around it. */
    const cellText = () => cell().querySelector('span') as HTMLElement;
    const tooltipGrid = () => ({
      ...buildGrid([
        {
          id: 'cell-east',
          position: { row: 0, col: 0 },
          content: {
            kind: 'table-cell',
            symbols: [],
            rows: [{ source: 'measure', label: 'Sales', value: '1234' }],
            tooltipFields: [
              { label: 'Region', value: 'East', formattedValue: 'East' },
              { label: 'Sales(sum)', value: 1234, formattedValue: '1234' },
            ],
          },
        },
        { id: 'cell-none', position: { row: 1, col: 0 }, content: { kind: 'empty' } },
      ]),
    } as GridResultModel);

    /** PlotArea reads the cells' container from the ref its parent owns. */
    function renderWithRef(grid: GridResultModel) {
      const ref = React.createRef<HTMLDivElement>();
      return render(
        <PlotArea
          grid={grid}
          plotsTranslateRef={ref}
          plotTemplateColumns="100px"
          plotRowsSpec="100px"
          totalContentWidthPx={100}
        />,
      );
    }

    it('names the fields of the hovered cell and hides when the mouse leaves it', () => {
      renderWithRef(tooltipGrid());
      expect(tooltip().style.display).toBe('none');

      fireEvent.mouseOver(cellText());
      expect(tooltip().style.display).toBe('block');
      expect(tooltip().textContent).toContain('Region:East');
      expect(tooltip().textContent).toContain('Sales(sum):1234');

      fireEvent.mouseOver(cell().parentElement!);
      expect(tooltip().style.display).toBe('none');
    });

    it('pins on a click and unpins on a click elsewhere or Escape', () => {
      renderWithRef(tooltipGrid());

      fireEvent.click(cellText());
      expect(tooltip().className).toContain('custom-tooltip--pinned');
      // A pinned tooltip stays when the mouse moves on.
      fireEvent.mouseLeave(cell().parentElement!);
      expect(tooltip().style.display).toBe('block');

      fireEvent.click(document.body);
      expect(tooltip().style.display).toBe('none');

      fireEvent.click(cellText());
      expect(tooltip().className).toContain('custom-tooltip--pinned');
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(tooltip().style.display).toBe('none');
    });
  });

  it('renders a single SVG symbol for cells with one symbol and no text', () => {
    const grid = buildGrid([
      {
        id: 'mark-1',
        position: { row: 0, col: 0 },
        content: {
          kind: 'table-cell',
          symbols: [{ symbol: 'circle', color: 'steelblue', size: 36 }],
          rows: [],
        },
      },
    ]);

    const { container } = renderArea(grid);
    expect(container.querySelectorAll('svg').length).toBe(1);
    expect(container.querySelectorAll('circle').length).toBe(1);
    expect(container.querySelectorAll('span').length).toBe(0);
  });

  it('renders a preview stack with one element per symbol for mixed cells', () => {
    const grid = buildGrid([
      {
        id: 'mark-mix',
        position: { row: 0, col: 0 },
        content: {
          kind: 'table-cell',
          symbols: [
            { symbol: 'circle', color: 'steelblue', size: 36 },
            { symbol: 'square', color: 'orange', size: 36 },
            { symbol: 'triangle', color: 'green', size: 36 },
          ],
          rows: [],
        },
      },
    ]);

    const { container } = renderArea(grid);
    expect(container.querySelectorAll('circle').length).toBe(1);
    expect(container.querySelectorAll('rect').length).toBe(1);
    expect(container.querySelectorAll('polygon').length).toBe(1);
  });

  it('renders both a symbol and text rows when a cell carries both', () => {
    const grid = buildGrid([
      {
        id: 'mixed',
        position: { row: 0, col: 0 },
        content: {
          kind: 'table-cell',
          symbols: [{ symbol: 'circle', color: 'steelblue', size: 36 }],
          rows: [{ source: 'measure', label: 'Sales', value: '$1,234' }],
        },
      },
    ]);

    const { container, getByText } = renderArea(grid);
    expect(container.querySelectorAll('svg').length).toBe(1);
    expect(container.querySelectorAll('circle').length).toBe(1);
    expect(getByText('$1,234')).toBeInTheDocument();
  });

  it('hands ObservablePlot the same options object when it re-renders for an unrelated reason', () => {
    const grid = buildGrid([
      {
        id: 'plot-1',
        position: { row: 0, col: 0 },
        content: { kind: 'plot', options: { marks: [] } },
      },
    ]);

    const { rerender } = render(area(grid));
    const firstOptions = mockReceivedOptions[mockReceivedOptions.length - 1];

    rerender(area(grid, true));

    // ObservablePlot only skips a redraw when the reference is identical, so a fresh
    // object here would re-run Plot.plot() and replace the SVG of every cell.
    expect(mockReceivedOptions).toHaveLength(2);
    expect(mockReceivedOptions[1]).toBe(firstOptions);
  });

  it('renders a placeholder div for empty cells', () => {
    const grid = buildGrid([
      {
        id: 'empty-1',
        position: { row: 0, col: 0 },
        content: { kind: 'empty' },
      },
    ]);

    const { container } = renderArea(grid);
    // Empty cell wraps in a single div with the emptyCell class hash
    const emptyCells = container.querySelectorAll('div[class*="emptyCell"]');
    expect(emptyCells.length).toBe(1);
  });

  it('draws the lines behind a cell as wide as the facet levels ask for, 1 px by default', () => {
    const cellAt = (row: number, col: number): GridCellModel => (
      { id: `cell-${row}-${col}`, position: { row, col }, content: { kind: 'empty' } }
    );
    const grid = buildGrid([cellAt(0, 0), cellAt(0, 1), cellAt(1, 0), cellAt(1, 1)]);
    const lines = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>('div[class*="emptyCell"]'))
      .map((cell) => [cell.style.borderRightWidth, cell.style.borderBottomWidth]);

    expect(lines(renderArea(grid).container)).toEqual([['1px', '1px'], ['1px', '1px'], ['1px', '1px'], ['1px', '1px']]);
    cleanup();

    const { container } = render(
      <FacetDividersContext.Provider value={{ afterColumn: [3, 1], afterRow: [0, 1] }}>
        {area(grid)}
      </FacetDividersContext.Provider>,
    );
    // No line below the first row, a 3 px line behind the first column.
    expect(lines(container)).toEqual([['3px', ''], ['1px', ''], ['3px', '1px'], ['1px', '1px']]);
  });
});

describe('PlotArea Gantt measurement', () => {
  const plotCellGrid = buildGrid([
    {
      id: 'plot-1',
      position: { row: 0, col: 0 },
      content: { kind: 'plot', options: {} },
    },
  ]);

  beforeEach(() => {
    brushOverlayProps.length = 0;
    mockMeasurement = null;
    Object.values(mockGanttHandlers).forEach((fn) => fn.mockClear());
  });
  afterEach(() => cleanup());

  it('passes measureEnabled to BrushOverlay only when isGanttChart', () => {
    render(area(plotCellGrid, false, true));
    expect(brushOverlayProps[0].measureEnabled).toBe(true);

    brushOverlayProps.length = 0;
    cleanup();

    render(area(plotCellGrid, false, false));
    expect(brushOverlayProps[0].measureEnabled).toBe(false);
  });

  it('wires BrushOverlay onBrushMove/onBrushEnd/onDragStart to the hook', () => {
    render(area(plotCellGrid, false, true));
    const { onBrushMove, onBrushEnd, onDragStart } = brushOverlayProps[0];

    const brush = { axis: 'x' as const, startPx: 12, endPx: 88, gesture: 'measure' as const };
    onBrushMove(brush);
    expect(mockGanttHandlers.onBrushMove).toHaveBeenCalledWith(brush);

    onBrushEnd(brush);
    expect(mockGanttHandlers.onBrushEnd).toHaveBeenCalledWith(brush);

    onDragStart();
    expect(mockGanttHandlers.onDragStart).toHaveBeenCalled();
  });

  it('still forwards the zoom gesture to onBrushEnd (unaffected by measurement wiring)', () => {
    const onBrushEnd = jest.fn();
    render(
      <PlotArea
        grid={plotCellGrid}
        plotsTranslateRef={React.createRef<HTMLDivElement>()}
        plotTemplateColumns="100px"
        plotRowsSpec="100px"
        totalContentWidthPx={100}
        isGanttChart
        onBrushEnd={onBrushEnd}
      />,
    );
    const { onBrushEnd: cellOnBrushEnd } = brushOverlayProps[0];
    const brush = { axis: 'x' as const, startPx: 12, endPx: 88, gesture: 'zoom' as const };
    cellOnBrushEnd(brush);

    expect(mockGanttHandlers.onBrushEnd).toHaveBeenCalledWith(brush);
    expect(onBrushEnd).toHaveBeenCalledWith(expect.objectContaining({ brush }));
  });

  it('renders the band, label, and grips when the hook reports a measurement', () => {
    mockMeasurement = { axis: 'x', leftPx: 10, rightPx: 90, leftSnapped: true, rightSnapped: false, label: '3 days', leftValue: 10, rightValue: 90 };

    const { getByText, container } = render(area(plotCellGrid, false, true));

    expect(getByText('3 days')).toBeInTheDocument();
    // Band + 2 grips = 3 absolutely-positioned overlay divs beyond the plot container.
    expect(container.querySelectorAll('[style*="cursor: ew-resize"]').length).toBe(2);
  });

  it('renders nothing when the hook reports no measurement', () => {
    mockMeasurement = null;
    const { container } = render(area(plotCellGrid, false, true));
    expect(container.querySelectorAll('[style*="cursor: ew-resize"]').length).toBe(0);
  });

  it('wires cell click to onCellClick only when isGanttChart', () => {
    const { container, rerender } = render(area(plotCellGrid, false, true));
    const wrapper = container.querySelector('[class*="plotWrapper"]') as HTMLElement;
    act(() => wrapper.click());
    expect(mockGanttHandlers.onCellClick).toHaveBeenCalledTimes(1);

    mockGanttHandlers.onCellClick.mockClear();
    rerender(area(plotCellGrid, false, false));
    act(() => wrapper.click());
    expect(mockGanttHandlers.onCellClick).not.toHaveBeenCalled();
  });

  it('wires grip pointerdown to onGripPointerDown with the correct end', () => {
    mockMeasurement = { axis: 'x', leftPx: 10, rightPx: 90, leftSnapped: true, rightSnapped: false, label: '3 days', leftValue: 10, rightValue: 90 };
    render(area(plotCellGrid, false, true));

    expect(mockGanttHandlers.onGripPointerDown).toHaveBeenCalledWith('start');
    expect(mockGanttHandlers.onGripPointerDown).toHaveBeenCalledWith('end');
  });
});

describe('PlotArea rectangle zoom on a scatter chart', () => {
  const value = (columnName: string, flavour: 'continuous' | 'discrete' = 'continuous') =>
    ({ id: columnName, columnName, type: 'dimension' as const, flavour, dataType: 'float' as const });
  const gridOf = (xFlavour: 'continuous' | 'discrete') => buildGrid([{
    id: 'plot-1',
    position: { row: 0, col: 0 },
    content: { kind: 'plot', options: {} },
    metadata: { xField: value('depth', xFlavour), yField: value('magnitude') },
  } as any]);
  const renderScatter = (onRectangle: jest.Mock | undefined, xFlavour: 'continuous' | 'discrete' = 'continuous', independentDomains = {}) => {
    brushOverlayProps.length = 0;
    render(
      <PlotArea
        grid={gridOf(xFlavour)}
        plotsTranslateRef={React.createRef<HTMLDivElement>()}
        plotTemplateColumns="100px"
        plotRowsSpec="100px"
        totalContentWidthPx={100}
        viewport={{ independentDomains }}
        onBrushEnd={jest.fn()}
        onRectangle={onRectangle}
      />,
    );
    return brushOverlayProps[0];
  };

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
  });

  it('reports the rectangle in pixels of the cell, with the fields of both axes', () => {
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 10, top: 20, right: 110, bottom: 120, width: 100, height: 100, x: 10, y: 20, toJSON: () => ({}),
    });
    const onRectangle = jest.fn();
    const overlay = renderScatter(onRectangle);
    overlay.onRectangleEnd({ clientX: [30, 70], clientY: [40, 90], global: true });

    expect(onRectangle).toHaveBeenCalledWith(expect.objectContaining({
      x: [20, 60],
      y: [20, 70],
      global: true,
      xField: expect.objectContaining({ columnName: 'depth' }),
      yField: expect.objectContaining({ columnName: 'magnitude' }),
    }));
  });

  it('keeps the one-direction zoom where a rectangle makes no sense', () => {
    // Not a scatter chart.
    expect(renderScatter(undefined).onRectangleEnd).toBeUndefined();
    cleanup();
    // A category axis.
    expect(renderScatter(jest.fn(), 'discrete').onRectangleEnd).toBeUndefined();
    cleanup();
    // The filters apply to every facet, so they can't follow per-facet domains.
    expect(renderScatter(jest.fn(), 'continuous', { y: true }).onRectangleEnd).toBeUndefined();
  });
});

describe('PlotArea zoom on a map', () => {
  const mapGrid = buildGrid([
    { id: 'plot-1', position: { row: 0, col: 0 }, content: { kind: 'plot', options: {} } },
  ]);
  const renderMap = (onMapRectangle: jest.Mock, onBrushEnd: jest.Mock) => {
    brushOverlayProps.length = 0;
    render(
      <PlotArea
        grid={mapGrid}
        plotsTranslateRef={React.createRef<HTMLDivElement>()}
        plotTemplateColumns="100px"
        plotRowsSpec="100px"
        totalContentWidthPx={100}
        onBrushEnd={onBrushEnd}
        onMapRectangle={onMapRectangle}
      />,
    );
    return brushOverlayProps[0];
  };

  beforeEach(() => mockMapRangeBetween.mockReset());
  afterEach(cleanup);

  it('turns a band along a border into a zoom in that direction only', () => {
    mockMapRangeBetween.mockReturnValue({ min: 10, max: 20 });
    const onMapRectangle = jest.fn();
    const onBrushEnd = jest.fn();
    const overlay = renderMap(onMapRectangle, onBrushEnd);
    overlay.onBrushEnd({
      axis: 'y', startPx: 10, endPx: 60, gesture: 'zoom', global: true,
      originAxisPx: 10, currentAxisPx: 60, originCrossAxisPx: 5, currentCrossAxisPx: 5,
    });

    expect(mockMapRangeBetween).toHaveBeenCalledWith(expect.anything(), {}, 'y', [10, 60], undefined);
    expect(onMapRectangle).toHaveBeenCalledWith({ y: { min: 10, max: 20 }, resolution: 0.2, global: true });
    expect(onBrushEnd).not.toHaveBeenCalled();
  });

  it('reports a rectangle with both directions', () => {
    mockMapRangeBetween.mockImplementation((_el, _options, axis) => (axis === 'x' ? { min: 0, max: 10 } : { min: 40, max: 45 }));
    const onMapRectangle = jest.fn();
    const overlay = renderMap(onMapRectangle, jest.fn());
    overlay.onRectangleEnd({ clientX: [100, 200], clientY: [50, 100], global: false });

    expect(onMapRectangle).toHaveBeenCalledWith({ x: { min: 0, max: 10 }, y: { min: 40, max: 45 }, resolution: 0.1, global: false });
  });
});

describe('PlotArea zoom brush on independent axes', () => {
  const plotCellGrid = buildGrid([
    { id: 'plot-1', position: { row: 0, col: 0 }, content: { kind: 'plot', options: {} } },
  ]);

  const renderWith = (independentDomains: { x?: boolean; y?: boolean }, onBrushEnd: jest.Mock) => {
    brushOverlayProps.length = 0;
    render(
      <PlotArea
        grid={plotCellGrid}
        plotsTranslateRef={React.createRef<HTMLDivElement>()}
        plotTemplateColumns="100px"
        plotRowsSpec="100px"
        totalContentWidthPx={100}
        viewport={{ independentDomains }}
        onBrushEnd={onBrushEnd}
      />,
    );
    return brushOverlayProps[0];
  };
  const zoom = (axis: 'x' | 'y') => ({
    axis, startPx: 10, endPx: 60, gesture: 'zoom' as const,
    originAxisPx: 10, currentAxisPx: 60, originCrossAxisPx: 5, currentCrossAxisPx: 5,
  });

  afterEach(() => {
    cleanup();
    document.body.querySelectorAll('[role="status"]').forEach((el) => el.remove());
  });

  it('keeps the brush enabled and filters the shared axis while the other axis is independent', () => {
    const onBrushEnd = jest.fn();
    const overlay = renderWith({ x: true }, onBrushEnd);
    expect(overlay.disabled).toBeFalsy();

    overlay.onBrushEnd(zoom('y'));
    expect(onBrushEnd).toHaveBeenCalledTimes(1);
  });

  it('does not filter an independent axis and explains why', () => {
    const onBrushEnd = jest.fn();
    const overlay = renderWith({ x: true }, onBrushEnd);

    overlay.onBrushEnd(zoom('x'));
    expect(onBrushEnd).not.toHaveBeenCalled();
    expect(document.querySelector('[role="status"]')?.textContent).toMatch(/X axis is independent per facet/);
  });
});

describe('PlotArea pan/zoom clipping', () => {
  afterEach(() => cleanup());

  const cellStyle = (options: any) => {
    const grid = buildGrid([{ id: 'p', position: { row: 0, col: 0 }, content: { kind: 'plot', options } }]);
    const { container } = render(area(grid));
    return (container.querySelector('[class*="plotWrapper"]') as HTMLElement).style;
  };

  it('clips a cell along its pannable axes only', () => {
    const style = cellStyle({ x: { domainKey: 't' }, __viewport: { x: { column: 't', extent: [0, 1] } } });
    expect(style.overflowX).toBe('clip');
    expect(style.overflowY).toBe('');
  });

  it('clips along an axis with a fixed range only if marks reach beyond it', () => {
    const ranged = (overflows: boolean) => cellStyle({ __valueAxes: { y: { fieldId: 'm', range: { max: 1 }, overflows } } });
    expect(ranged(true).overflowY).toBe('clip');
    expect(ranged(true).overflowX).toBe('');
    expect(ranged(false).overflowY).toBe('');
  });

  it('leaves cells without pannable axes unclipped', () => {
    const style = cellStyle({});
    expect(style.overflowX).toBe('');
    expect(style.overflowY).toBe('');
  });
});
