// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Lazy loading for the choropleth: the region tables (geo/countries.json,
 * geo/admin1/index.json), and the shapes it fills (the basemap's country
 * topologies; one geo/admin1/<ADM0_A3>.json per country). Each loads once, on
 * first need, as its own chunk; a failed load is retried on the next call.
 *
 * Chart generation is synchronous, so the resolve functions return either the
 * result or the load to wait for, which a map cell hands to ObservablePlot as
 * `__redrawWhen` (as the basemap does).
 */
import type { Feature, Geometry } from 'geojson';
import type { MapRegionLevelSetting } from '../types';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';
import { getCountryShapes, loadBasemap, type BasemapDetail } from './mapBasemap';
import { getShapeSet, getShapeSetIndex, matchShapeSet } from './mapShapeSets';
import {
  buildAdmin1Index,
  buildCountryIndex,
  countriesSuffice,
  distinctRegionValues,
  matchAdmin1,
  matchCountries,
  pickRegionMatch,
  type Admin1Index,
  type Admin1Row,
  type CountryIndex,
  type CountryRow,
  type MapRegion,
  type RegionMatch,
} from './mapRegions';

/** The map setting: a fixed level, or `auto` (countries, else admin-1 if it matches more). */
export type MapRegionSetting = MapRegionLevelSetting;

export type Resolved<T> = { ready: true; value: T } | { ready: false; wait: Promise<unknown> };

interface LazyAsset<T> {
  get(): T | null;
  load(): Promise<void>;
}

function lazyAsset<T>(load: () => Promise<T>): LazyAsset<T> {
  let value: T | null = null;
  let pending: Promise<void> | null = null;
  return {
    get: () => value,
    load() {
      if (value !== null) return Promise.resolve();
      if (!pending) {
        pending = load()
          .then((loaded) => {
            value = loaded;
          })
          .finally(() => {
            pending = null;
          });
      }
      return pending;
    },
  };
}

const countryIndex = lazyAsset<CountryIndex>(() =>
  import('./geo/countries.json').then((module) => buildCountryIndex(module.default as unknown as CountryRow[])),
);
const admin1Index = lazyAsset<Admin1Index>(() =>
  import('./geo/admin1/index.json').then((module) => buildAdmin1Index(module.default as unknown as Admin1Row[])),
);

const admin1Chunks = new Map<string, LazyAsset<Map<string, Feature>>>();
function admin1Chunk(chunk: string): LazyAsset<Map<string, Feature>> {
  let asset = admin1Chunks.get(chunk);
  if (!asset) {
    asset = lazyAsset(() =>
      import(`./geo/admin1/${chunk}.json`).then((module) => {
        const topology = module.default as Topology;
        const shapes = new Map<string, Feature>();
        for (const object of Object.values(topology.objects)) {
          const collection = feature(topology, object) as unknown as { features: Feature[] };
          for (const shape of collection.features) shapes.set(String(shape.properties?.adm1_code), shape);
        }
        return shapes;
      }),
    );
    admin1Chunks.set(chunk, asset);
  }
  return asset;
}

const waitFor = (loads: Promise<unknown>[]): Resolved<never> => ({ ready: false, wait: Promise.all(loads) });

/** Matches per rows array (a query result), column and setting: every cell of a chart shares one. */
const matchCache = new WeakMap<object, Map<string, RegionMatch>>();

/**
 * The regions a column's values name. The level is decided on all of the
 * result's values, so facet cells agree; admin-1 countries are ranked on them
 * too.
 */
export function resolveRegionMatch(
  rows: any[],
  column: string,
  setting: MapRegionSetting,
  shapeSetId?: string | null,
): Resolved<RegionMatch> {
  const cacheKey = `${setting}\u0000${setting === 'custom' ? shapeSetId : ''}\u0000${column}`;
  const cached = matchCache.get(rows)?.get(cacheKey);
  if (cached) return { ready: true, value: cached };

  const values = distinctRegionValues(rows, column);
  let match: RegionMatch;
  if (setting === 'custom') {
    // Shapes are in memory or missing (the cell says so); nothing to load.
    const set = getShapeSet(shapeSetId);
    match = set ? matchShapeSet(values, getShapeSetIndex(set)) : { level: 'custom', regions: new Map(), unmatched: values };
  } else if (setting === 'admin1') {
    const admin1 = admin1Index.get();
    if (!admin1) return waitFor([admin1Index.load()]);
    match = matchAdmin1(values, admin1);
  } else {
    const countries = countryIndex.get();
    if (!countries) return waitFor([countryIndex.load()]);
    const countryMatch = matchCountries(values, countries);
    if (setting === 'countries' || countriesSuffice(countryMatch, values.length)) {
      match = countryMatch;
    } else {
      const admin1 = admin1Index.get();
      if (!admin1) return waitFor([admin1Index.load()]);
      match = pickRegionMatch(countryMatch, matchAdmin1(values, admin1));
    }
  }

  let byKey = matchCache.get(rows);
  if (!byKey) matchCache.set(rows, (byKey = new Map()));
  byKey.set(cacheKey, match);
  return { ready: true, value: match };
}

/**
 * Geometry to fill for each region, by region id. Countries come from the
 * basemap topology of `detail`, or from 50m when 110m has no such shape (a
 * small country): no matched country disappears at a wide view. A region of
 * several shapes is one GeometryCollection.
 */
export function resolveRegionShapes(regions: MapRegion[], detail: BasemapDetail): Resolved<Map<string, Geometry>> {
  const out = new Map<string, Geometry>();
  const loads: Promise<unknown>[] = [];

  const countries = regions.filter((region) => region.level === 'countries');
  if (countries.length > 0) {
    const shapes = getCountryShapes(detail);
    if (!shapes) {
      loads.push(loadBasemap(detail));
    } else {
      const missing = countries.filter((region) => !shapes.has(region.shapes[0]));
      const fine = missing.length > 0 && detail !== '50m' ? getCountryShapes('50m') : null;
      if (missing.length > 0 && detail !== '50m' && !fine) loads.push(loadBasemap('50m'));
      for (const region of countries) {
        const shape = shapes.get(region.shapes[0]) ?? fine?.get(region.shapes[0]);
        if (shape) out.set(region.id, shape.geometry);
      }
    }
  }

  for (const region of regions) {
    if (region.level !== 'admin1') continue;
    const geometries: Geometry[] = [];
    for (const chunk of region.chunks) {
      const shapes = admin1Chunk(chunk).get();
      if (!shapes) {
        loads.push(admin1Chunk(chunk).load());
        continue;
      }
      for (const id of region.shapes) {
        const shape = shapes.get(id);
        if (shape) geometries.push(shape.geometry);
      }
    }
    if (geometries.length === 1) out.set(region.id, geometries[0]);
    else if (geometries.length > 1) out.set(region.id, { type: 'GeometryCollection', geometries });
  }

  for (const region of regions) {
    if (region.level !== 'custom') continue;
    const set = getShapeSet(region.chunks[0]);
    if (!set) continue;
    const { features } = getShapeSetIndex(set);
    const geometries = region.shapes.map((index) => features[Number(index)].geometry);
    if (geometries.length === 1) out.set(region.id, geometries[0]);
    else if (geometries.length > 1) out.set(region.id, { type: 'GeometryCollection', geometries });
  }

  return loads.length > 0 ? waitFor(loads) : { ready: true, value: out };
}
