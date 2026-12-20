// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Reads a GeoJSON or TopoJSON file into a ShapeSet (utils/mapShapeSets):
 *
 *   parseShapes(text)  →  suggestShapeProperties(...)  →  buildShapeSet(...)
 *
 * Runs in the browser; the file is not uploaded. Only the two chosen
 * properties are kept, because a saved set is shared with its snapshot.
 * Problems the user can act on are thrown as ShapeImportError.
 */
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { feature } from 'topojson-client';
import { topology as buildTopology } from 'topojson-server';
import type { GeometryObject, Topology } from 'topojson-specification';
import { normalizeRegionKey, regionNameKeys } from './mapRegions';
import { registerShapeSet, type ShapeProperties, type ShapeSet } from './mapShapeSets';
import type { SavedShapeSet } from '../types/savedConfig';

export const MAX_SHAPE_FILE_BYTES = 50_000_000;
/** Of the finished topology as JSON: it is saved inside the configuration. */
export const MAX_SHAPE_SET_BYTES = 5_000_000;
export const MAX_SHAPES = 20_000;
/** Coordinates are rounded to a grid of this many steps across the file's extent. */
const QUANTIZATION = 1e5;
/** Rounding in files that reach the antimeridian or a pole. */
const COORDINATE_TOLERANCE = 1e-6;
/** Pseudo property for a shape's own `id` (us-atlas keeps its FIPS codes there). */
const SHAPE_ID_PROPERTY = 'id';

export class ShapeImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShapeImportError';
    Object.setPrototypeOf(this, ShapeImportError.prototype); // `instanceof` with an ES5 target
  }
}

type ShapeFileFeature = Feature<Polygon | MultiPolygon, Record<string, unknown>>;

export interface ParsedShapes {
  shapes: ShapeFileFeature[];
  /** Entries left out: points, lines, or no geometry. */
  skipped: number;
  /** Properties holding text or numbers, in file order. */
  properties: string[];
}

const isPolygonal = (type: unknown) => type === 'Polygon' || type === 'MultiPolygon';

function propertyText(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = String(value).trim();
  return text === '' ? undefined : text;
}

/** The features of a file. A topology can hold several layers (nation, states, counties): the one with most areas. */
function readFeatures(json: any): Feature[] {
  if (json?.type === 'FeatureCollection' && Array.isArray(json.features)) return json.features;
  if (json?.type === 'Feature') return [json];
  if (json?.type === 'Topology' && json.objects && Array.isArray(json.arcs)) {
    const topology = json as Topology;
    const layers = Object.values(topology.objects).map((object) => {
      const members: GeometryObject<any>[] = object.type === 'GeometryCollection' ? object.geometries : [object];
      return { object, areas: members.filter((member) => isPolygonal(member.type)).length };
    });
    if (layers.length === 0) return [];
    const { object } = layers.reduce((best, layer) => (layer.areas > best.areas ? layer : best));
    const converted = feature(topology, object) as Feature | FeatureCollection;
    return converted.type === 'FeatureCollection' ? converted.features : [converted];
  }
  throw new ShapeImportError(
    'This is not a GeoJSON or TopoJSON file with shapes. Other formats, such as shapefiles, can be converted at mapshaper.org.',
  );
}

const invalidCoordinates = () => new ShapeImportError('The file has shapes without valid coordinates.');

function assertLonLat(coordinates: any): void {
  if (!Array.isArray(coordinates)) throw invalidCoordinates();
  if (Array.isArray(coordinates[0])) {
    for (const child of coordinates) assertLonLat(child);
    return;
  }
  const [lon, lat] = coordinates;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw invalidCoordinates();
  if (Math.abs(lon) > 180 + COORDINATE_TOLERANCE || Math.abs(lat) > 90 + COORDINATE_TOLERANCE) {
    throw new ShapeImportError(
      'The coordinates are not longitude and latitude (WGS84). Official files often use a national grid such as UTM: ' +
        'export the file as WGS84 (EPSG:4326), or convert it at mapshaper.org.',
    );
  }
}

