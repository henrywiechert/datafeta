// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import FacetZoomDialog from './FacetZoomDialog';
import { GridResultModel } from '../../../observable-plot-generator/gridModel';
import { formatDateAxisTick } from '../../../observable-plot-generator/utils/dateFormatUtils';
import { formatNumericTick } from '../../../observable-plot-generator/utils/numericTickFormat';

const mockReceivedOptions: any[] = [];

jest.mock('../ObservablePlot', () => ({
  __esModule: true,
  default: ({ plotId, options }: { plotId?: string; options?: any }) => {
    mockReceivedOptions.push(options);
    return <div data-testid={`observable-plot-${plotId ?? 'unknown'}`} />;
  },
}));

jest.mock('@observablehq/plot', () => ({
  axisY: (opts: any) => ({ type: 'axisY', opts }),
  axisX: (opts: any) => ({ type: 'axisX', opts }),
}));

function buildGrid(): GridResultModel {
  return {
    cells: [
      {
        id: 'facet-1',
        position: { row: 0, col: 0 },
        metadata: { title: 'West' },
        content: {
          kind: 'plot',
          options: {
            x: { label: 'cat', type: 'band', domain: ['A', 'B', 'C'] },
            y: { label: 'value', domain: [0, 1000], nice: false },
            color: { type: 'linear', domain: [0, 100] },
            marks: [
              {
                data: [
                  { cat: 'A', value: 12 },
                  { cat: 'C', value: 8 },
                ],
                channels: {
                  x: { value: 'cat' },
                  y: { value: 'value' },
                },
              },
            ],
            __customTooltip: {
              data: [
                { cat: 'A', value: 12 },
                { cat: 'C', value: 8 },
              ],
            },
          } as any,
        },
      },
    ],
    layout: { type: 'grid', columns: 1, rows: 1, columnSizes: ['fr'], rowSizes: ['fr'] },
  };
}

/** The options the dialog draws a grid's cell with. */
function mockOptionsFor(grid: GridResultModel): any {
  mockReceivedOptions.length = 0;
  render(<FacetZoomDialog grid={grid} plotId="facet-1" onClose={() => {}} />);
  cleanup();
  return mockReceivedOptions[0];
}

describe('FacetZoomDialog', () => {
  afterEach(() => {
    mockReceivedOptions.length = 0;
    cleanup();
  });

  it('rescales the zoomed cell to this facet and leaves color shared', () => {
    render(<FacetZoomDialog grid={buildGrid()} plotId="facet-1" onClose={() => {}} />);

    expect(mockReceivedOptions).toHaveLength(1);
    const opts = mockReceivedOptions[0];
    expect(opts.x.domain).toEqual(['A', 'C']);
    expect(opts.y.domain).toBeUndefined();
    expect(opts.y.tickFormat).toBe(formatNumericTick);
    expect(opts.color.domain).toEqual([0, 100]);
  });

  it.each([true, false])('keeps a fixed range and cuts the marks beyond it, if there are any: %s', (overflows) => {
    const grid = buildGrid();
    const options = (grid.cells[0].content as any).options;
    options.marks[0].render = () => null;
    options.__valueAxes = { y: { fieldId: 'm', range: { max: 1000 }, overflows } };
    render(<FacetZoomDialog grid={grid} plotId="facet-1" onClose={() => {}} />);

    const opts = mockReceivedOptions[0];
    expect(opts.y.domain).toEqual([0, 1000]);
    expect(opts.y.tickFormat).toBe(formatNumericTick);
    expect(opts.marks[0].data).toBe(options.marks[0].data);
    expect(opts.marks[0].render !== options.marks[0].render).toBe(overflows);
  });

  it('asks for the ticks of a time axis on X once the width is known', () => {
    const grid = buildGrid();
    const options = (grid.cells[0].content as any).options;
    expect(mockOptionsFor(grid).__forFrame).toBeUndefined();

    options.x = { label: 'day', type: 'utc', domain: [new Date('2025-03-01T00:00:00Z'), new Date('2025-06-01T00:00:00Z')], tickFormat: formatDateAxisTick };
    options.marks[0].data = [{ cat: new Date('2025-03-24T06:00:00Z'), value: 12 }, { cat: new Date('2025-04-27T18:00:00Z'), value: 8 }];
    options.__customTooltip.data = options.marks[0].data;
    // Plot scales the axis to the cell and asks this interval for the ticks of what it shows (see timeAxisTicks).
    const { x } = mockOptionsFor(grid).__forFrame(1500);
    expect(x.domain).toBeUndefined();
    expect(x.tickFormat).toBe(formatDateAxisTick);
    expect(typeof x.ticks.range).toBe('function');
  });

  describe('Esc in browser fullscreen', () => {
    const lock = jest.fn().mockResolvedValue(undefined);
    const unlock = jest.fn();

    beforeEach(() => {
      lock.mockClear();
      unlock.mockClear();
      Object.defineProperty(navigator, 'keyboard', { value: { lock, unlock }, configurable: true });
    });

    afterEach(() => {
      Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true });
      delete (navigator as any).keyboard;
    });

    it('locks Esc while open in fullscreen and unlocks only after Esc is released', () => {
      Object.defineProperty(document, 'fullscreenElement', { value: document.body, configurable: true });
      const { unmount } = render(<FacetZoomDialog grid={buildGrid()} plotId="facet-1" onClose={() => {}} />);
      expect(lock).toHaveBeenCalledWith(['Escape']);
      unmount();
      expect(unlock).not.toHaveBeenCalled();
      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape' }));
      expect(unlock).toHaveBeenCalledTimes(1);
    });

    it('unlocks via fallback timeout when closed without an Esc key press', () => {
      jest.useFakeTimers();
      Object.defineProperty(document, 'fullscreenElement', { value: document.body, configurable: true });
      const { unmount } = render(<FacetZoomDialog grid={buildGrid()} plotId="facet-1" onClose={() => {}} />);
      unmount();
      jest.advanceTimersByTime(1000);
      expect(unlock).toHaveBeenCalledTimes(1);
      jest.useRealTimers();
    });

    it('does not lock Esc outside fullscreen', () => {
      render(<FacetZoomDialog grid={buildGrid()} plotId="facet-1" onClose={() => {}} />);
      expect(lock).not.toHaveBeenCalled();
    });
  });
});
