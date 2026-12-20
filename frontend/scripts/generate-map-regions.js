// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Generates the region tables and shapes the map's choropleth matches and draws:
 *
 * - src/utils/geo/countries.json: one row per country shape of the bundled
 *   world-atlas topologies, with its ISO 3166-1 codes, English and
 *   German names and aliases, and the bounds of its main parts.
 * - src/utils/geo/admin1/index.json: one row per Natural Earth admin-1 shape
 *   (states, provinces, ...) with its country, ISO 3166-2 code, names and
 *   main-part bounds.
 * - src/utils/geo/admin1/<ADM0_A3>.json: the admin-1 shapes of one country as
 *   TopoJSON, simplified (loaded only for the countries a map shows).
 *
 * Sources are pinned (SOURCES below) and downloaded into the OS temp folder;
 * mapshaper runs through `npx --yes`, so neither is a project dependency.
 * The output is committed: run this only to update the sources.
 *
 *   npm run generate:map-regions
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { feature } = require('topojson-client');

const SOURCES = {
  isoCodes: 'https://cdn.jsdelivr.net/npm/i18n-iso-countries@7.14.0/codes.json',
  isoNamesEn: 'https://cdn.jsdelivr.net/npm/i18n-iso-countries@7.14.0/langs/en.json',
  isoNamesDe: 'https://cdn.jsdelivr.net/npm/i18n-iso-countries@7.14.0/langs/de.json',
  admin1: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_1_states_provinces.geojson',
};
const MAPSHAPER = 'mapshaper@0.6.102';
/** Admin-1 simplification: drop detail below 1 km; coordinates quantized per country file. */
const ADMIN1_SIMPLIFY_INTERVAL_M = 1000;
const ADMIN1_QUANTIZATION = 10000;
/** A part counts for the home view when its area is at least this share of the largest part. */
const MAIN_PART_SHARE = 0.25;

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'src', 'utils', 'geo');
const ATLAS_DIR = path.join(ROOT, 'node_modules', 'world-atlas');
const CACHE_DIR = path.join(os.tmpdir(), 'datafeta-map-regions');

/** Common names the ISO name table lacks, by ISO 3166-1 alpha-2. */
const EXTRA_COUNTRY_NAMES = {
  BN: ['Brunei'],
  BO: ['Plurinational State of Bolivia'],
  BS: ['The Bahamas'],
  CD: ['DR Congo', 'DRC', 'Congo-Kinshasa', 'Congo (Kinshasa)'],
  CG: ['Congo-Brazzaville', 'Congo (Brazzaville)'],
  CV: ['Cabo Verde'],
  FK: ['Falkland Islands'],
  FM: ['Micronesia'],
  GB: ['Britain'],
  KP: ["Democratic People's Republic of Korea", 'DPRK', 'Korea, North'],
  KR: ['Korea, South'],
  LA: ['Laos'],
  MD: ['Moldova', 'Republic of Moldova'],
  MK: ['Macedonia'],
  MM: ['Burma'],
  NL: ['Holland'],
  SY: ['Syria'],
  SZ: ['Swaziland'],
  TL: ['East Timor'],
  VA: ['Vatican', 'Vatican City', 'Holy See'],
  VE: ['Bolivarian Republic of Venezuela'],
  VN: ['Viet Nam'],
};

/** Common names and abbreviations Natural Earth lacks, by ISO 3166-2 code. */
const EXTRA_ADMIN1_NAMES = {
  'DE-BW': ['BaWü'],
  'DE-BY': ['Freistaat Bayern'],
  'DE-HB': ['Freie Hansestadt Bremen'],
  'DE-HH': ['Freie und Hansestadt Hamburg'],
  'DE-MV': ['Meck-Pomm', 'MeckPomm'],
  'DE-NI': ['NDS'],
  'DE-NW': ['NRW'],
  'DE-RP': ['RLP'],
  'DE-SN': ['Freistaat Sachsen'],
  'DE-ST': ['LSA'],
  'DE-TH': ['Freistaat Thüringen'],
};

/**
 * Common German names the ISO name table lacks, by ISO 3166-1 alpha-2. "Kongo"
 * is there for the Democratic Republic only: naming both makes it ambiguous,
 * as "Congo" is.
 */