export function parseShapes(text: string): ParsedShapes {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new ShapeImportError('The file is not valid JSON.');
  }

  const features = readFeatures(json);
  const shapes: ShapeFileFeature[] = [];
  const properties = new Set<string>();
  for (const entry of features) {
    const geometry = entry?.geometry;
    if (!geometry || !isPolygonal(geometry.type)) continue;
    const { type, coordinates } = geometry as Polygon | MultiPolygon;
    if (!Array.isArray(coordinates) || coordinates.length === 0) continue;
    assertLonLat(coordinates);
    const own = { ...(entry.properties ?? {}) } as Record<string, unknown>;
    if (entry.id !== undefined && !(SHAPE_ID_PROPERTY in own)) own[SHAPE_ID_PROPERTY] = entry.id;
    for (const key of Object.keys(own)) if (propertyText(own[key]) !== undefined) properties.add(key);
    shapes.push({ type: 'Feature', properties: own, geometry: { type, coordinates } as Polygon | MultiPolygon });
  }

  if (shapes.length === 0) throw new ShapeImportError('The file has no areas (polygons) to fill.');
  if (shapes.length > MAX_SHAPES) {
    const [count, limit] = [shapes.length, MAX_SHAPES].map((n) => n.toLocaleString('en-US'));
    throw new ShapeImportError(`The file has ${count} shapes; at most ${limit} can be loaded.`);
  }
  if (properties.size === 0) throw new ShapeImportError('The shapes have no properties to match your data with.');
  return { shapes, skipped: features.length - shapes.length, properties: Array.from(properties) };
}

/** How many of the column's values the values of a property (or of any of several) name. */
export function countShapeMatches(parsed: ParsedShapes, property: string | string[], values: string[]): number {
  const properties = Array.isArray(property) ? property : [property];
  const keys = new Set(
    parsed.shapes.flatMap((shape) =>
      properties.flatMap((name) => regionNameKeys(propertyText(shape.properties[name]) ?? null)),
    ),
  );
  return values.filter((value) => keys.has(normalizeRegionKey(value))).length;
}

/** Shapes whose value of `property` another shape has too: more than a few suggest it is a name, not a code. */
export function countRepeatedCodes(parsed: ParsedShapes, property: string): number {
  const codes = parsed.shapes
    .map((shape) => propertyText(shape.properties[property]))
    .filter((code): code is string => code !== undefined);
  const counts = new Map<string, number>();
  for (const code of codes) counts.set(code, (counts.get(code) ?? 0) + 1);
  return codes.filter((code) => counts.get(code)! > 1).length;
}

/** The candidate with the highest rank, compared part by part; the first one on a tie. */
function best<C>(candidates: C[], rank: (candidate: C) => number[]): C | undefined {
  return candidates.reduce<C | undefined>((top, candidate) => {
    if (top === undefined) return candidate;
    const a = rank(candidate);
    const b = rank(top);
    const decisive = a.findIndex((part, i) => part !== b[i]);
    return decisive >= 0 && a[decisive] > b[decisive] ? candidate : top;
  }, undefined);
}

/**
 * The properties to preselect. Code: tells every shape apart, and of those a
 * code rather than a word (names repeat sooner or later), and of those the one
 * the column's values match best. Name: words, again by matches, then the most
 * varied ones (a district's name rather than its country's).
 */
export function suggestShapeProperties(
  parsed: ParsedShapes,
  values: string[],
): { codeProperty: string; nameProperty: string | null } {
  const candidates = parsed.properties.map((property) => {
    const texts = parsed.shapes.map((shape) => propertyText(shape.properties[property]));
    const filled = texts.filter((text): text is string => text !== undefined);
    const distinct = new Set(filled).size;
    return {
      property,
      distinct,
      matches: countShapeMatches(parsed, property, values),
      unique: distinct === texts.length,
      wordy: filled.filter((text) => /\p{L}{3}/u.test(text)).length > filled.length / 2,
    };
  });

  const code = best(candidates, (c) => [Number(c.unique), Number(!c.wordy), c.matches])!;
  const name = best(
    candidates.filter((c) => c !== code && c.wordy),
    (c) => [c.matches, c.distinct],
  );
  return { codeProperty: code.property, nameProperty: name?.property ?? null };
}

