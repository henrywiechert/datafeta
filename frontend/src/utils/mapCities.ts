// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Reference city labels for the map chart.
 *
 * `cities-50m.json` is Natural Earth 1:50m populated places (public domain),
 * without scientific stations: [name, lon, lat, minZoom], sorted by minZoom
 * then population. minZoom is Natural Earth's suggested web-map zoom.
 * Loaded on demand with the basemap: no labels until `loadCities` resolves.
 */
import { MapViewBounds } from '../types';

export interface MapCity {
  name: string;
  lon: number;
  lat: number;
  /** Lower means the city belongs on a wider view. */
  minZoom: number;
}

let cities: MapCity[] | null = null;
let citiesLoad: Promise<void> | null = null;

/** Loads the city list once; a failed load is retried on the next call. */
export function loadCities(): Promise<void> {
  if (cities) return Promise.resolve();
  if (!citiesLoad) {
    citiesLoad = import('./cities-50m.json')
      .then((module) => {
        cities = (module.default as unknown as [string, number, number, number][]).map(
          ([name, lon, lat, minZoom]) => ({ name, lon, lat, minZoom }),
        );
      })
      .finally(() => {
        citiesLoad = null;
      });
  }
  return citiesLoad;
}

/** The load city labels wait for, or null once the list is loaded. */
export function citiesPending(): Promise<void> | null {
  return cities ? null : loadCities();
}

/**
 * Natural Earth's minZoom is a web-mercator zoom (0 = the whole globe). Our
 * view is a lon/lat span, and this bias keeps the largest cities on a world view.
 */
const CITY_ZOOM_BIAS = 2;
/** Cap so a dense region does not cover the cell in names. */
const MAX_CITY_LABELS = 40;

/** Cities to label for this view, most important first; none before the list has loaded. */
export function citiesInView(view: MapViewBounds): MapCity[] {
  if (!cities) return [];
  const span = Math.max(view[2] - view[0], view[3] - view[1], 1e-6);
  const cutoff = Math.log2(360 / span) + CITY_ZOOM_BIAS;
  const [lonMin, latMin, lonMax, latMax] = view;
  const out: MapCity[] = [];
  for (const city of cities) {
    if (city.minZoom > cutoff) break;
    if (city.lon >= lonMin && city.lon <= lonMax && city.lat >= latMin && city.lat <= latMax) {
      out.push(city);
      if (out.length >= MAX_CITY_LABELS) break;
    }
  }
  return out;
}
