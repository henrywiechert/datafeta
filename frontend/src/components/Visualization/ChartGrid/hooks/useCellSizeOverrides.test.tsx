// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { GridLayoutModel, GridResultModel } from '../../../../observable-plot-generator/gridModel';
import { CellSizeOverrides, CellSizeStore, useCellSizeOverrides } from './useCellSizeOverrides';
import type { SheetCellSizes } from '../../../../types/sheet';

function buildGrid(overrides: Partial<GridLayoutModel> = {}): GridResultModel {
  return {
    cells: [
      {
        id: 'plot',
        position: { row: 0, col: 0 },
        content: { kind: 'plot', options: {} },
        metadata: { title: 'Plot' },
      },
    ],
    layout: {
      type: 'grid',
      columns: 2,
      rows: 2,
      columnSizes: ['fr', 'fr'],
      rowSizes: ['fr', 'fr'],
      ...overrides,
    },
  };
}

describe('useCellSizeOverrides', () => {
  let latest: CellSizeOverrides;

  const Harness: React.FC<{ grid: GridResultModel }> = ({ grid }) => {
    latest = useCellSizeOverrides(grid);
    return null;
  };

  afterEach(() => {
    cleanup();
  });

  it('applies one clamped column and row size from resize intents', () => {
    render(<Harness grid={buildGrid({ minColumnSizes: [80], minRowSizes: [70] })} />);

    act(() => latest.handleColumnResize({ currentSize: 120, delta: 44.4 }));
    act(() => latest.handleRowResize({ currentSize: 100, delta: -50 }));

    expect(latest.userCellWidth).toBe(164);
    expect(latest.userCellHeight).toBe(70);
    expect(latest.hasOverrides).toBe(true);
  });

  it('applies column and row sizes together in a single update', () => {
    render(<Harness grid={buildGrid()} />);

    act(() => latest.handleSizeResize(
      { currentSize: 120, delta: 80 },
      { currentSize: 100, delta: 50 },
    ));

    expect(latest.userCellWidth).toBe(200);
    expect(latest.userCellHeight).toBe(150);
  });

  it('uses the same clamped size for drag previews and committed resizes', () => {
    render(<Harness grid={buildGrid({ minColumnSizes: [90], minRowSizes: [60] })} />);

    const columnIntent = { currentSize: 100, delta: -25 };
    const rowIntent = { currentSize: 100, delta: 23.6 };

    expect(latest.previewColumnResize(columnIntent)).toBe(90);
    expect(latest.previewRowResize(rowIntent)).toBe(124);

    act(() => latest.handleColumnResize(columnIntent));
    act(() => latest.handleRowResize(rowIntent));

    expect(latest.userCellWidth).toBe(90);
    expect(latest.userCellHeight).toBe(124);
  });

  it('resets explicit sizes manually and when the generated layout sizing contract changes', () => {
    const { rerender } = render(<Harness grid={buildGrid()} />);

    act(() => latest.handleColumnResize({ currentSize: 120, delta: 20 }));
    act(() => latest.handleRowResize({ currentSize: 120, delta: 30 }));
    expect(latest.hasOverrides).toBe(true);

    act(() => latest.handleReset());
    expect(latest.userCellWidth).toBeNull();
    expect(latest.userCellHeight).toBeNull();

    act(() => latest.handleColumnResize({ currentSize: 120, delta: 20 }));
    rerender(<Harness grid={buildGrid({ minColumnSizes: [100] })} />);

    expect(latest.userCellWidth).toBeNull();
    expect(latest.userCellHeight).toBeNull();
  });

  it('keeps a size over a change of content-driven sizes (a table), until the number of tracks changes', () => {
    const table = (overrides: Partial<GridLayoutModel>) =>
      buildGrid({ contentSized: true, columnSizes: [64, 64], rowSizes: [28, 28], ...overrides });
    const { rerender } = render(<Harness grid={table({})} />);

    act(() => latest.handleColumnResize({ currentSize: 64, delta: 36 }));
    // Other data: wider text, more lines in a cell.
    rerender(<Harness grid={table({ columnSizes: [64, 94], rowSizes: [28, 57] })} />);
    expect(latest.userCellWidth).toBe(100);

    rerender(<Harness grid={table({ columns: 3, columnSizes: [64, 94, 64] })} />);
    expect(latest.userCellWidth).toBeNull();
  });

  it('restores sizes from an external store only while the layout signature matches', () => {
    let stored: SheetCellSizes | undefined;
    const store = (): CellSizeStore => ({ value: stored, onChange: (v) => { stored = v; } });
    const StoreHarness: React.FC<{ grid: GridResultModel }> = ({ grid }) => {
      latest = useCellSizeOverrides(grid, store());
      return null;
    };

    const { unmount } = render(<StoreHarness grid={buildGrid()} />);
    act(() => latest.handleColumnResize({ currentSize: 120, delta: 20 }));
    unmount();

    render(<StoreHarness grid={buildGrid()} />);
    expect(latest.userCellWidth).toBe(140);

    cleanup();
    render(<StoreHarness grid={buildGrid({ columns: 3, columnSizes: ['fr', 'fr', 'fr'] })} />);
    expect(latest.userCellWidth).toBeNull();
  });
});
