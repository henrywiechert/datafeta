// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import ObservablePlot from './ObservablePlot';

const mockPlotCalls: string[] = [];

jest.mock('@observablehq/plot', () => ({
  plot: (opts: any) => {
    mockPlotCalls.push(opts.marker);
    return globalThis.document.createElement('div');
  },
}));

jest.mock('./CustomTooltip/CustomTooltip', () => ({ CustomTooltip: () => null }));

const optionsFor = (marker: string) => ({ marker, width: 100, height: 80 } as any);

/**
 * Renders, then lets useElementSize's first measurement land inside act: the
 * hook takes it in a microtask after the render, once render's own act is over.
 */
async function renderMeasured(ui: React.ReactElement) {
  const result = render(ui);
  await act(() => Promise.resolve());
  return result;
}

function setFullscreenElement(el: Element | null) {
  Object.defineProperty(document, 'fullscreenElement', { value: el, configurable: true });
  act(() => {
    document.dispatchEvent(new Event('fullscreenchange'));
  });
}

describe('ObservablePlot while another element is fullscreen', () => {
  beforeEach(() => {
    mockPlotCalls.length = 0;
  });

  afterEach(() => {
    cleanup();
    setFullscreenElement(null);
  });

  // Stable reference: ObservablePlot redraws on any new options object.
  const insideOptions = optionsFor('inside');
  const renderPair = (outsideMarker: string) => (
    <>
      <div data-testid="fullscreen-tile">
        <ObservablePlot options={insideOptions} />
      </div>
      <ObservablePlot options={optionsFor(outsideMarker)} />
    </>
  );

  it('does not redraw a chart outside the fullscreen element, and catches up when fullscreen ends', async () => {
    const { getByTestId, rerender } = await renderMeasured(renderPair('outside-1'));
    expect(mockPlotCalls.sort()).toEqual(['inside', 'outside-1']);

    mockPlotCalls.length = 0;
    setFullscreenElement(getByTestId('fullscreen-tile'));
    rerender(renderPair('outside-2'));
    // The covered chart is not drawn, and the fullscreen tile's own chart is not redrawn.
    expect(mockPlotCalls).toEqual([]);

    setFullscreenElement(null);
    // Only the chart that was held back draws, with its latest options.
    expect(mockPlotCalls).toEqual(['outside-2']);
  });

  it('draws a chart inside the fullscreen element when its options change', async () => {
    const { getByTestId, rerender } = await renderMeasured(
      <div data-testid="fullscreen-tile">
        <ObservablePlot options={optionsFor('a')} />
      </div>,
    );
    mockPlotCalls.length = 0;
    setFullscreenElement(getByTestId('fullscreen-tile'));
    rerender(
      <div data-testid="fullscreen-tile">
        <ObservablePlot options={optionsFor('b')} />
      </div>,
    );
    expect(mockPlotCalls).toEqual(['b']);
  });
});
