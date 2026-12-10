// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import OverlaysSection from './OverlaysSection';

const mockDispatch = jest.fn();
const mockState = {
  globalChartType: 'line',
  overlays: [
    { type: 'movingAverage', enabled: true, params: { smoothing: 10 } },
    { type: 'density', enabled: true, params: { bandwidth: 30 } },
  ],
  xAxisFields: [],
  yAxisFields: [],
  colorField: null,
  chartTypeParams: { distribution: { variant: 'box-plot' }, line: { colorMode: 'auto' } },
  fieldOverrides: {},
  measureValuesSourceFields: [],
  showTableRows: false,
};

jest.mock('../../../contexts/VisualizationContext', () => ({
  useVisualizationContext: () => ({ state: mockState, dispatch: mockDispatch }),
}));

jest.mock('../../../hooks/useRecordUndoPoint', () => ({
  useRecordUndoPoint: () => jest.fn(),
}));

jest.mock('../Properties', () => ({
  PropertySection: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('../../../observable-plot-generator/overlays/availability', () => ({
  getAvailableOverlayTypes: () => new Set(['movingAverage', 'density']),
}));

/** Lays the slider out over 0–`width` px so a clientX maps to a predictable value. */
function sliderRoot(input: HTMLElement, width: number): HTMLElement {
  const root = input.closest('.MuiSlider-root') as HTMLElement;
  root.getBoundingClientRect = () =>
    ({ left: 0, width, top: 0, height: 10, right: width, bottom: 10, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  return root;
}

const paramUpdates = () =>
  mockDispatch.mock.calls.map(([action]) => action).filter((action) => action.type === 'UPDATE_OVERLAY_PARAMS');

describe('OverlaysSection sliders commit on release', () => {
  beforeEach(() => mockDispatch.mockClear());

  it('applies the moving-average smoothing only when the slider is released', () => {
    render(<OverlaysSection />);
    const input = screen.getAllByRole('slider')[0];
    // Range 1–50 over 49 px: clientX x selects x + 1.
    const root = sliderRoot(input, 49);

    fireEvent.mouseDown(root, { button: 0, clientX: 19 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 29 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 39 });

    expect(paramUpdates()).toHaveLength(0);
    expect(input).toHaveAttribute('aria-valuenow', '40');

    fireEvent.mouseUp(document, { clientX: 39 });

    expect(paramUpdates()).toEqual([
      { type: 'UPDATE_OVERLAY_PARAMS', payload: { type: 'movingAverage', params: { smoothing: 40 } } },
    ]);
  });

  it('applies other overlay sliders (density bandwidth) only on release', () => {
    render(<OverlaysSection />);
    const input = screen.getAllByRole('slider').find((s) => s.getAttribute('aria-valuenow') === '30')!;
    // Range 5–100 over 95 px: clientX x selects x + 5.
    const root = sliderRoot(input, 95);

    fireEvent.mouseDown(root, { button: 0, clientX: 45 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 65 });
    expect(paramUpdates()).toHaveLength(0);

    fireEvent.mouseUp(document, { clientX: 65 });
    expect(paramUpdates()).toEqual([
      { type: 'UPDATE_OVERLAY_PARAMS', payload: { type: 'density', params: { bandwidth: 70 } } },
    ]);
  });

  it('a click that leaves the value unchanged sends no update', () => {
    render(<OverlaysSection />);
    const input = screen.getAllByRole('slider')[0];
    const root = sliderRoot(input, 49);

    fireEvent.mouseDown(root, { button: 0, clientX: 9 });
    fireEvent.mouseUp(document, { clientX: 9 });

    expect(paramUpdates()).toHaveLength(0);
  });
});
