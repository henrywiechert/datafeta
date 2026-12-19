// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Region matching for the map's choropleth: which country or admin-1 region
 * (state, province, ...) a value such as "Germany", "DEU", "276", "US-CA" or
 * "Bavaria" names. Pure functions over the generated tables in `geo/`
 * (scripts/generate-map-regions.js); loading them is mapRegionData.ts.
 *
 * Values and table keys are compared normalized (normalizeRegionKey). A key
 * that names more than one region ("Congo") is ambiguous and matches nothing:
 * such values are reported as not matched rather than guessed.
 *
 * Admin-1 names repeat across countries (Georgia, Punjab), so a value is
 * matched within a country: countries are ranked by how many of the values
 * they could match, and each value goes to the first country in that ranking
 * that has it. ISO 3166-2 codes ("US-CA") name their country themselves.
 * Short codes ("BY") mean something in many countries, so a single left-over
 * one is not matched in a further country.
 */
import type { MapViewBounds } from '../types';

export type MapRegionLevel = 'countries' | 'admin1' | 'custom';

/** A region the map can fill: one or more shapes. */
export interface MapRegion {
  /** Countries: the atlas shape name; admin-1: the ISO 3166-2 code, else the shape id. */
  id: string;
  label: string;
  level: MapRegionLevel;
  /** Countries: the atlas shape name; admin-1: Natural Earth adm1_code of each shape; custom: indices into the set's shapes. */
  shapes: string[];
  /** Admin-1 shape files (Natural Earth adm0_a3) the shapes are in; none for countries; custom: the shape set's id. */
  chunks: string[];
  /** Bounds of the region's main parts (generated; see the script). */
  bounds: MapViewBounds;
}

/** countries.json row: [atlasName, alpha2, alpha3, numeric, names, bounds]. */
export type CountryRow = [string, string | null, string | null, string | null, string[], MapViewBounds];
/** admin1/index.json row: [id, country, chunk, iso3166_2, names, bounds]. */
export type Admin1Row = [string, string, string, string | null, string[], MapViewBounds];

export interface RegionMatch {
  level: MapRegionLevel;
  /** Region per matched value, keyed by `regionValueKey`. */
  regions: Map<string, MapRegion>;
  /** Values (as shown) that matched no region. */
  unmatched: string[];
}

/** Lower case, no accents or punctuation, single spaces; digits-only keys without leading zeros ("036" = 36). */
export function normalizeRegionKey(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/['\u2019`\u00b4]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return /^\d+$/.test(text) ? text.replace(/^0+(?=\d)/, '') : text;
}

const UMLAUT_SPELLINGS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue' };

/** Keys a table name is found by: normalized, also with umlauts written out ("Thüringen", "Thueringen"). */
export function regionNameKeys(name: string | null): string[] {
  if (name === null) return [];
  const spelledOut = name.normalize('NFC').toLowerCase().replace(/[äöü]/g, (letter) => UMLAUT_SPELLINGS[letter]);
  return [normalizeRegionKey(name), normalizeRegionKey(spelledOut)].filter((key) => key !== '');
}

/** Map key of a row's region value: the raw value as text. */
export function regionValueKey(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

/** Distinct values of a column, as `regionValueKey`s, blanks left out. */
export function distinctRegionValues(rows: any[], column: string): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    const key = regionValueKey(row?.[column]);
    if (key.trim() !== '') seen.add(key);
  }
  return Array.from(seen);
}

const AMBIGUOUS = null;

export interface CountryIndex {
  /** Normalized key → region, or null when the key names several countries. */
  byKey: Map<string, MapRegion | null>;
}

export function buildCountryIndex(rows: CountryRow[]): CountryIndex {
  const byKey = new Map<string, MapRegion | null>();
  for (const [name, alpha2, alpha3, numeric, names, bounds] of rows) {
    const region: MapRegion = {
      id: name,
      label: names[0] ?? name,
      level: 'countries',
      shapes: [name],
      chunks: [],
      bounds,
    };
    const keys = new Set([alpha2, alpha3, numeric, ...names].flatMap(regionNameKeys));
    for (const key of Array.from(keys)) {
      const existing = byKey.get(key);
      byKey.set(key, existing === undefined || existing?.id === region.id ? region : AMBIGUOUS);
    }
  }
  return { byKey };
}

/**
 * Share of a column's plain numbers that must be ISO numeric codes to be read
 * as such: other numbers (German state numbers 1-16, ids) hit some by chance.
 */
const NUMERIC_CODES_MIN_SHARE = 0.5;
const isPlainNumber = (value: string) => /^\d+$/.test(value.trim());
/** ISO numeric codes are padded to three digits ("036") or not at all (36), so "08" is none. */
const isPaddedOtherwise = (value: string) => /^0/.test(value.trim()) && value.trim().length !== 3;

function readsAsNumericCodes(values: string[], index: CountryIndex): boolean {
  const numbers = values.filter(isPlainNumber);
  const codes = numbers.filter((value) => !isPaddedOtherwise(value) && index.byKey.get(normalizeRegionKey(value)));
  return codes.length >= numbers.length * NUMERIC_CODES_MIN_SHARE;
}

export function matchCountries(values: string[], index: CountryIndex): RegionMatch {
  const numericCodes = readsAsNumericCodes(values, index);
  const regions = new Map<string, MapRegion>();
  const unmatched: string[] = [];
  for (const value of values) {
    const excluded = isPlainNumber(value) && (!numericCodes || isPaddedOtherwise(value));
    const region = excluded ? undefined : index.byKey.get(normalizeRegionKey(value));
    if (region) regions.set(value, region);
    else unmatched.push(value);
  }
  return { level: 'countries', regions, unmatched };
}

