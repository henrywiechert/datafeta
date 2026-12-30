// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { backgroundCellRows, generateTableGrid, shouldRenderSymbols, TableGridInput } from './tableGrid';
import { ColorChannel, Field } from '../../types';
import { TableGridCellModel } from '../gridModel';
import {
  DEFAULT_CHART_COLOR,
  MIN_NON_PLOT_GRID_ROW_PX,
  TABLE_DEFAULT_CELL_WIDTH_PX,
  TABLE_MAX_AUTO_CELL_WIDTH_PX,
  TABLE_MIN_CELL_HEIGHT_PX,
  TABLE_MIN_CELL_WIDTH_PX,
} from '../../config/chartLayoutConfig';

function dimField(id: string, columnName: string, dataType: 'string' | 'integer' = 'string'): Field {
  return {
    id,
    columnName,
    type: 'dimension',
    flavour: 'discrete',
    dataType,
  };
}

/**
 * Helper for measure fields. Pass the raw underlying column name (e.g. `sales`);
 * the aggregation alias (`SUM(sales)`) is computed by `getFieldColumnName`.
 */
function measureField(id: string, columnName: string, aggregation: 'sum' | 'count' | 'max' = 'sum'): Field {
  return {
    id,
    columnName,
    type: 'measure',
    flavour: 'continuous',
    dataType: 'integer',
    aggregation,
  } as Field;
}

function color(field: Field | null, scheme = ''): ColorChannel {
  return { field, scheme, bias: 0, reversed: false, manual: '' };
}

function buildInput(overrides: Partial<TableGridInput> & {
  rows?: any[];
  xFields?: Field[];
  yFields?: Field[];
}): TableGridInput {
  const { rows = [], xFields = [], yFields = [], ...rest } = overrides;
  return {
    xFields,
    yFields,
    rows,
    ...rest,
  };
}

