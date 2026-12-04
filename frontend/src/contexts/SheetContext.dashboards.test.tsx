// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { SheetProvider, useSheetContext } from './SheetContext';
import { Dashboard, DashboardNode } from '../types';
import { layoutSheetIds } from '../utils/dashboardLayout';

const STORAGE_KEY = 'data-slicer-sheets';

const wrapper = ({ children }: { children: React.ReactNode }) => <SheetProvider>{children}</SheetProvider>;

const renderSheets = () => renderHook(() => useSheetContext(), { wrapper });

type Hook = ReturnType<typeof renderSheets>['result'];

const activeDashboard = (result: Hook): Dashboard => {
  const { dashboards, activeDashboardId } = result.current.state;
  const dashboard = dashboards.find((candidate) => candidate.id === activeDashboardId);
  if (!dashboard) throw new Error('no active dashboard');
  return dashboard;
};

const rootTileId = (root: DashboardNode): string => {
  if (root.type !== 'tile') throw new Error('expected a single tile');
  return root.id;
};

/** Two sheets, then a dashboard showing both side by side. */
const buildDashboardWithTwoSheets = (result: Hook) => {
  act(() => result.current.addSheet());
  const [first, second] = result.current.state.sheets;
  act(() => result.current.addDashboard());
  const { id, root } = activeDashboard(result);
  const leftTileId = rootTileId(root);
  act(() => result.current.updateDashboardLayout(id, { kind: 'setSheet', tileId: leftTileId, sheetId: first.id }));
  act(() => result.current.updateDashboardLayout(id, { kind: 'split', tileId: leftTileId, orientation: 'horizontal' }));
  const split = activeDashboard(result).root;
  if (split.type !== 'split') throw new Error('expected a split');
  act(() => result.current.updateDashboardLayout(id, { kind: 'setSheet', tileId: split.children[1].id, sheetId: second.id }));
  return { dashboardId: id, first, second };
};

beforeEach(() => {
  window.localStorage.clear();
});