const EXTRA_COUNTRY_NAMES_DE = {
  AE: ['VAE'],
  BN: ['Brunei'],
  BY: ['Weißrussland'],
  CD: ['Demokratische Republik Kongo', 'DR Kongo', 'Kongo-Kinshasa'],
  CG: ['Kongo', 'Kongo-Brazzaville'],
  CV: ['Kapverden'],
  KG: ['Kirgistan'],
  KP: ['Korea, Nord'],
  KR: ['Korea, Süd', 'Republik Korea'],
  MD: ['Moldau', 'Republik Moldau'],
  MK: ['Mazedonien'],
  MM: ['Birma'],
  PS: ['Palästina'],
  SK: ['Slowakische Republik'],
  SR: ['Surinam'],
  SY: ['Syrien'],
  SZ: ['Swasiland'],
  VA: ['Vatikan'],
};

/** Atlas shapes without an ISO numeric id: their ISO code (if any) and names. */
const SHAPES_WITHOUT_ISO_ID = {
  Kosovo: { a2: 'XK', names: ['Kosovo'] },
  Somaliland: { names: ['Somaliland'] },
  'N. Cyprus': { names: ['Northern Cyprus', 'Turkish Republic of Northern Cyprus'] },
  'Indian Ocean Ter.': { names: ['Indian Ocean Territories'] },
  'Siachen Glacier': { names: ['Siachen Glacier'] },
};