describe('generateTableGrid', () => {
  describe('shouldRenderSymbols', () => {
    it('renders a presence dot for a bare table (no labels, no encoding)', () => {
      expect(shouldRenderSymbols(buildInput({}))).toBe(true);
    });

    it('renders symbols when a measure is on the X/Y shelf without a label field', () => {
      const sales = measureField('m-sales', 'sales');
      expect(shouldRenderSymbols(buildInput({ xFields: [sales] }))).toBe(true);
      expect(shouldRenderSymbols(buildInput({ yFields: [sales] }))).toBe(true);
    });

    it('does NOT render a stray presence dot for a label-only table', () => {
      const note = dimField('dim-note', 'note');
      expect(shouldRenderSymbols(buildInput({ labelFields: [note] }))).toBe(false);
    });

    it('renders symbols alongside labels when Size or Shape holds a field', () => {
      const note = dimField('dim-note', 'note');
      const shape = dimField('dim-shape', 'shape');
      const sales = measureField('m-sales', 'sales');
      expect(shouldRenderSymbols(buildInput({ labelFields: [note], shapeField: shape }))).toBe(true);
      expect(shouldRenderSymbols(buildInput({ labelFields: [note], sizeField: sales }))).toBe(true);
    });

    it('renders no symbol for a Color field alone: it colours the text', () => {
      const note = dimField('dim-note', 'note');
      const sales = measureField('m-sales', 'sales');
      expect(shouldRenderSymbols(buildInput({ labelFields: [note], color: color(sales) }))).toBe(false);
    });

    it('renders a presence dot when the labels are switched off', () => {
      const note = dimField('dim-note', 'note');
      expect(shouldRenderSymbols(buildInput({ labelFields: [note], labelsEnabled: false }))).toBe(true);
    });
  });

  describe('text, symbols and colour', () => {
    const region = dimField('dim-region', 'region');
    const segment = dimField('dim-segment', 'segment');
    const sales = measureField('m-sales', 'sales');
    const contentOf = (cell: unknown) => (cell as TableGridCellModel).content;

    it('colours the text by the Color field, each row of a cell in the colour of its value', () => {
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        color: color(segment, 'tableau10'),
        rows: [
          { region: 'East', segment: 'Retail', 'SUM(sales)': 10 },
          { region: 'East', segment: 'Online', 'SUM(sales)': 10 },
        ],
      }));

      const { rows, symbols } = contentOf(grid.cells[0]);
      expect(symbols).toEqual([]);
      // Equal values stay apart: their colours say which is which.
      expect(rows.map((row) => row.value)).toEqual(['10', '10']);
      expect(rows[0].color).toMatch(/^#/);
      expect(rows[1].color).toMatch(/^#/);
      expect(rows[0].color).not.toBe(rows[1].color);
    });

    it('gives the colour to the symbol when the cell has one, and leaves the text in the normal ink', () => {
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        sizeField: sales,
        color: color(segment, 'tableau10'),
        rows: [{ region: 'East', segment: 'Retail', 'SUM(sales)': 10 }],
      }));

      const { rows, symbols } = contentOf(grid.cells[0]);
      expect(symbols).toHaveLength(1);
      expect(symbols[0].color).not.toBe(DEFAULT_CHART_COLOR);
      expect(rows[0].color).toBeUndefined();
    });

    it('hides the text and shows coloured symbols while the labels are switched off', () => {
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        labelsEnabled: false,
        color: color(segment, 'tableau10'),
        rows: [{ region: 'East', segment: 'Retail', 'SUM(sales)': 10 }],
      }));

      const { rows, symbols, tooltipFields } = contentOf(grid.cells[0]);
      expect(rows).toEqual([]);
      expect(symbols).toHaveLength(1);
      // The tooltip still tells the value.
      expect(tooltipFields!.map((f) => f.label)).toContain('sales(sum)');
    });

    it('writes the rows of a bold or italic Label field in that style', () => {
      const profit = measureField('m-profit', 'profit');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [{ ...sales, labelBold: true }, { ...profit, labelItalic: true }],
        rows: [{ region: 'East', 'SUM(sales)': 10, 'SUM(profit)': 2 }],
      }));

      expect(contentOf(grid.cells[0]).rows).toEqual([
        { source: 'measure', label: 'sales', value: '10', bold: true },
        { source: 'measure', label: 'profit', value: '2', italic: true },
      ]);
    });
  });

  it('makes a row as high as the most text rows of its cells need', () => {
    const region = dimField('dim-region', 'region');
    const segment = dimField('dim-segment', 'segment');
    const sales = measureField('m-sales', 'sales');
    const grid = generateTableGrid(buildInput({
      yFields: [region],
      labelFields: [sales],
      labelFontSize: 10,
      color: color(segment, 'tableau10'),
      rows: [
        { region: 'East', segment: 'Retail', 'SUM(sales)': 10 },
        { region: 'West', segment: 'Retail', 'SUM(sales)': 20 },
        { region: 'West', segment: 'Online', 'SUM(sales)': 30 },
        { region: 'West', segment: 'Partner', 'SUM(sales)': 40 },
        { region: 'West', segment: 'Other', 'SUM(sales)': 50 },
      ],
    }));

    // One line keeps the compact default; four lines of 10 px need 4 x 11.5 + 3 x 2 + 5.
    expect(grid.layout.rowSizes).toEqual([MIN_NON_PLOT_GRID_ROW_PX, 57]);
  });

  describe('cell fill from the Background field', () => {
    const region = dimField('dim-region', 'region');
    const segment = dimField('dim-segment', 'segment');
    const sales = measureField('m-sales', 'sales');
    const fillOf = (cell: unknown) => (cell as TableGridCellModel).content.facetBackground;

    it('fills each cell by a measure, as a gradient over its range', () => {
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        background: { field: sales, scheme: 'blues', opacity: 0.6 },
        rows: [
          { region: 'East', 'SUM(sales)': 10 },
          { region: 'North', 'SUM(sales)': 55 },
          { region: 'West', 'SUM(sales)': 100 },
        ],
      }));

      const fills = grid.cells.map((cell) => fillOf(cell)?.backgroundColor);
      expect(fills.every((fill) => /^rgba\(\d+, \d+, \d+, 0.6\)$/.test(fill ?? ''))).toBe(true);
      expect(new Set(fills).size).toBe(3);
    });

    it('uses a gradient for a measure even if a list of colours is stored', () => {
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        background: { field: sales, scheme: 'tableau10', opacity: 0.12 },
        rows: [{ region: 'East', 'SUM(sales)': 10 }, { region: 'West', 'SUM(sales)': 100 }],
      }));

      // The pale end of the default gradient, not the first colour of the list.
      expect(fillOf(grid.cells[0])?.backgroundColor).toBe('rgba(247, 251, 255, 0.12)');
    });

    it('fills by a discrete field and leaves a cell with several of its values unfilled', () => {
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        background: { field: segment, scheme: 'tableau10', opacity: 0.2 },
        rows: [
          { region: 'East', segment: 'Retail', 'SUM(sales)': 10 },
          { region: 'West', segment: 'Retail', 'SUM(sales)': 20 },
          { region: 'West', segment: 'Online', 'SUM(sales)': 30 },
        ],
      }));

      expect(fillOf(grid.cells[0])).toEqual({ backgroundColor: expect.stringMatching(/0.2\)$/), isMixed: false });
      expect(fillOf(grid.cells[1])).toEqual({ backgroundColor: null, isMixed: true });
    });

    describe('a measure in cells that another field splits', () => {
      const avgSales = { ...sales, id: 'm-avg', aggregation: 'avg' } as Field;
      // West is split by segment; East and North are not.
      const rows = [
        { region: 'East', segment: 'Retail', 'SUM(sales)': 10, 'AVG(sales)': 5 },
        { region: 'North', segment: 'Retail', 'SUM(sales)': 100, 'AVG(sales)': 50 },
        { region: 'West', segment: 'Retail', 'SUM(sales)': 40, 'AVG(sales)': 20 },
        { region: 'West', segment: 'Online', 'SUM(sales)': 60, 'AVG(sales)': 30 },
      ];
      const gridWith = (field: Field) => generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        color: color(segment, 'tableau10'),
        background: { field, scheme: 'blues', opacity: 1 },
        rows,
      }));

      it('adds the parts of a sum up to the cell, which then has the colour of an unsplit cell of that value', () => {
        const grid = gridWith(sales);
        // West: 40 + 60 = 100, as North.
        expect(fillOf(grid.cells[2])).toEqual(fillOf(grid.cells[1]));
        expect(fillOf(grid.cells[2])?.isMixed).toBe(false);
        expect(fillOf(grid.cells[0])?.backgroundColor).not.toBe(fillOf(grid.cells[1])?.backgroundColor);
      });

      it('spans the gradient over the values of the cells, not of the split rows', () => {
        expect(backgroundCellRows(rows, [], [region], sales)).toEqual([
          { 'SUM(sales)': 10 }, { 'SUM(sales)': 100 }, { 'SUM(sales)': 100 },
        ]);
        // 10 is the low end and 100 the high end; the parts 40 and 60 are no cells.
        const grid = gridWith(sales);
        expect(fillOf(grid.cells[0])?.backgroundColor).toBe('rgba(247, 251, 255, 1)');
        expect(fillOf(grid.cells[1])?.backgroundColor).toBe('rgba(8, 48, 107, 1)');
      });

      it('leaves a cell unfilled whose value cannot be had from its parts, such as an average', () => {
        const grid = gridWith(avgSales);
        expect(fillOf(grid.cells[0])?.isMixed).toBe(false);
        expect(fillOf(grid.cells[2])).toEqual({ backgroundColor: null, isMixed: true });
        expect(backgroundCellRows(rows, [], [region], avgSales)).toEqual([{ 'AVG(sales)': 5 }, { 'AVG(sales)': 50 }]);
      });

      it('takes the largest of the parts for a maximum, and skips parts without a value', () => {
        const maxSales = { ...sales, id: 'm-max', aggregation: 'max' } as Field;
        const cellRows = backgroundCellRows(
          [
            { region: 'West', segment: 'Retail', 'MAX(sales)': 7 },
            { region: 'West', segment: 'Online', 'MAX(sales)': 9 },
            { region: 'West', segment: 'Other', 'MAX(sales)': null },
            { region: 'East', segment: 'Other', 'MAX(sales)': null },
          ],
          [], [region], maxSales,
        );
        expect(cellRows).toEqual([{ 'MAX(sales)': 9 }]);
      });
    });

    it('names the Background field in the tooltip', () => {
      const profit = measureField('m-profit', 'profit');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        background: { field: profit, opacity: 0.6 },
        rows: [{ region: 'East', 'SUM(sales)': 10, 'SUM(profit)': 2 }],
      }));

      const labels = (grid.cells[0] as TableGridCellModel).content.tooltipFields!.map((f) => f.label);
      expect(labels).toEqual(['region', 'sales(sum)', 'profit(sum)']);
    });
  });

  it('produces a 1×1 empty grid when no fields and no data are provided', () => {
    const grid = generateTableGrid(buildInput({}));
    expect(grid.layout).toEqual({
      type: 'grid',
      columns: 1,
      rows: 1,
      columnSizes: [TABLE_DEFAULT_CELL_WIDTH_PX],
      rowSizes: [MIN_NON_PLOT_GRID_ROW_PX],
      minColumnSizes: [TABLE_MIN_CELL_WIDTH_PX],
      minRowSizes: [TABLE_MIN_CELL_HEIGHT_PX],
      contentSized: true,
    });
    expect(grid.cells).toHaveLength(1);
    expect(grid.cells[0].content.kind).toBe('empty');
    expect(grid.headers).toBeUndefined();
  });

  it('builds row × column headers from discrete dimensions on Y/X', () => {
    const region = dimField('dim-region', 'region');
    const year = dimField('dim-year', 'year', 'integer');
    const grid = generateTableGrid(buildInput({
      xFields: [year],
      yFields: [region],
      rows: [
        { region: 'East', year: 2024 },
        { region: 'East', year: 2025 },
        { region: 'West', year: 2024 },
        { region: 'West', year: 2025 },
      ],
    }));

    expect(grid.layout.rows).toBe(2);
    expect(grid.layout.columns).toBe(2);

    expect(grid.headers?.rows?.levels).toEqual([
      { fieldLabel: 'region', field: region, values: ['East', 'West'] },
    ]);
    expect(grid.headers?.cols?.levels).toEqual([
      { fieldLabel: 'year', field: year, values: [2024, 2025] },
    ]);

    expect(grid.headers?.rows?.orderedValueTuples).toEqual([['East'], ['West']]);
    expect(grid.headers?.cols?.orderedValueTuples).toEqual([[2024], [2025]]);
    expect(grid.headers?.rows?.baseSpan).toBe(1);
    expect(grid.headers?.cols?.baseSpan).toBe(1);
  });

  it('emits a single mark cell with the default chart color when there is no encoding', () => {
    const region = dimField('dim-region', 'region');
    const grid = generateTableGrid(buildInput({
      yFields: [region],
      rows: [
        { region: 'East' },
        { region: 'West' },
      ],
    }));

    expect(grid.layout.rows).toBe(2);
    expect(grid.layout.columns).toBe(1);
    const cell0 = grid.cells[0] as TableGridCellModel;
    expect(cell0.content.kind).toBe('table-cell');
    expect(cell0.content.symbols).toHaveLength(1);
    expect(cell0.content.symbols[0]).toMatchObject({
      symbol: 'circle',
      color: DEFAULT_CHART_COLOR,
    });
  });

  it('renders a preview stack when a discrete color field has multiple values per cell', () => {
    const region = dimField('dim-region', 'region');
    const segment = dimField('dim-segment', 'segment');
    const grid = generateTableGrid(buildInput({
      yFields: [region],
      color: color(segment, 'tableau10'),
      rows: [
        { region: 'East', segment: 'a' },
        { region: 'East', segment: 'b' },
        { region: 'West', segment: 'a' },
      ],
    }));

    // East cell should have two distinct colors (stack); West has one.
    const eastCell = grid.cells.find((c) => c.position.row === 0 && c.position.col === 0) as TableGridCellModel;
    const westCell = grid.cells.find((c) => c.position.row === 1 && c.position.col === 0) as TableGridCellModel;

    expect(eastCell.content.kind).toBe('table-cell');
    expect(eastCell.content.symbols.length).toBe(2);
    const eastColors = eastCell.content.symbols.map((s) => s.color);
    expect(new Set(eastColors).size).toBe(2);

    expect(westCell.content.kind).toBe('table-cell');
    expect(westCell.content.symbols.length).toBe(1);
  });

  it('emits empty cells for (rowTuple, colTuple) combinations with no matching data', () => {
    const region = dimField('dim-region', 'region');
    const year = dimField('dim-year', 'year', 'integer');
    const grid = generateTableGrid(buildInput({
      xFields: [year],
      yFields: [region],
      rows: [
        { region: 'East', year: 2024 },
        { region: 'West', year: 2025 },
      ],
    }));

    // Sparse: 2x2 grid but only diagonal cells are populated.
    expect(grid.cells).toHaveLength(4);
    const east2024 = grid.cells.find((c) => c.position.row === 0 && c.position.col === 0)!;
    const east2025 = grid.cells.find((c) => c.position.row === 0 && c.position.col === 1)!;
    const west2024 = grid.cells.find((c) => c.position.row === 1 && c.position.col === 0)!;
    const west2025 = grid.cells.find((c) => c.position.row === 1 && c.position.col === 1)!;

    expect(east2024.content.kind).toBe('table-cell');
    expect(west2025.content.kind).toBe('table-cell');
    expect(east2025.content.kind).toBe('empty');
    expect(west2024.content.kind).toBe('empty');
  });

  it('omits nested row tuples that have no data in any column', () => {
    const region = dimField('dim-region', 'region');
    const city = dimField('dim-city', 'city');
    const grid = generateTableGrid(buildInput({
      yFields: [region, city],
      rows: [
        { region: 'East', city: 'Berlin' },
        { region: 'East', city: 'Hamburg' },
        { region: 'West', city: 'Bonn' },
      ],
    }));

    expect(grid.layout.rows).toBe(3);
    expect(grid.headers?.rows?.orderedValueTuples).toEqual([
      ['East', 'Berlin'],
      ['East', 'Hamburg'],
      ['West', 'Bonn'],
    ]);
    expect(grid.cells.every((c) => c.content.kind === 'table-cell')).toBe(true);
  });

  it('uses a manual shape from `manualShape` when no shape field is provided', () => {
    const region = dimField('dim-region', 'region');
    const grid = generateTableGrid(buildInput({
      yFields: [region],
      manualShape: 'square',
      rows: [{ region: 'East' }],
    }));

    const cell = grid.cells[0] as TableGridCellModel;
    expect(cell.content.kind).toBe('table-cell');
    expect(cell.content.symbols[0].symbol).toBe('square');
  });

  it('uses compact default sizes for cells with little content, and does not stretch to its area', () => {
    const region = dimField('dim-region', 'region');
    const grid = generateTableGrid(buildInput({
      yFields: [region],
      rows: [
        { region: 'East' },
        { region: 'West' },
      ],
    }));

    expect(grid.layout.rowSizes).toEqual([MIN_NON_PLOT_GRID_ROW_PX, MIN_NON_PLOT_GRID_ROW_PX]);
    expect(grid.layout.columnSizes).toEqual([TABLE_DEFAULT_CELL_WIDTH_PX]);
  });

  it('makes a column as wide as its widest text or its header value needs, up to a limit', () => {
    const region = dimField('dim-region', 'region');
    const product = dimField('dim-product', 'product');
    const note = dimField('dim-note', 'note');
    const sales = measureField('m-sales', 'sales');
    const grid = generateTableGrid(buildInput({
      yFields: [region],
      xFields: [product],
      labelFields: [sales, note],
      labelFontSize: 10,
      rows: [
        { region: 'East', product: 'A', note: 'ok', 'SUM(sales)': 7 },
        { region: 'East', product: 'B', note: 'ok', 'SUM(sales)': 123456789012 },
        { region: 'East', product: 'A product with a long name', note: 'ok', 'SUM(sales)': 7 },
        { region: 'East', product: 'D', note: 'x'.repeat(80), 'SUM(sales)': 7 },
      ],
    }));

    // Columns in the order of their headers: A, A product with a long name, B, D.
    const [short, wideHeader, wideNumber, tooWide] = grid.layout.columnSizes as number[];
    expect(short).toBe(TABLE_DEFAULT_CELL_WIDTH_PX);
    // Twelve digits of 10 px, each 0.7 em wide, plus the cell's padding and border.
    expect(wideNumber).toBe(94);
    expect(wideHeader).toBeGreaterThan(wideNumber);
    expect(tooWide).toBe(TABLE_MAX_AUTO_CELL_WIDTH_PX);
  });

  it('propagates labelFontSize onto populated cells and omits it when unset', () => {
    const region = dimField('dim-region', 'region');
    const sales = measureField('m-sales', 'sales');
    const withFont = generateTableGrid(buildInput({
      yFields: [region],
      labelFields: [sales],
      labelFontSize: 18,
      rows: [{ region: 'East', 'SUM(sales)': 100 }],
    }));
    const cell = withFont.cells[0] as TableGridCellModel;
    expect(cell.content.kind).toBe('table-cell');
    expect(cell.content.fontSize).toBe(18);

    const withoutFont = generateTableGrid(buildInput({
      yFields: [region],
      labelFields: [sales],
      rows: [{ region: 'East', 'SUM(sales)': 100 }],
    }));
    const plainCell = withoutFont.cells[0] as TableGridCellModel;
    expect(plainCell.content.fontSize).toBeUndefined();
  });

  it('exposes a dense table-specific resize floor (one entry per track)', () => {
    const region = dimField('dim-region', 'region');
    const year = dimField('dim-year', 'year', 'integer');
    const grid = generateTableGrid(buildInput({
      xFields: [year],
      yFields: [region],
      rows: [
        { region: 'East', year: 2024 },
        { region: 'East', year: 2025 },
        { region: 'West', year: 2024 },
      ],
    }));

    expect(grid.layout.minColumnSizes).toEqual([TABLE_MIN_CELL_WIDTH_PX, TABLE_MIN_CELL_WIDTH_PX]);
    expect(grid.layout.minRowSizes).toEqual([TABLE_MIN_CELL_HEIGHT_PX, TABLE_MIN_CELL_HEIGHT_PX]);
  });

  describe('symbol size encoding', () => {
    // `MarkSymbolSpec.size` is Plot-style symbol area (π · r²), where `r` is
    // the notional radius the size shelf works in.
    const areaForRadius = (r: number) => Math.PI * r * r;

    it('uses manualSize as the symbol radius when no size field is configured', () => {
      const region = dimField('dim-region', 'region');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        manualSize: 12,
        rows: [{ region: 'East' }],
      }));

      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.kind).toBe('table-cell');
      expect(cell.content.symbols).toHaveLength(1);
      expect(cell.content.symbols[0].size).toBeCloseTo(areaForRadius(12), 5);
    });

    it('produces different symbol sizes for cells driven by a continuous size field', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        sizeField: sales,
        sizeRange: [4, 20],
        manualSize: 8,
        rows: [
          { region: 'East', 'SUM(sales)': 100 },
          { region: 'West', 'SUM(sales)': 1000 },
        ],
      }));

      const eastCell = grid.cells.find((c) => c.position.row === 0) as TableGridCellModel;
      const westCell = grid.cells.find((c) => c.position.row === 1) as TableGridCellModel;

      expect(eastCell.content.kind).toBe('table-cell');
      expect(westCell.content.kind).toBe('table-cell');
      // East has the smaller value, so it must render with the smaller area.
      expect(eastCell.content.symbols[0].size).toBeLessThan(westCell.content.symbols[0].size);
      // The size scale should hit the endpoints of `sizeRange`.
      expect(eastCell.content.symbols[0].size).toBeCloseTo(areaForRadius(4), 5);
      expect(westCell.content.symbols[0].size).toBeCloseTo(areaForRadius(20), 5);
    });

    it('falls back to a sensible default radius when manualSize is missing', () => {
      const region = dimField('dim-region', 'region');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        rows: [{ region: 'East' }],
      }));

      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.kind).toBe('table-cell');
      // Default radius is 8 → ~201 area; matches the legacy DEFAULT_MARK_AREA.
      expect(cell.content.symbols[0].size).toBeCloseTo(areaForRadius(8), 0);
    });

    it('encodes a continuous color field (measure on color) to per-cell colors', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        color: color(sales, 'tableau10'),
        rows: [
          { region: 'East', 'SUM(sales)': 100 },
          { region: 'West', 'SUM(sales)': 1000 },
        ],
      }));

      const eastCell = grid.cells.find((c) => c.position.row === 0) as TableGridCellModel;
      const westCell = grid.cells.find((c) => c.position.row === 1) as TableGridCellModel;

      expect(eastCell.content.kind).toBe('table-cell');
      expect(westCell.content.kind).toBe('table-cell');
      // Continuous color must produce *different* colors for different values
      // (regression: previously only categorical color scales were honored).
      expect(eastCell.content.symbols[0].color).not.toBe(westCell.content.symbols[0].color);
      // Both must be real colors, not the default chart color fallback.
      expect(eastCell.content.symbols[0].color).not.toBe(DEFAULT_CHART_COLOR);
      expect(westCell.content.symbols[0].color).not.toBe(DEFAULT_CHART_COLOR);
    });

    it('takes the largest encoded size when multiple rows share a (symbol, color) bucket', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        sizeField: sales,
        sizeRange: [4, 20],
        manualSize: 8,
        // Two rows in the same cell with the same fingerprint but different
        // sales values. Dedup picks the larger size.
        rows: [
          { region: 'East', 'SUM(sales)': 100 },
          { region: 'East', 'SUM(sales)': 1000 },
        ],
      }));

      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.kind).toBe('table-cell');
      expect(cell.content.symbols).toHaveLength(1);
      expect(cell.content.symbols[0].size).toBeCloseTo(areaForRadius(20), 5);
    });
  });

  describe('text mode (PR 7)', () => {
    it('resolves to text when a label measure is present and emits one row per cell', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        rows: [
          { region: 'East', 'SUM(sales)': 1234 },
          { region: 'West', 'SUM(sales)': 5678.5 },
        ],
      }));

      expect(grid.cells).toHaveLength(2);
      const east = grid.cells[0] as TableGridCellModel;
      expect(east.content.kind).toBe('table-cell');
      expect(east.content.rows).toEqual([
        { source: 'measure', label: 'sales', value: '1234' },
      ]);
      const west = grid.cells[1] as TableGridCellModel;
      expect(west.content.rows).toEqual([
        { source: 'measure', label: 'sales', value: '5678.50' },
      ]);
    });

    it('stacks rows from labelFields only in shelf order', () => {
      const region = dimField('dim-region', 'region');
      const note = dimField('dim-note', 'note');
      const sales = measureField('m-sales', 'sales');
      const profit = measureField('m-profit', 'profit');
      const grid = generateTableGrid(buildInput({
        yFields: [region, sales],
        xFields: [profit],
        labelFields: [note, profit],
        rows: [
          { region: 'East', note: 'flagship', 'SUM(sales)': 10, 'SUM(profit)': 2 },
        ],
      }));

      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.kind).toBe('table-cell');
      expect(cell.content.rows).toEqual([
        { source: 'label', label: 'note', value: 'flagship' },
        { source: 'measure', label: 'profit', value: '2' },
      ]);
    });

    it('emits an empty cell for (rowTuple, colTuple) combinations with no matching aggregated row', () => {
      const region = dimField('dim-region', 'region');
      const year = dimField('dim-year', 'year', 'integer');
      const sales = measureField('m-sales', 'sales');
      const grid = generateTableGrid(buildInput({
        xFields: [year],
        yFields: [region],
        labelFields: [sales],
        rows: [
          { region: 'East', year: 2024, 'SUM(sales)': 100 },
          { region: 'West', year: 2025, 'SUM(sales)': 200 },
        ],
      }));

      // 2x2 grid; only diagonal is populated.
      expect(grid.cells).toHaveLength(4);
      const east2024 = grid.cells.find((c) => c.position.row === 0 && c.position.col === 0)!;
      const east2025 = grid.cells.find((c) => c.position.row === 0 && c.position.col === 1)!;
      const west2024 = grid.cells.find((c) => c.position.row === 1 && c.position.col === 0)!;
      const west2025 = grid.cells.find((c) => c.position.row === 1 && c.position.col === 1)!;

      expect(east2024.content.kind).toBe('table-cell');
      expect(west2025.content.kind).toBe('table-cell');
      expect(east2025.content.kind).toBe('empty');
      expect(west2024.content.kind).toBe('empty');
    });

    it('skips text rows for missing/null measure values and renders only present ones', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const profit = measureField('m-profit', 'profit');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales, profit],
        rows: [
          { region: 'East', 'SUM(sales)': 100, 'SUM(profit)': null },
        ],
      }));

      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.kind).toBe('table-cell');
      expect(cell.content.rows).toEqual([
        { source: 'measure', label: 'sales', value: '100' },
      ]);
    });

    it('formats Date measure values as human-readable UTC datetimes', () => {
      const region = dimField('dim-region', 'region');
      const lastSeen = measureField('m-last-seen', 'lastSeen', 'max');
      const date = new Date('2026-04-28T12:00:00Z');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [lastSeen],
        rows: [
          { region: 'East', 'MAX(lastSeen)': date },
        ],
      }));

      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.kind).toBe('table-cell');
      expect(cell.content.rows).toHaveLength(1);
      expect(cell.content.rows[0].value).toBe('2026-04-28 12:00:00');
    });

    it('renders symbols when no label field is present even when measures are present', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const grid = generateTableGrid(buildInput({
        yFields: [region, sales],
        rows: [{ region: 'East', 'SUM(sales)': 100 }],
      }));

      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.kind).toBe('table-cell');
    });

    it('uses fieldAliasLookup for the row label when present', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        rows: [{ region: 'East', 'SUM(sales)': 100 }],
        // Alias lookup is keyed by the field's bare `columnName`, matching
        // `fieldDisplayAliases` in DataSourceContext.
        fieldAliasLookup: { sales: 'Total Sales' },
      }));

      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.rows[0].label).toBe('Total Sales');
    });

    it('falls back to the field display name when no alias is set', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [sales],
        rows: [{ region: 'East', 'SUM(sales)': 100 }],
      }));

      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.rows[0].label).toBe('sales');
    });

    it('renders all distinct label values from multiple rows in the same cell', () => {
      const region = dimField('dim-region', 'region');
      const note = dimField('dim-note', 'note');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [note],
        rows: [
          { region: 'East', note: 'alpha' },
          { region: 'East', note: 'beta' },
          { region: 'East', note: 'alpha' },
        ],
      }));

      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.kind).toBe('table-cell');
      expect(cell.content.rows).toEqual([
        { source: 'label', label: 'note', value: 'alpha' },
        { source: 'label', label: 'note', value: 'beta' },
      ]);
    });
  });

  describe('cell tooltips', () => {
    const fieldsOf = (cell: unknown) =>
      ((cell as TableGridCellModel).content.tooltipFields ?? []).map((f) => ({
        label: f.label,
        text: f.formattedValue,
        ...(f.extraCount ? { extraCount: f.extraCount } : {}),
      }));

    it('lists the headers, the text rows, the encodings and the Tooltip shelf, each once', () => {
      const region = dimField('dim-region', 'region');
      const year = dimField('dim-year', 'year', 'integer');
      const sales = measureField('m-sales', 'sales');
      const profit = measureField('m-profit', 'profit');
      const segment = dimField('dim-segment', 'segment');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        xFields: [year],
        labelFields: [sales, profit],
        color: color(sales),
        tooltipFields: [segment, region],
        rows: [
          { region: 'East', year: 2024, segment: 'Retail', 'SUM(sales)': 10, 'SUM(profit)': 2 },
        ],
      }));

      expect(fieldsOf(grid.cells[0])).toEqual([
        { label: 'region', text: 'East' },
        { label: 'year', text: '2024' },
        { label: 'sales(sum)', text: '10' },
        { label: 'profit(sum)', text: '2' },
        { label: 'segment', text: 'Retail' },
      ]);
    });

    it('carries the field and the raw value, which the filter actions of a pinned tooltip need', () => {
      const region = dimField('dim-region', 'region');
      const grid = generateTableGrid(buildInput({ yFields: [region], rows: [{ region: 'East' }] }));

      const [field] = (grid.cells[0] as TableGridCellModel).content.tooltipFields!;
      expect(field.sourceField).toBe(region);
      expect(field.rawValue).toBe('East');
    });

    it('counts the further values of a field that differs between the rows of a cell', () => {
      const region = dimField('dim-region', 'region');
      const note = dimField('dim-note', 'note');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        labelFields: [note],
        rows: [
          { region: 'East', note: 'alpha' },
          { region: 'East', note: 'beta' },
          { region: 'East', note: 'alpha' },
        ],
      }));

      expect(fieldsOf(grid.cells[0])).toEqual([
        { label: 'region', text: 'East' },
        { label: 'note', text: 'alpha', extraCount: 1 },
      ]);
    });

    it('uses the alias of a field and leaves out a column the result does not carry', () => {
      const region = dimField('dim-region', 'region');
      const segment = dimField('dim-segment', 'segment');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        tooltipFields: [segment],
        fieldAliasLookup: { region: 'Sales region' },
        rows: [{ region: 'East' }],
      }));

      expect(fieldsOf(grid.cells[0])).toEqual([{ label: 'Sales region', text: 'East' }]);
    });
  });

  describe('axis-measure value bands', () => {
    it('emits a Y-measure value column at the Y-dim grain (case A)', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const grid = generateTableGrid(buildInput({
        yFields: [region, sales],
        rows: [
          { region: 'East', 'SUM(sales)': 1200 },
          { region: 'West', 'SUM(sales)': 900 },
        ],
      }));

      expect(grid.measureBands?.cols).toEqual([]);
      expect(grid.measureBands?.rows).toEqual([
        { column: 'SUM(sales)', label: 'sales', values: ['1200', '900'] },
      ]);
    });

    it('emits an X-measure value row rolled up to the X-dim grain (decomposable)', () => {
      const region = dimField('dim-region', 'region');
      const year = dimField('dim-year', 'year', 'integer');
      const profit = measureField('m-profit', 'profit');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        xFields: [year, profit],
        rows: [
          { region: 'East', year: 2024, 'SUM(profit)': 10 },
          { region: 'West', year: 2024, 'SUM(profit)': 20 },
          { region: 'East', year: 2025, 'SUM(profit)': 30 },
          { region: 'West', year: 2025, 'SUM(profit)': 40 },
        ],
      }));

      expect(grid.measureBands?.rows).toEqual([]);
      // 2024 → 10+20, 2025 → 30+40 (summed across the Region partition).
      expect(grid.measureBands?.cols).toEqual([
        { column: 'SUM(profit)', label: 'profit', values: ['30', '70'] },
      ]);
    });

    it('shows a single body-grain value verbatim when there is no opposite-axis dimension', () => {
      const region = dimField('dim-region', 'region');
      const avgScore = { ...measureField('m-score', 'score'), aggregation: 'avg' } as Field;
      const grid = generateTableGrid(buildInput({
        yFields: [region, avgScore],
        rows: [
          { region: 'East', 'AVG(score)': 4.5 },
          { region: 'West', 'AVG(score)': 2 },
        ],
      }));

      // Band grain == body grain → AVG is correct even though it is not decomposable.
      expect(grid.measureBands?.rows).toEqual([
        { column: 'AVG(score)', label: 'score', values: ['4.50', '2'] },
      ]);
    });

    it('blanks a non-decomposable band that would need a coarser-grain query', () => {
      const region = dimField('dim-region', 'region');
      const year = dimField('dim-year', 'year', 'integer');
      const avgScore = { ...measureField('m-score', 'score'), aggregation: 'avg' } as Field;
      const grid = generateTableGrid(buildInput({
        yFields: [region, avgScore],
        xFields: [year],
        rows: [
          { region: 'East', year: 2024, 'AVG(score)': 4 },
          { region: 'East', year: 2025, 'AVG(score)': 6 },
          { region: 'West', year: 2024, 'AVG(score)': 2 },
          { region: 'West', year: 2025, 'AVG(score)': 8 },
        ],
      }));

      // AVG cannot be rolled up from the (Region, Year) body grain to the
      // Region grain → blank until a band-grain query supplies it.
      expect(grid.measureBands?.rows).toEqual([
        { column: 'AVG(score)', label: 'score', values: ['', ''] },
      ]);
    });

    it('omits measureBands entirely when no axis measures are present', () => {
      const region = dimField('dim-region', 'region');
      const year = dimField('dim-year', 'year', 'integer');
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        xFields: [year],
        rows: [{ region: 'East', year: 2024 }],
      }));

      expect(grid.measureBands).toBeUndefined();
    });

    it('aligns Y-band values to the paged row-tuples', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const grid = generateTableGrid(buildInput({
        yFields: [region, sales],
        rows: [
          { region: 'A', 'SUM(sales)': 1 },
          { region: 'B', 'SUM(sales)': 2 },
          { region: 'C', 'SUM(sales)': 3 },
        ],
        tablePageSize: 2,
        tablePage: 1,
      }));

      // Page 1 contains only 'C'.
      expect(grid.measureBands?.rows).toEqual([
        { column: 'SUM(sales)', label: 'sales', values: ['3'] },
      ]);
    });
  });

  describe('pagination (PR 8)', () => {
    /**
     * Build a deterministic 5-row / 1-col data set so we can assert which
     * row-tuples appear on each page.
     */
    function buildPagedContext(extra: Partial<TableGridInput> = {}): TableGridInput {
      const region = dimField('dim-region', 'region');
      const year = dimField('dim-year', 'year', 'integer');
      const rows = [
        { region: 'A', year: 2020 },
        { region: 'B', year: 2020 },
        { region: 'C', year: 2020 },
        { region: 'D', year: 2020 },
        { region: 'E', year: 2020 },
      ];
      return buildInput({
        xFields: [year],
        yFields: [region],
        rows,
        ...extra,
      });
    }

    it('omits pagination metadata when tablePageSize is not set', () => {
      const grid = generateTableGrid(buildPagedContext());
      expect(grid.pagination).toBeUndefined();
      // Unpaged: all 5 row-tuples should be present.
      expect(grid.layout.rows).toBe(5);
    });

    it('omits pagination metadata when tablePageSize is zero or negative', () => {
      const zero = generateTableGrid(buildPagedContext({ tablePageSize: 0, tablePage: 0 }));
      const negative = generateTableGrid(buildPagedContext({ tablePageSize: -10, tablePage: 0 }));
      expect(zero.pagination).toBeUndefined();
      expect(negative.pagination).toBeUndefined();
      expect(zero.layout.rows).toBe(5);
      expect(negative.layout.rows).toBe(5);
    });

    it('slices row-tuples to the first page when tablePage is 0', () => {
      const grid = generateTableGrid(buildPagedContext({ tablePageSize: 2, tablePage: 0 }));
      expect(grid.pagination).toEqual({ totalRowTuples: 5, pageSize: 2, page: 0 });
      expect(grid.layout.rows).toBe(2);
      expect(grid.headers?.rows?.levels[0].values).toEqual(['A', 'B']);
      // 2 rows × 1 col = 2 cells.
      expect(grid.cells).toHaveLength(2);
    });

    it('slices row-tuples to a middle page', () => {
      const grid = generateTableGrid(buildPagedContext({ tablePageSize: 2, tablePage: 1 }));
      expect(grid.pagination).toEqual({ totalRowTuples: 5, pageSize: 2, page: 1 });
      expect(grid.headers?.rows?.levels[0].values).toEqual(['C', 'D']);
    });

    it('returns a partial last page when totalRowTuples is not divisible by pageSize', () => {
      const grid = generateTableGrid(buildPagedContext({ tablePageSize: 2, tablePage: 2 }));
      expect(grid.pagination).toEqual({ totalRowTuples: 5, pageSize: 2, page: 2 });
      // Only one row-tuple ('E') remains on page 2.
      expect(grid.layout.rows).toBe(1);
      expect(grid.headers?.rows?.levels[0].values).toEqual(['E']);
    });

    it('clamps an out-of-range page index to the last valid page', () => {
      const grid = generateTableGrid(buildPagedContext({ tablePageSize: 2, tablePage: 99 }));
      // 5 row-tuples / pageSize 2 → 3 pages → last valid page index is 2.
      expect(grid.pagination).toEqual({ totalRowTuples: 5, pageSize: 2, page: 2 });
      expect(grid.headers?.rows?.levels[0].values).toEqual(['E']);
    });

    it('treats a negative page index as 0', () => {
      const grid = generateTableGrid(buildPagedContext({ tablePageSize: 2, tablePage: -3 }));
      expect(grid.pagination).toEqual({ totalRowTuples: 5, pageSize: 2, page: 0 });
      expect(grid.headers?.rows?.levels[0].values).toEqual(['A', 'B']);
    });

    it('reports totalRowTuples even when the page is past the data', () => {
      const grid = generateTableGrid(buildPagedContext({ tablePageSize: 100, tablePage: 0 }));
      expect(grid.pagination?.totalRowTuples).toBe(5);
      // Page size larger than data → all rows on a single page.
      expect(grid.layout.rows).toBe(5);
    });

    it('only paginates row-tuples (columns are unaffected)', () => {
      const region = dimField('dim-region', 'region');
      const year = dimField('dim-year', 'year', 'integer');
      const rows = [
        { region: 'A', year: 2020 }, { region: 'A', year: 2021 },
        { region: 'B', year: 2020 }, { region: 'B', year: 2021 },
        { region: 'C', year: 2020 }, { region: 'C', year: 2021 },
      ];
      const grid = generateTableGrid(buildInput({
        xFields: [year],
        yFields: [region],
        rows,
        tablePageSize: 2,
        tablePage: 0,
      }));
      // 2 row-tuples × 2 col-tuples = 4 cells; the col axis is not sliced.
      expect(grid.layout.rows).toBe(2);
      expect(grid.layout.columns).toBe(2);
      expect(grid.cells).toHaveLength(4);
      expect(grid.headers?.cols?.levels[0].values).toEqual([2020, 2021]);
    });

    it('preserves pagination semantics for text-mode cells', () => {
      const region = dimField('dim-region', 'region');
      const sales = measureField('m-sales', 'sales');
      const rows = [
        { region: 'A', 'SUM(sales)': 10 },
        { region: 'B', 'SUM(sales)': 20 },
        { region: 'C', 'SUM(sales)': 30 },
      ];
      const grid = generateTableGrid(buildInput({
        yFields: [region],
        xFields: [sales],
        labelFields: [sales],
        rows,
        tablePageSize: 2,
        tablePage: 1,
      }));
      // 2nd page contains only 'C' → 1 row-tuple × 1 col-tuple = 1 cell.
      expect(grid.pagination).toEqual({ totalRowTuples: 3, pageSize: 2, page: 1 });
      expect(grid.layout.rows).toBe(1);
      expect(grid.cells).toHaveLength(1);
      const cell = grid.cells[0] as TableGridCellModel;
      expect(cell.content.kind).toBe('table-cell');
      expect(cell.content.rows[0].value).toBe('30');
    });
  });
});