describe('SheetContext dashboards', () => {
  it('adds numbered dashboards with one empty tile and opens the new one', () => {
    const { result } = renderSheets();

    act(() => result.current.addDashboard());
    act(() => result.current.addDashboard());

    const { dashboards } = result.current.state;
    expect(dashboards.map((dashboard) => dashboard.name)).toEqual(['Dashboard 1', 'Dashboard 2']);
    expect(result.current.state.activeDashboardId).toBe(dashboards[1].id);
    expect(dashboards[0].root).toMatchObject({ type: 'tile', sheetId: null });
  });

  it('shows a sheet\'s editor again when a sheet is selected or added', () => {
    const { result } = renderSheets();
    const sheetId = result.current.state.sheets[0].id;

    act(() => result.current.addDashboard());
    act(() => result.current.setActiveSheet(sheetId));
    expect(result.current.state.activeDashboardId).toBeNull();

    act(() => result.current.setActiveDashboard(result.current.state.dashboards[0].id));
    act(() => result.current.addSheet());
    expect(result.current.state.activeDashboardId).toBeNull();
  });

  it('applies layout changes to the latest tree, so changes made before a re-render all land', () => {
    const { result } = renderSheets();
    act(() => result.current.addSheet());
    const [first, second] = result.current.state.sheets;
    act(() => result.current.addDashboard());
    const { id, root } = activeDashboard(result);
    const tileId = rootTileId(root);

    // Both calls come from the same render, as several split groups saving
    // their sizes after one window resize would.
    act(() => {
      result.current.updateDashboardLayout(id, { kind: 'setSheet', tileId, sheetId: first.id });
      result.current.updateDashboardLayout(id, { kind: 'split', tileId, orientation: 'vertical' });
    });
    const next = activeDashboard(result).root;
    if (next.type !== 'split') throw new Error('expected a split');
    act(() => result.current.updateDashboardLayout(id, { kind: 'setSheet', tileId: next.children[1].id, sheetId: second.id }));

    expect(next.orientation).toBe('vertical');
    expect(layoutSheetIds(activeDashboard(result).root)).toEqual([first.id, second.id]);
  });

  it('does not put a sheet into a second tile of the same dashboard', () => {
    const { result } = renderSheets();
    const { dashboardId, first } = buildDashboardWithTwoSheets(result);
    const before = activeDashboard(result).root;
    if (before.type !== 'split') throw new Error('expected a split');

    act(() => result.current.updateDashboardLayout(dashboardId, { kind: 'setSheet', tileId: before.children[1].id, sheetId: first.id }));

    expect(activeDashboard(result).root).toBe(before);
  });

  it('empties the tiles of a removed sheet', () => {
    const { result } = renderSheets();
    const { first, second } = buildDashboardWithTwoSheets(result);

    act(() => result.current.removeSheet(second.id));

    expect(layoutSheetIds(activeDashboard(result).root)).toEqual([first.id]);
  });

  it('shows the active sheet again when the open dashboard is removed', () => {
    const { result } = renderSheets();
    act(() => result.current.addDashboard());

    act(() => result.current.removeDashboard(result.current.state.activeDashboardId!));

    expect(result.current.state.dashboards).toEqual([]);
    expect(result.current.state.activeDashboardId).toBeNull();
  });

  it('loads dashboards against the current sheets and continues their numbering', () => {
    const { result } = renderSheets();
    const sheetId = result.current.state.sheets[0].id;
    const loaded: Dashboard = {
      id: 'd7',
      name: 'Dashboard 7',
      root: {
        type: 'split',
        id: 'r',
        orientation: 'vertical',
        children: [
          { type: 'tile', id: 'a', sheetId },
          { type: 'tile', id: 'b', sheetId: 'missing' },
        ],
        sizes: [50, 50],
      },
      createdAt: 1,
      lastModified: 1,
    };

    act(() => result.current.dispatch({ type: 'LOAD_DASHBOARDS', payload: { dashboards: [loaded], activeDashboardId: 'd7' } }));

    expect(result.current.state.activeDashboardId).toBe('d7');
    expect(layoutSheetIds(activeDashboard(result).root)).toEqual([sheetId]);
    act(() => result.current.addDashboard());
    expect(activeDashboard(result).name).toBe('Dashboard 8');
  });

  it('ignores an unknown dashboard to open on load', () => {
    const { result } = renderSheets();
    act(() => result.current.dispatch({ type: 'LOAD_DASHBOARDS', payload: { dashboards: [], activeDashboardId: 'gone' } }));
    expect(result.current.state.activeDashboardId).toBeNull();
  });

  it('drops all dashboards on a workspace reset', () => {
    const { result } = renderSheets();
    act(() => result.current.addDashboard());

    act(() => result.current.resetWorkspace());

    expect(result.current.state.dashboards).toEqual([]);
    expect(result.current.state.activeDashboardId).toBeNull();
  });

  it('keeps dashboards in browser storage and restores them on the next start', () => {
    const first = renderSheets();
    const { dashboardId } = buildDashboardWithTwoSheets(first.result);
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
    expect(stored.dashboards.map((dashboard: Dashboard) => dashboard.id)).toEqual([dashboardId]);
    first.unmount();

    const second = renderSheets();

    const { dashboards, activeDashboardId } = second.result.current.state;
    expect(dashboards.map((dashboard) => dashboard.id)).toEqual([dashboardId]);
    expect(layoutSheetIds(dashboards[0].root)).toHaveLength(2);
    // Like the active sheet, the open dashboard is not stored.
    expect(activeDashboardId).toBeNull();
  });

  it('restores sheets from storage written before dashboards existed', () => {
    const first = renderSheets();
    const sheets = first.result.current.state.sheets;
    first.unmount();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ sheets }));

    const { result } = renderSheets();

    expect(result.current.state.sheets.map((sheet) => sheet.id)).toEqual(sheets.map((sheet) => sheet.id));
    expect(result.current.state.dashboards).toEqual([]);
  });
});
