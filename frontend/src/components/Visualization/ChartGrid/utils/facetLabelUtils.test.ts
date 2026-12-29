// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  formatFacetAxisTitle,
  facetValueFormatOf,
  getOrientationStyles,
  resolveDepthValue,
  resolveFlexAlignment,
  resolveTextAlignment,
  updateDepthOverride,
} from './facetLabelUtils';

describe('facetLabelUtils', () => {
  test('formats hierarchical facet axis titles', () => {
    expect(formatFacetAxisTitle(undefined)).toBe('');
    expect(formatFacetAxisTitle([])).toBe('');
    expect(formatFacetAxisTitle([{ fieldLabel: 'Region' }])).toBe('Region');
    expect(formatFacetAxisTitle([
      { fieldLabel: 'Region' },
      { fieldLabel: 'Category' },
      { fieldLabel: 'Sub.Category_Name' },
    ])).toBe('Region | Category | Sub.Category_Name');
  });

  test('formats dates and plain values', () => {
    const day = new Date('2024-01-01T00:00:00.000Z');
    expect(facetValueFormatOf([day])(new Date('2024-01-02T00:00:00.000Z'))).toContain('2024');
    expect(facetValueFormatOf(['East'])('East')).toBe('East');
    const month = { dataType: 'datetime', dateTimePart: 'month', dateTimeMode: 'timeline' } as any;
    expect(facetValueFormatOf([day], month)(day)).toBe('2024-01');
    expect(facetValueFormatOf([day], { ...month, dateTimePart: undefined })(day)).toBe('2024-01-01');
    expect(facetValueFormatOf([42])(42)).toBe('42');
  });

  test('writes midnight with its time next to other times', () => {
    const [midnight, noon] = [new Date('2024-01-02T00:00:00.000Z'), new Date('2024-01-02T12:00:00.000Z')];
    expect([midnight, noon].map(facetValueFormatOf([midnight, noon, null]))).toEqual(['2024-01-02 00:00:00', '2024-01-02 12:00:00']);
  });

  test('returns orientation styles for vertical and angled text', () => {
    expect(getOrientationStyles('vertical', 12)).toMatchObject({
      writingMode: 'vertical-rl',
      transform: 'rotate(180deg)',
      fontSize: '12px',
    });
    expect(getOrientationStyles('angled', 10)).toMatchObject({
      transform: 'rotate(-45deg)',
      fontSize: '10px',
    });
  });

  test('resolves depth values via depth, shared, then fallback', () => {
    expect(resolveDepthValue(['start', 'end'], 'center', 1, 'center')).toBe('end');
    expect(resolveDepthValue(undefined, 'center', 1, 'start')).toBe('center');
    expect(resolveDepthValue(undefined, undefined, 1, 'start')).toBe('start');
  });

  test('maps flex and text alignments', () => {
    expect(resolveFlexAlignment('start')).toBe('flex-start');
    expect(resolveFlexAlignment('end')).toBe('flex-end');
    expect(resolveTextAlignment('start')).toBe('left');
    expect(resolveTextAlignment('end')).toBe('right');
  });

  test('updates depth overrides without changing identical entries', () => {
    const unchanged = ['wrap'];
    expect(updateDepthOverride(unchanged, 0, 'wrap')).toBe(unchanged);
    expect(updateDepthOverride(['wrap'], 1, 'nowrap')).toEqual(['wrap', 'nowrap']);
  });
});
