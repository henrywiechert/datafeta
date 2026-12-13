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

// useElementSize measures in a microtask after mount; let it land inside act().
async function renderSettled(ui: React.ReactElement) {
  const result = render(ui);
  await act(() => Promise.resolve());
  return result;
}

const optionsFor = (marker: string) => ({ marker, width: 100, height: 80 } as any);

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
    const { getByTestId, rerender } = await renderSettled(renderPair('outside-1'));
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
    const { getByTestId, rerender } = await renderSettled(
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

describe('ObservablePlot frame-dependent options', () => {
  afterEach(() => cleanup());

  test('merges __forFrame(width, height) into the options it draws', async () => {
    mockPlotCalls.length = 0;
    const forFrame = jest.fn(() => ({ marker: 'framed' }));
    await renderSettled(<ObservablePlot options={{ ...optionsFor('base'), __forFrame: forFrame } as any} />);
    expect(forFrame).toHaveBeenCalledWith(100, 80);
    expect(mockPlotCalls).toEqual(['framed']);
  });
});

