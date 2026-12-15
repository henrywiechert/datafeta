// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { resolveRegionMatch, resolveRegionShapes, type Resolved } from './mapRegionData';

/** Calls `resolve` until it stops asking to wait (each wait is one load). */
async function settle<T>(resolve: () => Resolved<T>): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = resolve();
    if (result.ready) return result.value;
    await result.wait;
  }
  throw new Error('still loading');
}

describe('resolveRegionMatch', () => {
  it('loads the tables it needs, then matches; one result per rows array', async () => {
    const rows = [{ region: 'Germany' }, { region: 'France' }];
    const first = resolveRegionMatch(rows, 'region', 'auto');
    expect(first.ready).toBe(false);

    const match = await settle(() => resolveRegionMatch(rows, 'region', 'auto'));
    expect(match.level).toBe('countries');
    expect(Array.from(match.regions.keys())).toEqual(['Germany', 'France']);
    const again = resolveRegionMatch(rows, 'region', 'auto');
    expect(again.ready && again.value).toBe(match);
  });

  it('auto falls back to admin-1 when the values are states', async () => {
    const rows = [{ s: 'California' }, { s: 'Texas' }, { s: 'Oregon' }];
    const match = await settle(() => resolveRegionMatch(rows, 's', 'auto'));
    expect(match.level).toBe('admin1');
    expect(match.regions.get('Oregon')?.id).toBe('US-OR');
  });

  it('a fixed level is used as set', async () => {
    const rows = [{ s: 'Georgia' }];
    expect((await settle(() => resolveRegionMatch(rows, 's', 'countries'))).regions.get('Georgia')?.id).toBe('Georgia');
    expect((await settle(() => resolveRegionMatch(rows, 's', 'admin1'))).level).toBe('admin1');
  });
});

describe('resolveRegionShapes', () => {
  it('returns a geometry per region: countries (small ones from 50m) and admin-1 shapes', async () => {
    const rows = [{ c: 'Germany' }, { c: 'Singapore' }];
    const countries = await settle(() => resolveRegionMatch(rows, 'c', 'countries'));
    const countryShapes = await settle(() => resolveRegionShapes(Array.from(countries.regions.values()), '110m'));
    expect(countryShapes.get('Germany')?.type).toMatch(/Polygon/);
    expect(countryShapes.get('Singapore')).toBeDefined(); // not in 110m

    const states = await settle(() => resolveRegionMatch([{ s: 'US-HI' }, { s: 'US-CA' }], 's', 'admin1'));
    const stateShapes = await settle(() => resolveRegionShapes(Array.from(states.regions.values()), '110m'));
    expect(stateShapes.get('US-CA')?.type).toMatch(/Polygon/);
    expect(stateShapes.get('US-HI')).toBeDefined();
  });
});
