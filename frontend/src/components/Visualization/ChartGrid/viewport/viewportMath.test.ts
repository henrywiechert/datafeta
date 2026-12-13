// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { clampToBounds, lockedZoomFactor, minSpanFor, panBy, panLocked, zoomAt, zoomLocked } from './viewportMath';

const bounds = { min: 0, max: 100 };

describe('zoomAt', () => {
  test('keeps the anchor at the same relative position', () => {
    const next = zoomAt({ min: 0, max: 100 }, 25, 0.5, bounds, 0.001)!;
    expect(next.max - next.min).toBeCloseTo(50);
    expect((25 - next.min) / (next.max - next.min)).toBeCloseTo(0.25);
  });

  test('returns null when zooming out to (or past) the bounds', () => {
    expect(zoomAt({ min: 20, max: 60 }, 40, 3, bounds, 0.001)).toBeNull();
  });

  test('never zooms below the minimum span', () => {
    const next = zoomAt({ min: 10, max: 11 }, 10.5, 0.0001, bounds, 0.5)!;
    expect(next.max - next.min).toBeCloseTo(0.5);
  });

  test('shifts back inside the bounds when zooming out near an edge', () => {
    const next = zoomAt({ min: 0, max: 20 }, 0, 2, bounds, 0.001)!;
    expect(next).toEqual({ min: 0, max: 40 });
    const nearEnd = zoomAt({ min: 80, max: 100 }, 85, 2, bounds, 0.001)!;
    expect(nearEnd.max).toBe(100);
    expect(nearEnd.max - nearEnd.min).toBeCloseTo(40);
  });
});

describe('panBy / clampToBounds', () => {
  test('pans and stops at the bounds without changing the span', () => {
    expect(panBy({ min: 10, max: 30 }, 5, bounds)).toEqual({ min: 15, max: 35 });
    expect(panBy({ min: 10, max: 30 }, -50, bounds)).toEqual({ min: 0, max: 20 });
    expect(panBy({ min: 70, max: 90 }, 50, bounds)).toEqual({ min: 80, max: 100 });
  });

  test('a range covering the bounds means the natural view', () => {
    expect(clampToBounds({ min: -10, max: 120 }, bounds)).toBeNull();
  });
});

describe('minSpanFor', () => {
  test('is 1 ms on time axes and relative otherwise', () => {
    expect(minSpanFor({ min: 0, max: 1000 }, true)).toBe(1);
    expect(minSpanFor({ min: 0, max: 1000 }, false)).toBeCloseTo(0.001);
  });
});

describe('aspect-locked axes (maps)', () => {
  const axis = (min: number, max: number) => ({ range: { min, max }, bounds, minSpan: 1 });

  test('zoom-out is limited by the axis closest to its bounds', () => {
    expect(lockedZoomFactor([axis(0, 50), axis(40, 60)], 4)).toBe(2);
    expect(lockedZoomFactor([axis(0, 50), axis(40, 60)], 1.5)).toBe(1.5);
  });

  test('cannot zoom out once an axis spans or exceeds its bounds', () => {
    expect(lockedZoomFactor([axis(0, 100), axis(40, 60)], 2)).toBe(1);
    expect(lockedZoomFactor([axis(-50, 150), axis(40, 60)], 2)).toBe(1);
  });

  test('zoom-in is limited by the minimum span', () => {
    expect(lockedZoomFactor([axis(0, 4), axis(0, 10)], 0.1)).toBe(0.25);
    expect(lockedZoomFactor([axis(0, 1), axis(0, 10)], 0.5)).toBe(1);
  });

  test('zoomLocked keeps the full bounds instead of resetting the axis', () => {
    expect(zoomLocked({ min: 0, max: 50 }, 40, 2, bounds)).toEqual(bounds);
    expect(zoomLocked({ min: 20, max: 40 }, 30, 1, bounds)).toEqual({ min: 20, max: 40 });
  });

  test('a range wider than the bounds stays centred on them while zooming in', () => {
    expect(zoomLocked({ min: -100, max: 200 }, 0, 0.5, bounds)).toEqual({ min: -25, max: 125 });
    expect(zoomLocked({ min: -100, max: 200 }, 0, 0.2, bounds)).toEqual({ min: 0, max: 60 });
  });

  test('panLocked moves inside the bounds, and not at all when wider than them', () => {
    expect(panLocked({ min: 10, max: 30 }, 80, bounds)).toEqual({ min: 80, max: 100 });
    expect(panLocked({ min: -50, max: 150 }, 10, bounds)).toEqual({ min: -50, max: 150 });
  });
});
