// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, render } from '@testing-library/react';
import { SheetProvider, useSheetContext } from '../contexts/SheetContext';
import { useVisualizationContext, VisualizationProvider } from '../contexts/VisualizationContext';
import { sheetSyncBus } from '../services/sheetSyncBus';
import type { Sheet } from '../types';
import { useSheetManagement } from './useSheetManagement';
import { useSheetStateSync } from './useSheetStateSync';

const NO_SESSION_FILTERS = new Set<string>();

let sheets: ReturnType<typeof useSheetContext>;
let tabs: ReturnType<typeof useSheetManagement>;
let live: ReturnType<typeof useVisualizationContext>;
/** Every distinct `state.sheets`, in order. */
let sheetsHistory: Sheet[][];

const LiveSheet = () => {
  live = useVisualizationContext();
  useSheetStateSync(NO_SESSION_FILTERS);
  return null;
};

/** Like the app: the active sheet in the editor, or the first sheet on an open dashboard. */
const Workspace = () => {
  sheets = useSheetContext();
  const { state } = sheets;
  tabs = useSheetManagement({
    ...sheets,
    sheets: state.sheets,
    dashboards: state.dashboards,
    navigate: jest.fn(),
    isVisualizationPage: true,
  });
  if (sheetsHistory[sheetsHistory.length - 1] !== state.sheets) sheetsHistory.push(state.sheets);

  const sheet = state.activeDashboardId
    ? state.sheets[0]
    : state.sheets.find((candidate) => candidate.id === state.activeSheetId)!;
  return (
    <VisualizationProvider
      key={`${state.activeDashboardId ?? 'editor'}-${sheet.id}`}
      sheetId={sheet.id}
      initialState={sheet.visualizationState}
    >
      <LiveSheet />
    </VisualizationProvider>
  );
};

const setIndependent = (axis: 'x' | 'y', independent = true) =>
  act(() => live.dispatch({ type: 'SET_INDEPENDENT_DOMAIN', payload: { axis, independent } }));
const advance = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });
const storedDomains = (index = 0) => sheets.state.sheets[index].visualizationState.independentDomains;

const renderWorkspace = () => {
  sheetsHistory = [];
  render(<SheetProvider><Workspace /></SheetProvider>);
  // The write every mount causes.
  advance(300);
  sheetsHistory = [sheets.state.sheets];
};

beforeEach(() => {
  localStorage.clear();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

test('a burst of edits becomes one update of the stored sheet', () => {
  renderWorkspace();
  setIndependent('x');
  advance(100);
  setIndependent('y');
  advance(100);
  setIndependent('x', false);
  advance(299);
  expect(sheetsHistory).toHaveLength(1);

  advance(1);
  expect(sheetsHistory).toHaveLength(2);
  expect(storedDomains()).toEqual({ x: false, y: true });
});

test('switching to another sheet keeps edits that were still pending', () => {
  renderWorkspace();
  setIndependent('x');
  setIndependent('y');
  act(() => sheets.addSheet());

  expect(storedDomains()).toEqual({ x: true, y: true });
});

test('flush writes pending edits at once, and only once', () => {
  renderWorkspace();
  setIndependent('x');
  act(() => sheetSyncBus.flush());
  expect(storedDomains()).toEqual({ x: true, y: false });

  advance(1000);
  expect(sheetsHistory).toHaveLength(2);
});

test('a dashboard opened right after an edit shows and keeps the edit', () => {
  renderWorkspace();
  act(() => sheets.addDashboard());
  const dashboardId = sheets.state.activeDashboardId!;
  act(() => sheets.setActiveSheet(sheets.state.sheets[0].id));
  advance(300);

  setIndependent('x');
  setIndependent('y');
  act(() => tabs.handleTabChange({} as React.SyntheticEvent, dashboardId));

  expect(live.state.independentDomains).toEqual({ x: true, y: true });
  advance(300);
  expect(storedDomains()).toEqual({ x: true, y: true });
});

test('a sheet duplicated right after an edit contains the edit', () => {
  renderWorkspace();
  setIndependent('x');
  act(() => tabs.openSheetMenu(sheets.state.activeSheetId, 0, 0));
  act(() => tabs.handleDuplicateClick());

  expect(storedDomains(1)).toEqual({ x: true, y: false });
});
