// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { SheetProvider, useSheetContext } from './SheetContext';

const wrapper = ({ children }: { children: React.ReactNode }) => <SheetProvider>{children}</SheetProvider>;

const renderSheets = () => renderHook(() => useSheetContext(), { wrapper });

const sheetNames = (result: ReturnType<typeof renderSheets>['result']) =>
  result.current.state.sheets.map((sheet) => sheet.name);

beforeEach(() => {
  window.localStorage.clear();
});

describe('SheetContext tab reordering', () => {
  // Sheet 1, Sheet 2, Sheet 3
  const setup = () => {
    const rendered = renderSheets();
    act(() => rendered.result.current.addSheet());
    act(() => rendered.result.current.addSheet());
    return rendered;
  };

  it('moves a sheet forward to the position of the target', () => {
    const { result } = setup();
    const [first, , third] = result.current.state.sheets;

    act(() => result.current.reorderTab('sheet', first.id, third.id));

    expect(sheetNames(result)).toEqual(['Sheet 2', 'Sheet 3', 'Sheet 1']);
  });

  it('moves a sheet backward to the position of the target', () => {
    const { result } = setup();
    const [first, , third] = result.current.state.sheets;

    act(() => result.current.reorderTab('sheet', third.id, first.id));

    expect(sheetNames(result)).toEqual(['Sheet 3', 'Sheet 1', 'Sheet 2']);
  });

  it('keeps the active sheet and the order unchanged for a no-op or unknown target', () => {
    const { result } = setup();
    const before = result.current.state;
    const [first] = before.sheets;

    act(() => result.current.reorderTab('sheet', first.id, first.id));
    act(() => result.current.reorderTab('sheet', first.id, 'missing'));
    act(() => result.current.reorderTab('sheet', 'missing', first.id));

    expect(result.current.state).toBe(before);
  });

  it('reorders dashboards without touching sheets', () => {
    const { result } = setup();
    act(() => result.current.addDashboard());
    act(() => result.current.addDashboard());
    const sheetsBefore = result.current.state.sheets;
    const [firstDashboard, secondDashboard] = result.current.state.dashboards;

    act(() => result.current.reorderTab('dashboard', secondDashboard.id, firstDashboard.id));

    expect(result.current.state.dashboards.map((dashboard) => dashboard.name)).toEqual(['Dashboard 2', 'Dashboard 1']);
    expect(result.current.state.sheets).toBe(sheetsBefore);
  });

  it('persists the new order to browser storage', () => {
    const { result } = setup();
    const [first, , third] = result.current.state.sheets;

    act(() => result.current.reorderTab('sheet', first.id, third.id));

    const stored = JSON.parse(window.localStorage.getItem('data-slicer-sheets')!);
    expect(stored.sheets.map((sheet: { name: string }) => sheet.name)).toEqual(['Sheet 2', 'Sheet 3', 'Sheet 1']);
  });
});
