// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { computeSharedMeasureDomains, fitValueDomain } from './measureDomains';
import { DOMAIN_PAD_RATIO } from '../../config/chartLayoutConfig';

const measure = { columnName: 'v', type: 'measure', flavour: 'continuous', aggregation: 'sum' };
const category = { columnName: 'cat', type: 'dimension', flavour: 'discrete' };
// Two rows per category, e.g. split by a tooltip dimension
const rows = [
  { cat: 'a', 'SUM(v)': 4 },
  { cat: 'a', 'SUM(v)': 4 },
  { cat: 'b', 'SUM(v)': 1 },
];

describe('computeSharedMeasureDomains', () => {
  it('uses the per-row extent when nothing stacks', () => {
    const domain = computeSharedMeasureDomains(rows, [], [measure], undefined, category);
    expect(domain['SUM(v)']).toEqual([0, 4 * (1 + DOMAIN_PAD_RATIO)]);
  });

  it('uses per-category stack totals for stacked marks without color', () => {
    const domain = computeSharedMeasureDomains(rows, [], [measure], undefined, category, undefined, true);
    expect(domain['SUM(v)']).toEqual([0, 8 * (1 + DOMAIN_PAD_RATIO)]);
  });
});

describe('fitValueDomain', () => {
  it('pads the extent on both sides', () => {
    expect(fitValueDomain(100, 200, 0.05)).toEqual([95, 205]);
    expect(fitValueDomain(-200, -100, 0.05)).toEqual([-205, -95]);
  });

  it('does not carry the axis across zero', () => {
    expect(fitValueDomain(1, 100, 0.05)).toEqual([0, 104.95]);
    expect(fitValueDomain(-100, -1, 0.05)).toEqual([-104.95, 0]);
  });

  it('gives a single value some room', () => {
    expect(fitValueDomain(50, 50, 0.1)).toEqual([45, 55]);
    expect(fitValueDomain(-50, -50, 0.1)).toEqual([-55, -45]);
    expect(fitValueDomain(0, 0)).toEqual([0, 1]);
  });
});

describe('computeSharedMeasureDomains fitted to the data', () => {
  const single = [
    { cat: 'a', 'SUM(v)': 100 },
    { cat: 'b', 'SUM(v)': 200 },
  ];

  it('fits bars that do not stack', () => {
    const domain = computeSharedMeasureDomains(single, [], [measure], undefined, category, undefined, true, () => true);
    expect(domain['SUM(v)']).toEqual([100 - 100 * DOMAIN_PAD_RATIO, 200 + 100 * DOMAIN_PAD_RATIO]);
  });

  it('keeps zero when two rows share a stack', () => {
    const domain = computeSharedMeasureDomains(rows, [], [measure], undefined, category, undefined, true, () => true);
    expect(domain['SUM(v)']).toEqual([0, 8 * (1 + DOMAIN_PAD_RATIO)]);
  });

  it('starts at zero without the option', () => {
    const domain = computeSharedMeasureDomains(single, [], [measure], undefined, category, undefined, true);
    expect(domain['SUM(v)']).toEqual([0, 200 * (1 + DOMAIN_PAD_RATIO)]);
  });
});
