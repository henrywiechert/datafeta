// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { applyAxisRanges, declareValueAxis, getValueAxes, resolveAxisRange } from './axisRange';
import { applyChartViewport, declareViewportAxis, getViewportAxes } from '../viewport/chartViewport';

describe('resolveAxisRange', () => {
  it('keeps the domain without a range', () => {
    expect(resolveAxisRange([10, 20], undefined)).toEqual([10, 20]);
    expect(resolveAxisRange([10, 20], {})).toEqual([10, 20]);
  });

  it('replaces the ends that are fixed', () => {
    expect(resolveAxisRange([10, 20], { min: 0, max: 100 })).toEqual([0, 100]);
    expect(resolveAxisRange([10, 20], { min: 0 })).toEqual([0, 20]);
    expect(resolveAxisRange([10, 20], { max: 100 })).toEqual([10, 100]);
    expect(resolveAxisRange([-20, -10], { min: -50, max: -5 })).toEqual([-50, -5]);
  });

  it('does not apply a range that leaves nothing to show', () => {
    expect(resolveAxisRange([150, 200], { max: 100 })).toEqual([150, 200]);
    expect(resolveAxisRange([10, 20], { min: 5, max: 5 })).toEqual([10, 20]);
  });

  it('keeps zero for marks drawn from there', () => {
    expect(resolveAxisRange([0, 105], { min: 50 }, true)).toEqual([0, 105]);
    expect(resolveAxisRange([0, 105], { min: 50, max: 80 }, true)).toEqual([0, 80]);
    expect(resolveAxisRange([-105, 0], { min: -200, max: -50 }, true)).toEqual([-200, 0]);
    expect(resolveAxisRange([0, 105], { max: -5 }, true)).toEqual([0, 105]);
  });

  it.each([
    [{ min: 0, max: 100 }, false],
    [{ max: 100 }, false],
    [{ max: 5 }, false],
    [{ min: 50 }, true],
  ])('gives the same result when applied twice: %j, keeps zero: %s', (range, keepsZero) => {
    const once = resolveAxisRange([10, 20], range, keepsZero);
    expect(resolveAxisRange(once, range, keepsZero)).toEqual(once);
  });
});

