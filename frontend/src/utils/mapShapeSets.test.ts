// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { Position } from 'geojson';
import { resolveRegionMatch, resolveRegionShapes } from './mapRegionData';
import {
  buildShapeSetIndex,
  getShapeSet,
  matchShapeSet,
  registerShapeSet,
  removeShapeSet,
  type ShapeSet,
} from './mapShapeSets';
import { buildShapeSet, parseShapes } from './shapeImport';

const square = (lon: number, lat: number, size = 1): Position[] => [
  [lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size], [lon, lat],
];
const shape = (properties: object, lon: number, lat: number) => ({
  type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [square(lon, lat)] },
});

function setOf(features: object[], codeProperty = 'AGS', nameProperty: string | null = 'GEN'): ShapeSet {
  const parsed = parseShapes(JSON.stringify({ type: 'FeatureCollection', features }));
  return buildShapeSet(parsed, { name: 'Districts', source: 'Test office', codeProperty, nameProperty });
}

const districts = setOf([
  shape({ AGS: '09162', GEN: 'München' }, 11, 48), // city
  shape({ AGS: '09184', GEN: 'München' }, 12, 48), // rural district, same name
  shape({ AGS: '06412', GEN: 'Frankfurt am Main' }, 8, 50),
  shape({ AGS: '06412', GEN: 'Frankfurt am Main' }, 9, 50), // second part of the same region
]);

describe('matchShapeSet', () => {
  const index = buildShapeSetIndex(districts);
  const match = (values: string[]) => matchShapeSet(values, index);

  it('matches codes, also without their leading zero, and names', () => {
    const result = match(['09162', '9184', 'Frankfurt am Main', 'frankfurt am main']);
    expect(Array.from(result.regions.values()).map((region) => region.id)).toEqual(['09162', '09184', '06412', '06412']);
    expect(result.unmatched).toEqual([]);
    expect(result.level).toBe('custom');
  });

  it('shapes with the same code are one region', () => {
    expect(match(['06412']).regions.get('06412')?.shapes).toHaveLength(2);
  });

  it('does not guess between regions that share a name', () => {
    expect(match(['München', 'Nowhere']).unmatched).toEqual(['München', 'Nowhere']);
  });

  it('labels a region by its name, and bounds it by all of its shapes', () => {
    const region = match(['06412']).regions.get('06412')!;
    expect(region.label).toBe('Frankfurt am Main');
    // Coordinates are quantized when the set is built.
    region.bounds.forEach((value, i) => expect(value).toBeCloseTo([8, 50, 10, 51][i], 3));
  });

  it('a name matches a region without a code', () => {
    const named = buildShapeSetIndex(setOf([shape({ GEN: 'North' }, 0, 0), shape({ GEN: 'South' }, 0, 5)]));
    expect(matchShapeSet(['south'], named).regions.get('south')?.label).toBe('South');
  });
});

describe('resolving a custom level', () => {
  beforeEach(() => registerShapeSet(districts));
  afterEach(() => removeShapeSet(districts.id));

  it('matches against the loaded set and gives each region its shapes', () => {
    const rows = [{ d: '09162' }, { d: '06412' }, { d: 'Narnia' }];
    const match = resolveRegionMatch(rows, 'd', 'custom', districts.id);
    expect(match.ready).toBe(true);
    if (!match.ready) return;
    expect(match.value.unmatched).toEqual(['Narnia']);

    const shapes = resolveRegionShapes(Array.from(match.value.regions.values()), '110m');
    expect(shapes.ready).toBe(true);
    if (!shapes.ready) return;
    expect(shapes.value.get('09162')?.type).toBe('Polygon');
    expect(shapes.value.get('06412')?.type).toBe('GeometryCollection');
  });

  it('keeps matches of different sets apart', () => {
    const rows = [{ d: '09162' }];
    const other = setOf([shape({ AGS: '09162', GEN: 'Elsewhere' }, 50, 50)]);
    registerShapeSet(other);
    const a = resolveRegionMatch(rows, 'd', 'custom', districts.id);
    const b = resolveRegionMatch(rows, 'd', 'custom', other.id);
    removeShapeSet(other.id);
    expect(a.ready && b.ready && a.value.regions.get('09162')?.label).toBe('München');
    expect(a.ready && b.ready && b.value.regions.get('09162')?.label).toBe('Elsewhere');
  });

  it('matches nothing when the set is not loaded', () => {
    removeShapeSet(districts.id);
    expect(getShapeSet(districts.id)).toBeNull();
    const match = resolveRegionMatch([{ d: '09162' }], 'd', 'custom', districts.id);
    expect(match.ready && match.value.unmatched).toEqual(['09162']);
  });
});
