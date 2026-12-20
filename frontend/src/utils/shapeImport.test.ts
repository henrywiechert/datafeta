// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { Position } from 'geojson';
import { getShapeSet, registerShapeSet, removeShapeSet, savedShapeSetsFor, shapeSetFeatures } from './mapShapeSets';
import {
  buildShapeSet,
  countRepeatedCodes,
  countShapeMatches,
  MAX_SHAPE_SET_BYTES,
  MAX_SHAPES,
  parseShapes,
  readSavedShapeSet,
  registerSavedShapeSets,
  ShapeImportError,
  suggestShapeProperties,
} from './shapeImport';

/** Counter-clockwise, as the GeoJSON standard asks for. */
const square = (lon: number, lat: number, size = 1): Position[] => [
  [lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size], [lon, lat],
];
const reversed = (ring: Position[]) => [...ring].reverse();
const shape = (properties: object | null, coordinates: Position[][], extra: object = {}) => ({
  type: 'Feature', properties, geometry: { type: 'Polygon', coordinates }, ...extra,
});
const file = (...features: object[]) => JSON.stringify({ type: 'FeatureCollection', features });

/** Positive: counter-clockwise (north up). */
const area = (ring: Position[]) =>
  ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i][0] * y - x * ring[i][1], 0);

const districts = file(
  shape({ AGS: '09162', GEN: 'München', BEZ: 'Stadt', EWZ: 1512491 }, [square(11, 48)]),
  shape({ AGS: '09184', GEN: 'München', BEZ: 'Landkreis', EWZ: 350105 }, [square(12, 48)]),
  shape({ AGS: '06412', GEN: 'Frankfurt am Main', BEZ: 'Stadt', EWZ: 759224 }, [square(8, 50)]),
);
const choice = { name: 'Districts', source: '', codeProperty: 'AGS', nameProperty: 'GEN' };

describe('parseShapes', () => {
  it('keeps areas, counts the rest, and lists properties with text or numbers', () => {
    const parsed = parseShapes(
      file(
        shape({ code: 'A', empty: null, nested: { a: 1 } }, [square(0, 0)]),
        { type: 'Feature', properties: { code: 'P' }, geometry: { type: 'Point', coordinates: [0, 0] } },
        { type: 'Feature', properties: { code: 'N' }, geometry: null },
      ),
    );
    expect(parsed.shapes).toHaveLength(1);
    expect(parsed.skipped).toBe(2);
    expect(parsed.properties).toEqual(['code']);
  });

  it('offers the shape id as a property', () => {
    const parsed = parseShapes(file(shape({ name: 'Autauga' }, [square(0, 0)], { id: '01001' })));
    expect(parsed.properties).toEqual(['name', 'id']);
  });

  it('reads TopoJSON, taking the layer with most areas', () => {
    const ring = (id: number, code: string) => ({ type: 'Polygon', arcs: [[id]], properties: { code } });
    const parsed = parseShapes(
      JSON.stringify({
        type: 'Topology',
        arcs: [square(0, 0), square(2, 0)],
        objects: {
          nation: { type: 'GeometryCollection', geometries: [ring(0, 'nation')] },
          counties: { type: 'GeometryCollection', geometries: [ring(0, 'a'), ring(1, 'b')] },
        },
      }),
    );
    expect(parsed.shapes.map((s) => s.properties.code)).toEqual(['a', 'b']);
  });

  it.each([
    ['no JSON', 'PK', /not valid JSON/],
    ['other JSON', '{"sheets":[]}', /not a GeoJSON or TopoJSON file/],
    ['no areas', file({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [0, 0] } }), /no areas/],
    ['UTM coordinates', file(shape({ AGS: '1' }, [square(691000, 5334000, 1000)])), /not longitude and latitude/],
    ['broken coordinates', file(shape({ a: 1 }, [[[0, null as unknown as number]]])), /valid coordinates/],
    ['no properties', file(shape(null, [square(0, 0)])), /no properties/],
    ['too many shapes', file(...Array.from({ length: MAX_SHAPES + 1 }, (_, i) => shape({ i }, [square(0, 0)]))), /20,001 shapes/],
  ])('rejects %s with a reason', (_, text, message) => {
    expect(() => parseShapes(text)).toThrow(ShapeImportError);
    expect(() => parseShapes(text)).toThrow(message);
  });
});

describe('suggestShapeProperties', () => {
  const parsed = parseShapes(districts);
  const agsAndGen = { codeProperty: 'AGS', nameProperty: 'GEN' };

  it('takes the code the data matches, also without its leading zeros', () => {
    expect(suggestShapeProperties(parsed, ['09162', '06412'])).toEqual(agsAndGen);
    expect(suggestShapeProperties(parsed, ['9162', '6412'])).toEqual(agsAndGen);
  });

  it('keeps a code as identity when the data has names, because names repeat', () => {
    expect(suggestShapeProperties(parsed, ['Frankfurt am Main', 'Muenchen'])).toEqual(agsAndGen);
  });

  it('prefers a code to a name that happens to be unique', () => {
    const territories = parseShapes(
      file(shape({ name: 'North', id: 'T1' }, [square(0, 0)]), shape({ name: 'South', id: 'T2' }, [square(2, 0)])),
    );
    const expected = { codeProperty: 'id', nameProperty: 'name' };
    expect(suggestShapeProperties(territories, [])).toEqual(expected);
    expect(suggestShapeProperties(territories, ['North', 'South'])).toEqual(expected);
  });

  it('counts matches ignoring leading zeros, case and umlaut spelling; and repeated codes', () => {
    expect(countShapeMatches(parsed, 'AGS', ['9162', '09184', '99999'])).toBe(2);
    expect(countShapeMatches(parsed, 'GEN', ['MUENCHEN', 'München', 'Berlin'])).toBe(2);
    expect(countRepeatedCodes(parsed, 'GEN')).toBe(2);
    expect(countRepeatedCodes(parsed, 'AGS')).toBe(0);
  });
});