/** 53-bit string hash (cyrb53): an identity, not a safeguard. `crypto.subtle` is missing on plain-HTTP servers. */
function contentHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** What the user decides in the load dialog. */
export type ShapeSetChoice = Pick<ShapeSet, 'name' | 'source' | 'codeProperty' | 'nameProperty'>;

export function buildShapeSet(parsed: ParsedShapes, choice: ShapeSetChoice): ShapeSet {
  const { codeProperty, nameProperty } = choice;
  const features = parsed.shapes.map(({ geometry, properties }) => {
    const kept: ShapeProperties = {};
    const code = propertyText(properties[codeProperty]);
    const name = nameProperty === null ? undefined : propertyText(properties[nameProperty]);
    if (code !== undefined) kept.code = code;
    if (name !== undefined) kept.name = name;
    return { type: 'Feature' as const, properties: kept, geometry };
  });
  const collection: FeatureCollection<Polygon | MultiPolygon, ShapeProperties> = { type: 'FeatureCollection', features };
  const topology = buildTopology({ shapes: collection }, QUANTIZATION) as unknown as ShapeSet['topology'];

  const json = JSON.stringify(topology);
  if (json.length > MAX_SHAPE_SET_BYTES) {
    throw new ShapeImportError(
      `The shapes are too detailed: ${(json.length / 1e6).toFixed(1)} MB after compacting, at most ` +
        `${MAX_SHAPE_SET_BYTES / 1e6} MB can be saved. Use a coarser version of the file, or simplify it at mapshaper.org.`,
    );
  }
  return { ...choice, id: contentHash(json), topology };
}

export async function readShapeFile(file: File): Promise<ParsedShapes> {
  if (file.size > MAX_SHAPE_FILE_BYTES) {
    throw new ShapeImportError(
      `The file is ${Math.round(file.size / 1e6)} MB; at most ${MAX_SHAPE_FILE_BYTES / 1e6} MB can be read.`,
    );
  }
  return parseShapes(await file.text());
}

// --- Saved sets ---------------------------------------------------------------
//
// A configuration carries the shape sets its sheets use (`shapeSets`). A loaded
// configuration is untrusted, so a saved set goes through the same checks as a
// new file. It keeps its id: the sheets refer to it.

const savedSetError = (message: string) => new ShapeImportError(`A saved shape set is invalid: ${message}`);

/** A saved shape set, checked; throws ShapeImportError when it cannot be used. */
export function readSavedShapeSet(saved: unknown): ShapeSet {
  const entry = saved as Partial<SavedShapeSet> | null;
  if (!entry || typeof entry !== 'object') throw savedSetError('not an object.');
  const { id, name, source, codeProperty, nameProperty, topology } = entry;
  if (typeof id !== 'string' || id === '') throw savedSetError('no id.');
  if (typeof name !== 'string' || typeof source !== 'string' || typeof codeProperty !== 'string') {
    throw savedSetError('missing name, source or code property.');
  }
  if (nameProperty !== null && typeof nameProperty !== 'string') throw savedSetError('invalid name property.');
  if (typeof topology !== 'string') throw savedSetError('no shapes.');
  if (topology.length > MAX_SHAPE_SET_BYTES) throw savedSetError('the shapes are too large.');

  // Coordinates, counts and properties, as for a new file.
  parseShapes(topology);
  const parsed = JSON.parse(topology);
  if (parsed?.type !== 'Topology' || parsed.objects?.shapes?.type !== 'GeometryCollection') {
    throw savedSetError('not a shape set topology.');
  }
  return { id, name, source, codeProperty, nameProperty: nameProperty ?? null, topology: parsed };
}

/**
 * Makes a loaded configuration's shape sets available to its sheets. A set that
 * fails the checks is left out (its maps say their shapes are not loaded), so
 * the rest of the configuration still opens.
 */
export function registerSavedShapeSets(saved: readonly unknown[] | undefined): void {
  for (const entry of saved ?? []) {
    try {
      registerShapeSet(readSavedShapeSet(entry));
    } catch (error) {
      console.warn('Shape set not loaded:', error instanceof Error ? error.message : error);
    }
  }
}
