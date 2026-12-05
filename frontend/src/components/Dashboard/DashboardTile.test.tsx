// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import DashboardTile, { DashboardTileActions } from './DashboardTile';
import type { SheetViewControls } from '../Visualization/SheetView/SheetView';

let mockControls: SheetViewControls;

jest.mock('../Visualization/SheetView/SheetView', () => ({
  __esModule: true,
  default: ({ header }: { header: (controls: SheetViewControls) => React.ReactNode }) => (
    <>{header(mockControls)}</>
  ),
}));

jest.mock('./DashboardFilterPanel', () => ({
  __esModule: true,
  default: () => null,
}));

const tile = { type: 'tile' as const, id: 'tile-1', sheetId: 'sheet-1' };

function buildActions(): DashboardTileActions {
  return {
    sheets: [{ id: 'sheet-1', name: 'Sales' } as any],
    availableSheets: [],
    canShowGlobalFilters: false,
    apply: jest.fn(),
    openInEditor: jest.fn(),
    startTileDrag: jest.fn(),
  };
}

function buildControls(overrides: Partial<SheetViewControls> = {}): SheetViewControls {
  return {
    canUndo: false,
    canRedo: false,
    onUndo: jest.fn(),
    onRedo: jest.fn(),
    hasActiveZoomFilters: false,
    onZoomReset: jest.fn(),
    isFullscreen: false,
    onToggleFullscreen: jest.fn(),
    ...overrides,
  };
}

describe('DashboardTile fullscreen', () => {
  test('offers fullscreen and toggles it', () => {
    mockControls = buildControls();
    render(<DashboardTile tile={tile} actions={buildActions()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Enter fullscreen' }));

    expect(mockControls.onToggleFullscreen).toHaveBeenCalledTimes(1);
  });

  test('hides the button when the browser has no Fullscreen API', () => {
    mockControls = buildControls({ onToggleFullscreen: undefined });
    render(<DashboardTile tile={tile} actions={buildActions()} />);

    expect(screen.queryByRole('button', { name: 'Enter fullscreen' })).not.toBeInTheDocument();
  });

  test('a fullscreen tile offers exit, cannot be dragged and has no tile menu', () => {
    mockControls = buildControls({ isFullscreen: true });
    const actions = buildActions();
    render(<DashboardTile tile={tile} actions={actions} />);

    expect(screen.getByRole('button', { name: 'Exit fullscreen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tile menu for Sales' })).not.toBeInTheDocument();

    fireEvent.pointerDown(screen.getByText('Sales'));
    expect(actions.startTileDrag).not.toHaveBeenCalled();
  });

  test('a tile that is not fullscreen can be dragged by its header', () => {
    mockControls = buildControls();
    const actions = buildActions();
    render(<DashboardTile tile={tile} actions={actions} />);

    fireEvent.pointerDown(screen.getByText('Sales'));

    expect(actions.startTileDrag).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Tile menu for Sales' })).toBeInTheDocument();
  });
});