describe('buildShapeSet', () => {
  it('keeps only code and name, so a shared snapshot does not publish the rest', () => {
    const set = buildShapeSet(parseShapes(districts), choice);
    expect(shapeSetFeatures(set).map((s) => s.properties)).toEqual([
      { code: '09162', name: 'München' },
      { code: '09184', name: 'München' },
      { code: '06412', name: 'Frankfurt am Main' },
    ]);
    expect(JSON.stringify(set)).not.toContain('1512491');
  });

  it('gives the same content the same id, whatever the set is called', () => {
    const { id } = buildShapeSet(parseShapes(districts), choice);
    expect(buildShapeSet(parseShapes(districts), { ...choice, name: 'Kreise' }).id).toBe(id);
    expect(buildShapeSet(parseShapes(districts), { ...choice, nameProperty: null }).id).not.toBe(id);
  });

  it('winds outlines clockwise and holes counter-clockwise, however the file has them', () => {
    const outline = square(0, 0, 10);
    const hole = square(4, 4, 2);
    for (const rings of [[outline, reversed(hole)], [reversed(outline), hole], [outline, hole]]) {
      const [result] = shapeSetFeatures(buildShapeSet(parseShapes(file(shape({ AGS: '1' }, rings))), choice));
      const [outer, inner] = result.geometry.coordinates as Position[][];
      expect(area(outer)).toBeLessThan(0);
      expect(area(inner)).toBeGreaterThan(0);
    }
  });

  it('drops parts that rounding has collapsed', () => {
    const multi = {
      type: 'Feature',
      properties: { AGS: '1' },
      geometry: { type: 'MultiPolygon', coordinates: [[square(0, 0, 60)], [square(50, 50, 1e-7)]] },
    };
    const [result] = shapeSetFeatures(buildShapeSet(parseShapes(file(multi)), choice));
    expect(result.geometry.type).toBe('Polygon');
  });

  it('rejects a set too large to save', () => {
    const points = 600_000;
    const wiggly = Array.from({ length: points }, (_, i): Position => {
      const angle = (2 * Math.PI * i) / points;
      const radius = 40 + 10 * Math.sin(i * 1.7);
      return [radius * Math.cos(angle), radius * Math.sin(angle)];
    });
    const parsed = parseShapes(file(shape({ AGS: '1' }, [[...wiggly, wiggly[0]]])));
    expect(() => buildShapeSet(parsed, choice)).toThrow(/too detailed/);
  });
});

describe('saved shape sets', () => {
  const set = buildShapeSet(parseShapes(districts), choice);
  /** The set as a configuration saves it. */
  const saved = () => {
    registerShapeSet(set);
    const sheet = { visualizationState: { chartTypeParams: { map: { regionLevel: 'custom', shapeSetId: set.id } } } } as any;
    const [entry] = savedShapeSetsFor([sheet]);
    removeShapeSet(set.id);
    return entry;
  };

  it('reads back what was saved, keeping the id the sheets refer to', () => {
    expect(readSavedShapeSet(saved())).toEqual(set);
  });

  it('checks a saved set as a new file is checked', () => {
    const entry = saved();
    const topology = JSON.parse(entry.topology);
    // Coordinates beyond lon/lat (as a projected grid would have).
    const projected = { ...topology, transform: { ...topology.transform, scale: [1000, 1000] } };
    expect(() => readSavedShapeSet({ ...entry, topology: JSON.stringify(projected) })).toThrow(ShapeImportError);
    expect(() => readSavedShapeSet({ ...entry, topology: '{' })).toThrow(ShapeImportError);
    expect(() => readSavedShapeSet({ ...entry, id: '' })).toThrow(ShapeImportError);
    expect(() => readSavedShapeSet({ ...entry, codeProperty: 7 })).toThrow(ShapeImportError);
    expect(() => readSavedShapeSet({ ...entry, topology: 'x'.repeat(MAX_SHAPE_SET_BYTES + 1) })).toThrow(ShapeImportError);
    const otherLayer = { ...topology, objects: { areas: topology.objects.shapes } };
    expect(() => readSavedShapeSet({ ...entry, topology: JSON.stringify(otherLayer) })).toThrow('not a shape set topology');
  });

  it('registers the sets that pass and leaves out the rest', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const entry = saved();
    registerSavedShapeSets([{ ...entry, id: 'broken', topology: '{' }, entry]);
    expect(getShapeSet(set.id)).toEqual(set);
    expect(getShapeSet('broken')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    removeShapeSet(set.id);
    warn.mockRestore();
  });
});
