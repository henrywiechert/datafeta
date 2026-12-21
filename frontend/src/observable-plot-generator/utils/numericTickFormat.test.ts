// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { formatNumericTick, isContinuousNumericDomain, numericTickFormatFor } from './numericTickFormat';

describe('formatNumericTick', () => {
  it('formats thousands and larger with SI-style K/M/B/T units', () => {
    expect(formatNumericTick(1500)).toBe('1.5K');
    expect(formatNumericTick(2_000_000)).toBe('2M');
    expect(formatNumericTick(2_500_000)).toBe('2.5M');
    expect(formatNumericTick(2_000_000_000)).toBe('2B');
    expect(formatNumericTick(1_000_000_000_000)).toBe('1T');
  });

  it('preserves sign for negative values', () => {
    expect(formatNumericTick(-2_500_000)).toBe('-2.5M');
    expect(formatNumericTick(-1500)).toBe('-1.5K');
  });

  it('re-promotes to the next unit when rounding overflows', () => {
    expect(formatNumericTick(999_950)).toBe('1M');
  });

  it('renders mid-range values under 1000 without a unit', () => {
    expect(formatNumericTick(0)).toBe('0');
    expect(formatNumericTick(950)).toBe('950');
    expect(formatNumericTick(2.5)).toBe('2.5');
    expect(formatNumericTick(0.5)).toBe('0.5');
  });

  it('uses short scientific notation for tiny magnitudes', () => {
    expect(formatNumericTick(0.0001)).toBe('1e-4');
  });

  it('returns an empty string for non-finite / non-numeric input', () => {
    expect(formatNumericTick(NaN)).toBe('');
    expect(formatNumericTick(Infinity)).toBe('');
    expect(formatNumericTick('123')).toBe('');
    expect(formatNumericTick(null)).toBe('');
    expect(formatNumericTick(undefined)).toBe('');
  });
});

describe('isContinuousNumericDomain', () => {
  it('accepts a numeric two-element domain', () => {
    expect(isContinuousNumericDomain([0, 2_000_000])).toBe(true);
    expect(isContinuousNumericDomain([-5, 5])).toBe(true);
  });

  it('rejects band, date, and malformed domains', () => {
    expect(isContinuousNumericDomain(['A', 'B'], 'band')).toBe(false);
    expect(isContinuousNumericDomain([0, 100], 'band')).toBe(false);
    expect(isContinuousNumericDomain([new Date(), new Date()])).toBe(false);
    expect(isContinuousNumericDomain(['2024-01-01', '2024-12-31'])).toBe(false);
    expect(isContinuousNumericDomain([0])).toBe(false);
    expect(isContinuousNumericDomain(undefined)).toBe(false);
  });
});

describe('numericTickFormatFor', () => {
  it('keeps the default labels for a range they already tell apart', () => {
    const cases: Array<[[number, number], number[]]> = [
      [[0, 4200], [0, 200, 950, 1200, 1500, 4000]],
      [[0, 105], [0, 20, 100]],
      [[95, 205], [100, 150, 200]],
      [[0, 1.05], [0, 0.2, 0.5, 1]],
      [[0, 2_500_000], [0, 500_000, 2_000_000, 2_500_000]],
    ];
    for (const [domain, ticks] of cases) {
      const format = numericTickFormatFor(domain);
      for (const value of ticks) {
        expect(format(value)).toBe(formatNumericTick(value));
      }
    }
  });

  it('writes a narrow range of thousands out instead of repeating "4K"', () => {
    const format = numericTickFormatFor([3959, 4115]);
    expect([3960, 3965, 4000, 4110].map(format)).toEqual(['3,960', '3,965', '4,000', '4,110']);
  });

  it('adds decimals to a unit while they read well', () => {
    const thousands = numericTickFormatFor([3000, 5000]);
    expect([3250, 4000, 4750].map(thousands)).toEqual(['3.25K', '4K', '4.75K']);
    const millions = numericTickFormatFor([3_960_000, 4_110_000]);
    expect([3_965_000, 4_000_000].map(millions)).toEqual(['3.965M', '4M']);
  });

  it('adds decimals below a thousand', () => {
    const format = numericTickFormatFor([100.1, 100.4]);
    expect([100.1, 100.25, 100.4].map(format)).toEqual(['100.1', '100.25', '100.4']);
  });

  it('keeps the sign', () => {
    expect(numericTickFormatFor([-4115, -3959])(-3965)).toBe('-3,965');
  });

  it('gives the same function for the same precision and the default for other domains', () => {
    expect(numericTickFormatFor([3959, 4115])).toBe(numericTickFormatFor([3960, 4116]));
    expect(numericTickFormatFor(['a', 'b'])).toBe(formatNumericTick);
    expect(numericTickFormatFor([5, 5])).toBe(formatNumericTick);
  });
});