export interface Admin1Index {
  /** Normalized key → country → candidate regions (more than one: ambiguous there). */
  byKey: Map<string, Map<string, MapRegion[]>>;
}

function unionBounds(a: MapViewBounds, b: MapViewBounds): MapViewBounds {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

export function buildAdmin1Index(rows: Admin1Row[]): Admin1Index {
  // Shapes sharing an ISO 3166-2 code are one region.
  const regionsById = new Map<string, { region: MapRegion; country: string; keys: Set<string> }>();
  for (const [shapeId, country, chunk, iso, names, bounds] of rows) {
    const id = iso ?? shapeId;
    let entry = regionsById.get(id);
    if (!entry) {
      entry = {
        region: { id, label: names[0] ?? id, level: 'admin1', shapes: [], chunks: [], bounds },
        country,
        keys: new Set(iso ? [normalizeRegionKey(iso)] : []),
      };
      regionsById.set(id, entry);
    }
    const { region } = entry;
    region.shapes.push(shapeId);
    if (!region.chunks.includes(chunk)) region.chunks.push(chunk);
    region.bounds = unionBounds(region.bounds, bounds);
    for (const key of names.flatMap(regionNameKeys)) entry.keys.add(key);
  }

  // The short code of an ISO code ("BY" of "DE-BY") belongs to that region
  // alone within its country: Natural Earth's postal codes have mistakes
  // (Brandenburg has Berlin's "BE"). Digits only ("JP-13") are left out: plain
  // numbers are too ambiguous.
  const shortCodeOwner = new Map<string, string>();
  for (const { region, country, keys } of Array.from(regionsById.values())) {
    const shortCode = /^[A-Z]{2}-(?!\d+$)([A-Z0-9]+)$/.exec(region.id)?.[1];
    if (!shortCode) continue;
    const key = normalizeRegionKey(shortCode);
    keys.add(key);
    shortCodeOwner.set(`${country} ${key}`, region.id);
  }

  const byKey = new Map<string, Map<string, MapRegion[]>>();
  for (const { region, country, keys } of Array.from(regionsById.values())) {
    for (const key of Array.from(keys)) {
      const owner = shortCodeOwner.get(`${country} ${key}`);
      if (owner !== undefined && owner !== region.id) continue;
      let byCountry = byKey.get(key);
      if (!byCountry) byKey.set(key, (byCountry = new Map()));
      const candidates = byCountry.get(country) ?? [];
      candidates.push(region);
      byCountry.set(country, candidates);
    }
  }
  return { byKey };
}

const isShortCode = (value: string) => /^[\p{L}\p{N}]{1,3}$/u.test(normalizeRegionKey(value));

export function matchAdmin1(values: string[], index: Admin1Index): RegionMatch {
  const open = new Map<string, Map<string, MapRegion[]>>();
  const counts = new Map<string, number>(); // open values per country
  for (const value of values) {
    const byCountry = index.byKey.get(normalizeRegionKey(value));
    if (!byCountry) continue;
    open.set(value, byCountry);
    for (const country of Array.from(byCountry.keys())) counts.set(country, (counts.get(country) ?? 0) + 1);
  }

  // Country by country, the one with the most values still open first.
  const regions = new Map<string, MapRegion>();
  for (let first = true; open.size > 0; first = false) {
    const [country, count] = Array.from(counts).reduce((best, entry) =>
      entry[1] > best[1] || (entry[1] === best[1] && entry[0] < best[0]) ? entry : best,
    );
    for (const [value, byCountry] of Array.from(open)) {
      const candidates = byCountry.get(country);
      if (!candidates) continue;
      const chanceHit = !first && count === 1 && isShortCode(value);
      if (candidates.length === 1 && !chanceHit) regions.set(value, candidates[0]);
      open.delete(value);
      for (const other of Array.from(byCountry.keys())) counts.set(other, counts.get(other)! - 1);
    }
  }
  return { level: 'admin1', regions, unmatched: values.filter((value) => !regions.has(value)) };
}

/**
 * Share of values matched as countries for `auto` to settle on countries
 * without trying admin-1. High, because more than half of the US state codes
 * are country codes too (CA, DE, IN).
 */
export const COUNTRY_LEVEL_MIN_SHARE = 0.9;

/** `auto`: whether the country match is good enough to settle on countries without trying admin-1. */
export function countriesSuffice(countryMatch: RegionMatch, valueCount: number): boolean {
  return valueCount === 0 || countryMatch.regions.size / valueCount >= COUNTRY_LEVEL_MIN_SHARE;
}

/** Most values matched within one country (its shape file stands for it). */
function largestCountryCount(admin1Match: RegionMatch): number {
  const counts = new Map<string, number>();
  admin1Match.regions.forEach(({ chunks }) => counts.set(chunks[0], (counts.get(chunks[0]) ?? 0) + 1));
  return Math.max(0, ...Array.from(counts.values()));
}

/**
 * `auto` with both matches: the one that matched more values (countries on a
 * tie). When at least half of the values are countries, the regions of one
 * country must beat that: country codes with a few others among them ("EU")
 * also hit state codes, but scattered over the world.
 */
export function pickRegionMatch(countryMatch: RegionMatch, admin1Match: RegionMatch): RegionMatch {
  const mostlyCountries = countryMatch.regions.size >= countryMatch.unmatched.length;
  const admin1Count = mostlyCountries ? largestCountryCount(admin1Match) : admin1Match.regions.size;
  return admin1Count > countryMatch.regions.size ? admin1Match : countryMatch;
}
