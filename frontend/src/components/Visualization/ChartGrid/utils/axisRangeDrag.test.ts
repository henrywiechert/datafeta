// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { draggedEndValue, previewDomain, roundStep, withDraggedEnd } from './axisRangeDrag';

describe('roundStep', () => {
  it.each([[1, 1], [2.1, 5], [3, 5], [7, 10], [0.003, 0.005], [120, 200]])('%s -> %s', (size, step) => {
    expect(roundStep(size)).toBeCloseTo(step, 10);
  });
});

describe('draggedEndValue', () => {
  it('stretches the scale so that the grabbed number follows the pointer', () => {
    // 90 is grabbed and pulled to the middle: 0..180 has it there.
    expect(draggedEndValue([0, 100], 'max', 0.9, 0.45)).toBe(200);
    expect(draggedEndValue([0, 100], 'max', 0.9, 0.5)).toBe(180);
    // 10 is pushed to a third of the axis: 0..100 becomes -35..100.
    expect(draggedEndValue([0, 100], 'min', 0.1, 1 / 3)).toBe(-35);
  });

  it('shrinks it when an end is pulled outwards, also beyond the scale', () => {
    expect(draggedEndValue([0, 100], 'max', 0.8, 1)).toBe(80);
    expect(draggedEndValue([0, 100], 'max', 0.8, 1.6)).toBe(50);
    expect(draggedEndValue([0, 100], 'min', 0.2, -0.6)).toBe(50);
  });

  it('snaps to round numbers that suit the span', () => {
    expect(draggedEndValue([0, 105], 'max', 0.9, 0.945)).toBe(100);
    expect(draggedEndValue([0, 0.3001], 'max', 0.9, 0.9)).toBe(0.3);
    expect(draggedEndValue([1_000_000, 1_234_567], 'max', 0.9, 0.9)).toBe(1_235_000);
  });

  it('keeps the ends apart, however far the pointer goes', () => {
    expect(draggedEndValue([0, 100], 'max', 1, -3)).toBe(2000);
    expect(draggedEndValue([0, 100], 'min', 0, 4)).toBe(-1900);
    expect(draggedEndValue([0, 100], 'max', 0.9, 90)).toBeGreaterThan(0);
  });
});

describe('withDraggedEnd', () => {
  it('sets one end and keeps the other', () => {
    expect(withDraggedEnd(undefined, 'max', 100)).toEqual({ max: 100 });
    expect(withDraggedEnd({ min: 0, max: 50 }, 'max', 100)).toEqual({ min: 0, max: 100 });
  });

  it('drops an end that had no effect and would now be on the wrong side', () => {
    // Stacks ignore a minimum above zero.
    expect(withDraggedEnd({ min: 50 }, 'max', 40)).toEqual({ max: 40 });
  });
});

describe('previewDomain', () => {
  const options = { __valueAxes: { y: { fieldId: 'm' } } };
  const preview = { fieldId: 'm', end: 'max' as const, value: 200 };

  it('sets the end on every scale of the measure', () => {
    expect(previewDomain([10, 100], options, 'y', preview)).toEqual([10, 200]);
    expect(previewDomain([10, 100], options, 'y', null)).toEqual([10, 100]);
    expect(previewDomain([10, 100], options, 'x', preview)).toEqual([10, 100]);
    expect(previewDomain([10, 100], options, 'y', { ...preview, fieldId: 'other' })).toEqual([10, 100]);
    expect(previewDomain(undefined, options, 'y', preview)).toBeUndefined();
  });

  it('keeps zero where the chart will', () => {
    const stacked = { __valueAxes: { y: { fieldId: 'm', keepsZero: true } } };
    expect(previewDomain([-10, 100], stacked, 'y', { ...preview, value: -5 })).toEqual([-10, 0]);
  });
});