describe('applyAxisRanges', () => {
  const plot = (options: any) => ({ options });

  it('sets the range of each declared axis', () => {
    const scatter = plot({ x: { domain: [1, 2] }, y: { domain: [10, 20] } });
    declareValueAxis(scatter.options, 'x', { fieldId: 'a', range: { min: 0 } });
    declareValueAxis(scatter.options, 'y', { fieldId: 'b', range: { min: 0, max: 100 } });
    applyAxisRanges([scatter]);
    expect(scatter.options.x.domain).toEqual([0, 2]);
    expect(scatter.options.y.domain).toEqual([0, 100]);
  });

  it('leaves axes without a range as they are', () => {
    const undeclared = plot({ y: { domain: [10, 20], nice: true } });
    const automatic = plot({ y: { domain: [10, 20], nice: true } });
    const withoutDomain = plot({ y: {} });
    declareValueAxis(automatic.options, 'y', { fieldId: 'a' });
    declareValueAxis(withoutDomain.options, 'y', { fieldId: 'a', range: { min: 0, max: 1 } });
    applyAxisRanges([undeclared, automatic, withoutDomain]);
    expect(undeclared.options.y).toEqual({ domain: [10, 20], nice: true });
    expect(automatic.options.y).toEqual({ domain: [10, 20], nice: true });
    expect(withoutDomain.options.y).toEqual({});
    expect(getValueAxes(automatic.options)).toEqual({ y: { fieldId: 'a', oneOfSeveral: false } });
  });

  it('widens the axis of a single value, which has no width of its own', () => {
    const single = (range: { min?: number; max?: number }) => {
      const cell = plot({ y: { domain: [60, 60] } });
      declareValueAxis(cell.options, 'y', { fieldId: 'a', range });
      applyAxisRanges([cell]);
      return cell.options;
    };
    expect(single({ min: 0, max: 100 }).y.domain).toEqual([0, 100]);
    expect(single({ min: 0 }).y.domain).toEqual([0, 60]);
    expect(getValueAxes(single({ max: 5 }))?.y?.ignored).toBe(true);
  });

  it('leaves dates alone', () => {
    const dates = [new Date(0), new Date(1000)];
    const cell = plot({ y: { domain: dates } });
    declareValueAxis(cell.options, 'y', { fieldId: 'a', range: { min: 0, max: 100 } });
    applyAxisRanges([cell]);
    expect(cell.options.y.domain).toBe(dates);
  });

  it('looks at all cells before it notes that a range is beside all values', () => {
    const cells = [[150, 200], [50, 90], []].map((values) => {
      const cell = plot({ y: { domain: [0, 210] }, marks: [markOf(values)] });
      declareValueAxis(cell.options, 'y', { fieldId: 'a', range: { min: 0, max: 100 } });
      return cell;
    });
    applyAxisRanges(cells);
    expect(cells.map(({ options }) => getValueAxes(options)?.y?.showsNothing)).toEqual([false, false, false]);
  });

  it('passes on whether the axis keeps zero', () => {
    const stacked = plot({ y: { domain: [0, 105] } });
    declareValueAxis(stacked.options, 'y', { fieldId: 'a', range: { min: 50, max: 80 }, keepsZero: true });
    applyAxisRanges([stacked]);
    expect(stacked.options.y.domain).toEqual([0, 80]);
  });

  it('notes for the popover what has no effect', () => {
    const cells = [{ keepsZero: true }, {}].map((info) => {
      const cell = plot({ x: { domain: [150, 200] }, y: { domain: [0, 105] } });
      declareValueAxis(cell.options, 'x', { fieldId: 'a', range: { max: 100 } });
      declareValueAxis(cell.options, 'y', { fieldId: 'b', ...info });
      return cell;
    });
    applyAxisRanges(cells);
    cells.forEach(({ options }) => {
      expect(getValueAxes(options)).toMatchObject({ x: { ignored: true }, y: { keepsZero: true } });
    });
  });

  /** Stands in for a Plot mark; the real ones are used in axisRangeOverflow.integration.test.ts. */
  const markOf = (value: Array<number | null>) => ({ initialize: () => ({ channels: { y: { scale: 'y', value } } }) });

  it.each([
    [{ min: 0, max: 100 }, true],
    [{ max: 100 }, true],
    [{ min: 250, max: 300 }, true],
    [{ min: 0, max: 160 }, false],
    // A line from 150 to 200 crosses it.
    [{ min: 160, max: 170 }, false],
  ])('notes whether a range is beside all values, wherever the automatic axis starts: %j', (range, expected) => {
    const cell = plot({ y: { domain: [0, 210] }, marks: [markOf([200, null, 150])] });
    declareValueAxis(cell.options, 'y', { fieldId: 'a', range });
    applyAxisRanges([cell]);
    expect(getValueAxes(cell.options)?.y?.showsNothing).toBe(expected);
  });

  describe('on an axis that can be panned', () => {
    const pannable = (range: { min?: number; max?: number }) => {
      const result = plot({ y: { domain: [40, 60] } });
      declareViewportAxis(result.options, 'y', { column: 'v', extent: [40, 60] });
      declareValueAxis(result.options, 'y', { fieldId: 'a', range });
      applyAxisRanges([result]);
      return result;
    };

    it('is the home view, also beyond the data', () => {
      const result = pannable({ min: 0, max: 100 });
      applyChartViewport([result], null);
      expect(result.options.y.domain).toEqual([0, 100]);
      expect(getViewportAxes(result.options)?.y).toMatchObject({
        natural: { min: 0, max: 100 },
        bounds: { min: 0, max: 100 },
      });
    });

    it('lets the user zoom out to values outside the range', () => {
      const result = pannable({ min: 45, max: 55 });
      applyChartViewport([result], { v: { min: 30, max: 58 } });
      expect(result.options.y.domain).toEqual([40, 58]);
      expect(getViewportAxes(result.options)?.y?.natural).toEqual({ min: 45, max: 55 });
    });
  });
});