async function download(url) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const file = path.join(CACHE_DIR, path.basename(new URL(url).pathname));
  if (!fs.existsSync(file)) {
    console.log(`Downloading ${url}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  return file;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const round = (value) => Math.round(value * 1000) / 1000;

/** Longitudes made continuous: a ring crossing ±180° jumps 360° between two points. */
function unwrapRing(ring) {
  const out = [];
  let shift = 0;
  ring.forEach(([lon, lat], i) => {
    if (i > 0) {
      const step = lon + shift - out[i - 1][0];
      if (step > 180) shift -= 360;
      else if (step < -180) shift += 360;
    }
    out.push([lon + shift, lat]);
  });
  return out;
}

/** Mean longitude of a ring, in [-180, 180]. */
function ringCentreLon(ring) {
  const unwrapped = unwrapRing(ring);
  const mean = unwrapped.reduce((sum, [lon]) => sum + lon, 0) / unwrapped.length;
  return ((((mean + 180) % 360) + 360) % 360) - 180;
}

/**
 * Area of a ring in square degrees on the sinusoidal (equal-area) projection,
 * x = lon * cos(lat): good enough to compare the parts of one shape.
 */
function ringArea(ring) {
  const projected = unwrapRing(ring).map(([lon, lat]) => [lon * Math.cos((lat * Math.PI) / 180), lat]);
  let sum = 0;
  for (let i = 0, j = projected.length - 1; i < projected.length; j = i++) {
    sum += projected[j][0] * projected[i][1] - projected[i][0] * projected[j][1];
  }
  return Math.abs(sum / 2);
}

function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

/**
 * [west, south, east, north] of a shape's main parts: every polygon whose outer
 * ring is at least MAIN_PART_SHARE of the largest one (so the contiguous US
 * without Alaska and Hawaii, metropolitan France without French Guiana).
 *
 * The map does not wrap at ±180°: when the main parts reach both sides of it
 * (Russia's Chukotka is part of its mainland ring; Fiji), only the coordinates
 * on the side of the largest part count, so the bounds never span the world.
 */
function mainPartBounds(geometries) {
  const parts = geometries.flatMap(polygonsOf).map((polygon) => ({ ring: polygon[0], area: ringArea(polygon[0]) }));
  if (parts.length === 0) return null;
  const largest = parts.reduce((a, b) => (b.area > a.area ? b : a));
  const coordinates = parts.filter((part) => part.area >= largest.area * MAIN_PART_SHARE).flatMap((part) => part.ring);
  const crossesAntimeridian =
    coordinates.some(([lon]) => lon < -170) && coordinates.some(([lon]) => lon > 170);
  let kept = coordinates;
  if (crossesAntimeridian) {
    const east = ringCentreLon(largest.ring) >= 0;
    kept = coordinates
      .map(([lon, lat]) => [Math.abs(lon) === 180 ? (east ? 180 : -180) : lon, lat])
      .filter(([lon]) => (east ? lon >= 0 : lon <= 0));
  }
  let west = Infinity;
  let south = Infinity;
  let eastEdge = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of kept) {
    west = Math.min(west, lon);
    eastEdge = Math.max(eastEdge, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [round(west), round(south), round(eastEdge), round(north)];
}

/**
 * d3 (and so Plot) fills the outside of a counter-clockwise outer ring: the
 * whole world but the region. Rings crossing ±180° are skipped (their planar
 * winding says nothing).
 */
function assertClockwise(shape) {
  for (const polygon of polygonsOf(shape.geometry)) {
    const ring = polygon[0];
    if (ring.some(([lon]) => lon < -170) && ring.some(([lon]) => lon > 170)) continue;
    let sum = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    if (sum > 0) throw new Error(`Counter-clockwise outer ring in ${shape.properties.adm1_code}`);
  }
}

const unique = (values) => [...new Set(values.filter((value) => typeof value === 'string' && value.trim() !== ''))];

/**
 * countries.json rows: [atlasName, alpha2, alpha3, numeric, names, bounds].
 * Codes are null for shapes ISO 3166-1 does not list.
 */
async function generateCountries() {
  const codes = readJson(await download(SOURCES.isoCodes));
  const namesEn = readJson(await download(SOURCES.isoNamesEn)).countries;
  const namesDe = readJson(await download(SOURCES.isoNamesDe)).countries;
  const atlas50 = readJson(path.join(ATLAS_DIR, 'countries-50m.json'));
  const atlas110 = readJson(path.join(ATLAS_DIR, 'countries-110m.json'));
  const shapes = feature(atlas50, atlas50.objects.countries).features;

  const names50 = new Set(shapes.map((shape) => shape.properties.name));
  for (const geometry of atlas110.objects.countries.geometries) {
    if (!names50.has(geometry.properties.name)) {
      throw new Error(`110m shape "${geometry.properties.name}" has no 50m shape of the same name`);
    }
  }

  // An ISO numeric id can name several shapes (036: Australia and Ashmore and
  // Cartier Is.): the country is the largest one, the others go by name only.
  const largestByNumeric = new Map();
  for (const shape of shapes) {
    if (!shape.id) continue;
    const area = polygonsOf(shape.geometry).reduce((sum, polygon) => sum + ringArea(polygon[0]), 0);
    const current = largestByNumeric.get(shape.id);
    if (!current || area > current.area) largestByNumeric.set(shape.id, { name: shape.properties.name, area });
  }
  const isoByNumeric = new Map(codes.map(([a2, a3, n3]) => [n3, { a2, a3, n3 }]));
  const isoByAlpha2 = new Map(codes.map(([a2, a3, n3]) => [a2, { a2, a3, n3 }]));

  const rows = shapes.map((shape) => {
    const atlasName = shape.properties.name;
    const withoutId = SHAPES_WITHOUT_ISO_ID[atlasName];
    let iso = null;
    if (withoutId) iso = withoutId.a2 ? isoByAlpha2.get(withoutId.a2) : null;
    else if (shape.id && largestByNumeric.get(shape.id).name === atlasName) iso = isoByNumeric.get(shape.id) ?? null;
    const isoNames = iso ? [namesEn[iso.a2]].flat() : [];
    const isoNamesDe = iso ? [namesDe[iso.a2] ?? []].flat() : [];
    const names = unique([
      ...isoNames,
      ...(iso ? EXTRA_COUNTRY_NAMES[iso.a2] ?? [] : []),
      ...(withoutId?.names ?? []),
      atlasName,
      ...isoNamesDe,
      ...(iso ? EXTRA_COUNTRY_NAMES_DE[iso.a2] ?? [] : []),
    ]);
    return [atlasName, iso?.a2 ?? null, iso?.a3 ?? null, iso?.n3 ?? null, names, mainPartBounds([shape.geometry])];
  });
  rows.sort((a, b) => a[0].localeCompare(b[0]));

  const unknownExtras = Object.keys({ ...EXTRA_COUNTRY_NAMES, ...EXTRA_COUNTRY_NAMES_DE }).filter((a2) => !rows.some((row) => row[1] === a2));
  if (unknownExtras.length > 0) throw new Error(`Aliases for codes without a shape: ${unknownExtras.join(', ')}`);

  writeJson(path.join(OUT_DIR, 'countries.json'), rows);
  console.log(`countries.json: ${rows.length} shapes, ${rows.filter((row) => !row[1]).length} without ISO code`);
}

/** A real ISO 3166-2 code; Natural Earth fills gaps with placeholders such as "SY-X01~". */
const ISO_3166_2 = /^[A-Z]{2}-[A-Z0-9]{1,3}$/;
const ISO_ALPHA2 = /^[A-Z]{2}$/;

/**
 * admin1/index.json rows: [id, country, chunk, iso3166_2, names, bounds]; the
 * first name is the label.
 * `id` is Natural Earth's adm1_code (unique per shape); `country` the ISO
 * alpha-2 code, or Natural Earth's adm0_a3 for entities without one
 * (Somaliland, ...); `chunk` the shape file (adm0_a3).
 */
async function generateAdmin1() {
  const source = await download(SOURCES.admin1);
  const chunkDir = path.join(OUT_DIR, 'admin1');
  fs.rmSync(chunkDir, { recursive: true, force: true });
  fs.mkdirSync(chunkDir, { recursive: true });

  console.log('Simplifying admin-1 shapes (mapshaper)...');
  execFileSync(
    'npx',
    [
      '--yes', MAPSHAPER,
      '-i', source,
      '-filter-fields', 'adm1_code,adm0_a3',
      '-simplify', `interval=${ADMIN1_SIMPLIFY_INTERVAL_M}`, 'keep-shapes',
      '-split', 'adm0_a3',
      '-filter-fields', 'adm1_code',
      '-o', `${chunkDir}/`, 'format=topojson', 'singles', `quantization=${ADMIN1_QUANTIZATION}`,
    ],
    { stdio: 'inherit' },
  );

  const geometryById = new Map();
  for (const file of fs.readdirSync(chunkDir)) {
    const topology = readJson(path.join(chunkDir, file));
    // One object per file, named after the chunk; minify what mapshaper wrote.
    writeJson(path.join(chunkDir, file), topology);
    for (const object of Object.values(topology.objects)) {
      for (const shape of feature(topology, object).features) {
        assertClockwise(shape);
        geometryById.set(shape.properties.adm1_code, shape.geometry);
      }
    }
  }

  const source10m = readJson(source);
  const rows = source10m.features.map(({ properties: p }) => {
    const country = ISO_ALPHA2.test(p.iso_a2) ? p.iso_a2 : p.adm0_a3;
    const iso = ISO_3166_2.test(p.iso_3166_2 ?? '') && p.iso_3166_2.startsWith(`${p.iso_a2}-`) ? p.iso_3166_2 : null;
    const names = unique([
      p.name,
      p.name_en,
      ...(p.name_alt ? p.name_alt.split('|') : []),
      p.woe_name,
      p.gns_name,
      p.postal,
      p.abbrev,
      ...(iso ? EXTRA_ADMIN1_NAMES[iso] ?? [] : []),
    ]);
    const geometry = geometryById.get(p.adm1_code);
    if (!geometry) throw new Error(`No simplified shape for ${p.adm1_code}`);
    return [p.adm1_code, country, p.adm0_a3, iso, names, mainPartBounds([geometry])];
  });
  const unknownExtras = Object.keys(EXTRA_ADMIN1_NAMES).filter((code) => !rows.some((row) => row[3] === code));
  if (unknownExtras.length > 0) throw new Error(`Aliases for unknown admin-1 codes: ${unknownExtras.join(', ')}`);

  writeJson(path.join(chunkDir, 'index.json'), rows);
  console.log(`admin1/index.json: ${rows.length} shapes in ${fs.readdirSync(chunkDir).length - 1} country files`);
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

async function main() {
  await generateCountries();
  await generateAdmin1();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
