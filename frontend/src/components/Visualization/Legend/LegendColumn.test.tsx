// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import LegendColumn from './LegendColumn';
import { useBoundSheet } from '../../../hooks/useBoundSheet';

// jsdom has no layout, so the panel is a stand-in whose imperative handle
// collapses and resizes on command.
const mockPanel = {
  collapsed: false,
  props: null as any,
  isCollapsed: () => mockPanel.collapsed,
  collapse: jest.fn(),
  resize: jest.fn(),
};

jest.mock('react-resizable-panels', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  return {
    Panel: (props: any) => {
      mockPanel.props = props;
      ReactModule.useImperativeHandle(props.panelRef, () => mockPanel);
      return ReactModule.createElement('div', { 'data-testid': 'legend-panel' }, props.children);
    },
  };
});

jest.mock('../../Layout/SplitHandle', () => ({
  __esModule: true,
  default: ({ collapseLabel, onToggle }: { collapseLabel?: string; onToggle?: () => void }) => (
    collapseLabel ? <button onClick={onToggle}>{collapseLabel}</button> : <div role="separator" />
  ),
}));

jest.mock('../../../hooks/useBoundSheet', () => ({
  useBoundSheet: jest.fn(),
}));

const mockUseBoundSheet = useBoundSheet as jest.MockedFunction<typeof useBoundSheet>;
const updatePanelLayout = jest.fn();

function renderColumn(panelLayout?: { legendWidth?: number; legendCollapsed?: boolean }) {
  mockPanel.collapsed = panelLayout?.legendCollapsed ?? false;
  mockUseBoundSheet.mockReturnValue({
    sheetId: 'sheet-1',
    sheet: { id: 'sheet-1', panelLayout } as any,
    updateState: jest.fn(),
    updatePanelLayout,
  });
  return render(
    <LegendColumn>
      <div data-testid="legend-content" />
    </LegendColumn>,
  );
}

function reportSize(inPixels: number) {
  act(() => mockPanel.props.onResize({ inPixels, asPercentage: inPixels / 10 }));
}

// CRA's `resetMocks` drops implementations before each test, so set them here.
beforeEach(() => {
  mockPanel.collapse.mockImplementation(() => { mockPanel.collapsed = true; });
  mockPanel.resize.mockImplementation(() => { mockPanel.collapsed = false; });
});

describe('LegendColumn', () => {
  test('starts expanded at the default width when the sheet has no saved layout', () => {
    renderColumn();

    expect(screen.getByTestId('legend-content')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide legend' })).toBeInTheDocument();
    expect(mockPanel.props.defaultSize).toBe('220px');
    expect(mockPanel.props.collapsible).toBe(true);
  });

  test('collapses to the rail and records the collapsed state without touching the width', () => {
    renderColumn({ legendWidth: 300 });

    fireEvent.click(screen.getByRole('button', { name: 'Hide legend' }));
    reportSize(28);

    expect(mockPanel.collapse).toHaveBeenCalled();
    expect(screen.queryByTestId('legend-content')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show Legend' })).toBeInTheDocument();
    expect(updatePanelLayout).toHaveBeenCalledTimes(1);
    expect(updatePanelLayout).toHaveBeenCalledWith({ legendCollapsed: true });
  });

  test('restores a collapsed column from the sheet and expands it to the saved width', () => {
    renderColumn({ legendWidth: 300, legendCollapsed: true });

    expect(mockPanel.props.defaultSize).toBe('0%');
    expect(screen.queryByTestId('legend-content')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show Legend' }));
    reportSize(300);

    expect(mockPanel.resize).toHaveBeenCalledWith('300px');
    expect(screen.getByTestId('legend-content')).toBeInTheDocument();
    expect(updatePanelLayout).toHaveBeenCalledWith({ legendCollapsed: false });
  });

  test('persists a resized width', () => {
    renderColumn();

    reportSize(260);

    expect(updatePanelLayout).toHaveBeenCalledWith({ legendWidth: 260 });
  });
});
