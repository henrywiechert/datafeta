// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { citiesInView, citiesPending, loadCities } from './mapCities';
import { MapViewBounds } from '../types';

const WORLD: MapViewBounds = [-180, -90, 180, 90];

describe('citiesInView before loading', () => {
  // Runs first in this file: nothing is loaded yet.
  test('labels no cities until the list has loaded', async () => {
    expect(citiesInView(WORLD)).toEqual([]);
    const load = citiesPending();
    expect(load).not.toBeNull();
    await load;
    expect(citiesPending()).toBeNull();
  });
});

describe('citiesInView', () => {
  beforeAll(() => loadCities());

  test('a world view shows the largest cities and not small towns', () => {
    const cities = citiesInView(WORLD);
    expect(cities.map((c) => c.name)).toContain('London');
    expect(cities.map((c) => c.name)).toContain('Tokyo');
    expect(cities.map((c) => c.name)).not.toContain('Bombo');
    expect(cities.length).toBeLessThanOrEqual(40);
    expect(cities[0].name).toBe('Tokyo');
  });

  test('zooming into a town shows it and drops cities outside the view', () => {
    const uganda: MapViewBounds = [31.5, -0.5, 33.5, 1.5];
    const names = citiesInView(uganda).map((c) => c.name);
    expect(names).toContain('Bombo');
    expect(names).not.toContain('Tokyo');
  });
});
