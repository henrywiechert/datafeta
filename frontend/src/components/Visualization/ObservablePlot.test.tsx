// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import ObservablePlot from './ObservablePlot';

const mockPlotCalls: string[] = [];

jest.mock('@observablehq/plot', () => ({
  plot: (opts: any) => {
    mockPlotCalls.push(opts.marker);
    if (opts.marker === 'broken') throw new Error('Unknown scale type');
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

describe('ObservablePlot frame-dependent options', () => {
  afterEach(() => cleanup());

  test('merges __forFrame(width, height) into the options it draws', async () => {
    mockPlotCalls.length = 0;
    const forFrame = jest.fn(() => ({ marker: 'framed' }));
    await renderMeasured(<ObservablePlot options={{ ...optionsFor('base'), __forFrame: forFrame } as any} />);
    expect(forFrame).toHaveBeenCalledWith(100, 80);
    expect(mockPlotCalls).toEqual(['framed']);
  });

  test('draws again once __redrawWhen resolves, then stops', async () => {
    mockPlotCalls.length = 0;
    let resolveAssets!: () => void;
    const assets = new Promise<void>((resolve) => { resolveAssets = resolve; });
    let loaded = false;
    const forFrame = () => (loaded ? { marker: 'with-assets' } : { marker: 'without-assets', __redrawWhen: assets });
    await renderMeasured(<ObservablePlot options={{ ...optionsFor('base'), __forFrame: forFrame } as any} />);
    expect(mockPlotCalls).toEqual(['without-assets']);

    loaded = true;
    await act(async () => resolveAssets());
    expect(mockPlotCalls).toEqual(['without-assets', 'with-assets']);
  });

  test('does not redraw for the assets of a superseded draw', async () => {
    mockPlotCalls.length = 0;
    let resolveAssets!: () => void;
    const assets = new Promise<void>((resolve) => { resolveAssets = resolve; });
    const { unmount } = await renderMeasured(
      <ObservablePlot options={{ ...optionsFor('base'), __forFrame: () => ({ marker: 'a', __redrawWhen: assets }) } as any} />,
    );
    unmount();
    await act(async () => resolveAssets());
    expect(mockPlotCalls).toEqual(['a']);
  });
});

describe('ObservablePlot when drawing fails', () => {
  const MESSAGE = 'This chart could not be drawn';
  const broken = optionsFor('broken');

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
  });

  test('replaces the old chart with a message until a draw succeeds', async () => {
    let plot: Element | undefined;
    const props = { plotId: 'p', onPlotReady: (el: Element) => { plot = el; } };
    const { rerender, getByText, queryByText } = await renderMeasured(<ObservablePlot {...props} options={optionsFor('a')} />);
    const first = plot!;
    expect(first).toBeInTheDocument();

    rerender(<ObservablePlot {...props} options={broken} />);
    expect(first).not.toBeInTheDocument();
    expect(getByText(MESSAGE).closest('[title]')).toHaveAttribute('title', 'Unknown scale type');

    rerender(<ObservablePlot {...props} options={optionsFor('b')} />);
    expect(queryByText(MESSAGE)).toBeNull();
    expect(plot).toBeInTheDocument();
  });

  test('still reports the plot as complete', async () => {
    const onRenderComplete = jest.fn();
    await renderMeasured(<ObservablePlot options={broken} plotId="p" onRenderComplete={onRenderComplete} />);
    expect(onRenderComplete).toHaveBeenCalledWith('p');
  });

  test('catches errors in the frame-dependent options of a map', async () => {
    const onRenderComplete = jest.fn();
    const forFrame = () => { throw new Error('No projection'); };
    const { getByText } = await renderMeasured(
      <ObservablePlot options={{ ...optionsFor('map'), __forFrame: forFrame } as any} plotId="p" onRenderComplete={onRenderComplete} />,
    );
    expect(getByText(MESSAGE)).toBeInTheDocument();
    expect(onRenderComplete).toHaveBeenCalledWith('p');
  });

  test('leaves an axis strip, which has no plotId, empty', async () => {
    const { queryByText } = await renderMeasured(<ObservablePlot options={broken} />);
    expect(queryByText(MESSAGE)).toBeNull();
  });
});
