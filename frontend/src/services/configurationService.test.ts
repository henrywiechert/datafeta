// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as fs from 'fs';
import * as path from 'path';
import {
  describeInfluxRestoreChange,
  exportConfiguration,
  reconstructConnectionDetails,
  sanitizeConnectionDetails,
  importConfiguration,
  validateConfiguration,
  withShapeSets,
} from './configurationService';
import { buildShapeSet, parseShapes, registerSavedShapeSets } from '../utils/shapeImport';
import { getShapeSet, registerShapeSet, removeShapeSet } from '../utils/mapShapeSets';
import { Sheet } from '../types/sheet';
import { Dashboard } from '../types/dashboard';
import { VirtualColumnDefinition } from '../types/virtualColumn';

// exportConfiguration only reads `sheet.visualizationState.globalChartType`, so
// a minimal stub is sufficient for these serialization tests.
const makeSheet = (): Sheet =>
  ({
    id: 'sheet-1',
    name: 'Sheet 1',
    visualizationState: { globalChartType: null },
  } as unknown as Sheet);

describe('exportConfiguration virtual columns', () => {
  const virtualColumns: VirtualColumnDefinition[] = [
    { name: 'vc1', expression: '1 + 1', output_type: 'numeric' },
  ];

  test('persists virtual columns even when no database/table is selected (empty sheet)', () => {
    const config = exportConfiguration(
      [makeSheet()],
      'sheet-1',
      2,
      null, // no connection
      '', // selectedDatabase
      '', // selectedTable
      undefined, // unionTables
      undefined, // joinedTables
      virtualColumns,
    );

    expect(config.dataSource).toBeDefined();
    expect(config.dataSource?.virtualColumns).toEqual(virtualColumns);
  });

  test('does not create a dataSource block when there is genuinely nothing to persist', () => {
    const config = exportConfiguration([makeSheet()], 'sheet-1', 2, null, '', '');

    expect(config.dataSource).toBeUndefined();
  });

  test('still persists virtual columns alongside a selected table', () => {
    const config = exportConfiguration(
      [makeSheet()],
      'sheet-1',
      2,
      null,
      'db',
      'tbl',
      undefined,
      undefined,
      virtualColumns,
    );

    expect(config.dataSource?.selectedTable).toBe('tbl');
    expect(config.dataSource?.virtualColumns).toEqual(virtualColumns);
  });
});

describe('dashboards in saved configurations', () => {
  const dashboard: Dashboard = {
    id: 'd1',
    name: 'Dashboard 1',
    root: { type: 'tile', id: 't1', sheetId: 'sheet-1' },
    createdAt: 1,
    lastModified: 1,
  };
  const exportWith = (dashboards?: Dashboard[], activeDashboardId?: string | null) =>
    exportConfiguration(
      [makeSheet()], 'sheet-1', 2, null, '', '',
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      dashboards, activeDashboardId,
    );

  test('writes the dashboards and the open one', () => {
    const config = exportWith([dashboard], 'd1');
    expect(config.dashboards).toEqual([dashboard]);
    expect(config.activeDashboardId).toBe('d1');
  });

  test('leaves both out when there are no dashboards', () => {
    const config = exportWith([], null);
    expect(config).not.toHaveProperty('dashboards');
    expect(config).not.toHaveProperty('activeDashboardId');
  });

  test('a saved configuration with dashboards validates', () => {
    const config = JSON.parse(JSON.stringify(exportWith([dashboard], 'd1')));
    expect(validateConfiguration(config).dashboards).toEqual([dashboard]);
  });

  test('a dashboard with a filter panel round-trips (filter panels since 1.2.0)', () => {
    const withPanel: Dashboard = {
      ...dashboard,
      root: {
        type: 'split',
        id: 's',
        orientation: 'horizontal',
        children: [dashboard.root, { type: 'tile', id: 't2', sheetId: null, globalFilters: true }],
        sizes: [70, 30],
      },
    };
    const config = JSON.parse(JSON.stringify(exportWith([withPanel], 'd1')));
    expect(config.version).toBe('1.3.0');
    expect(validateConfiguration(config).dashboards).toEqual([withPanel]);
  });

  test('a 1.0.0 file without dashboards still validates', () => {
    const config = JSON.parse(JSON.stringify(exportWith()));
    config.version = '1.0.0';
    expect(validateConfiguration(config).dashboards).toBeUndefined();
  });

  test('a file saved under the former app name still validates, one of another app does not', () => {
    const config = JSON.parse(JSON.stringify(exportWith()));
    expect(config.appName).toBe('datafeta');
    expect(() => validateConfiguration({ ...config, appName: 'data-slicer' })).not.toThrow();
    expect(() => validateConfiguration({ ...config, appName: 'other' })).toThrow('expected appName "datafeta"');
  });

  test('rejects a malformed dashboard', () => {
    const config = JSON.parse(JSON.stringify(exportWith([dashboard])));
    config.dashboards[0].root = { type: 'tile' };
    expect(() => validateConfiguration(config)).toThrow('Invalid dashboard at index 0');
  });
});

describe('file_parts in saved connection metadata', () => {
  it('round-trips the part (e.g. sheet) selection for file connections', () => {
    const fileParts = { 'shop.xlsx': ['Orders', 'Customers'] };

    const saved = sanitizeConnectionDetails({ type: 'csv', file_parts: fileParts });

    expect(saved?.file_parts).toEqual(fileParts);
    expect(reconstructConnectionDetails(saved!).file_parts).toEqual(fileParts);
  });

  it('omits an empty selection', () => {
    expect(sanitizeConnectionDetails({ type: 'csv', file_parts: {} })).toEqual({ type: 'csv' });
  });
});

describe('sample datasets', () => {
  const samplesDir = path.resolve(__dirname, '../../../backend/demo_datasets');
  const samples = fs.readdirSync(samplesDir)
    .filter((name) => fs.existsSync(path.join(samplesDir, name, 'config.json')));

  it('keeps the id of the sample, so that the saved view reopens it', () => {
    expect(sanitizeConnectionDetails({ type: 'csv', demo_dataset: 'penguins' }))
      .toEqual({ type: 'csv', demo_dataset: 'penguins' });
  });

  it.each(samples)('ships a valid configuration: %s', (name) => {
    const config = JSON.parse(fs.readFileSync(path.join(samplesDir, name, 'config.json'), 'utf8'));
    const { sheets, activeSheetId } = validateConfiguration(config);
    expect(sheets.map((sheet) => sheet.id)).toContain(activeSheetId);
    sheets.forEach((sheet) => expect(sheet.visualizationState.chartCaption).toBeTruthy());
  });
});

describe('InfluxDB connection metadata', () => {
  const details = {
    type: 'influxdb' as const,
    influx_url: 'http://influx:8086',
    influx_auth: 'basic' as const,
    influx_username: 'reader',
    influx_password: 'secret',
    influx_verify_ssl: true,
    influx_database: 'telegraf',
    influx_measurements: ['cpu', 'mem'],
    influx_time_mode: 'last' as const,
    influx_last: '7d',
  };

  test('saves everything except the password and token', () => {
    const saved = sanitizeConnectionDetails({ ...details, influx_token: 'tok' })!;
    expect(saved).toEqual({
      type: 'influxdb',
      influx_url: 'http://influx:8086',
      influx_auth: 'basic',
      influx_username: 'reader',
      influx_verify_ssl: true,
      influx_database: 'telegraf',
      influx_measurements: ['cpu', 'mem'],
      influx_time_mode: 'last',
      influx_last: '7d',
    });
  });

  test('the restore secret becomes the password or the token by auth mode', () => {
    const saved = sanitizeConnectionDetails(details)!;
    expect(reconstructConnectionDetails(saved, 'pw')).toMatchObject({
      influx_password: 'pw',
      influx_database: 'telegraf',
    });
    expect(reconstructConnectionDetails(saved, 'pw')).not.toHaveProperty('influx_token');

    const tokenSaved = { ...saved, influx_auth: 'token' as const, influx_username: undefined };
    const restored = reconstructConnectionDetails(tokenSaved, 'tok');
    expect(restored.influx_token).toBe('tok');
    expect(restored).not.toHaveProperty('influx_password');
  });

  test('a restore can pick another database and measurements', () => {
    const saved = sanitizeConnectionDetails(details)!;

    const restored = reconstructConnectionDetails(saved, 'pw', undefined, undefined, undefined, {
      database: 'staging',
      measurements: ['disk'],
    });

    expect(restored.influx_database).toBe('staging');
    expect(restored.influx_measurements).toEqual(['disk']);
    expect(restored.influx_url).toBe('http://influx:8086');
  });

  test('a restore can change the time range, dropping the old bounds', () => {
    const saved = sanitizeConnectionDetails(details)!;

    const between = reconstructConnectionDetails(saved, 'pw', undefined, undefined, undefined, {
      database: 'telegraf',
      measurements: ['cpu'],
      timeRange: { mode: 'between', last: '7d', start: '2026-01-01T00:00', end: '' },
    });
    expect(between).toMatchObject({ influx_time_mode: 'between', influx_start: '2026-01-01T00:00' });
    expect(between).not.toHaveProperty('influx_last');
    expect(between).not.toHaveProperty('influx_end');

    const all = reconstructConnectionDetails(saved, 'pw', undefined, undefined, undefined, {
      database: 'telegraf',
      measurements: ['cpu'],
      timeRange: { mode: 'all', last: '7d' },
    });
    expect(all.influx_time_mode).toBe('all');
    expect(all).not.toHaveProperty('influx_last');
  });

  test('without a time range override the saved one applies', () => {
    const saved = sanitizeConnectionDetails(details)!;

    const restored = reconstructConnectionDetails(saved, 'pw', undefined, undefined, undefined, {
      database: 'telegraf',
      measurements: ['cpu'],
    });

    expect(restored).toMatchObject({ influx_time_mode: 'last', influx_last: '7d' });
  });

  test('an empty measurement override loads every measurement', () => {
    const saved = sanitizeConnectionDetails(details)!;

    const restored = reconstructConnectionDetails(saved, 'pw', undefined, undefined, undefined, {
      database: 'telegraf',
      measurements: [],
    });

    expect(restored).not.toHaveProperty('influx_measurements');
  });
});

describe('describeInfluxRestoreChange', () => {
  const saved = { type: 'influxdb' as const, influx_database: 'telegraf', influx_measurements: ['cpu', 'mem'] };

  test('reports nothing for an unchanged selection, in any order', () => {
    expect(describeInfluxRestoreChange(saved, { database: 'telegraf', measurements: ['mem', 'cpu'] }))
      .toEqual({ swapDatabase: undefined, changed: false });
    expect(describeInfluxRestoreChange(saved, undefined)).toEqual({ changed: false });
  });

  test('moves the selection to a different database', () => {
    expect(describeInfluxRestoreChange(saved, { database: 'staging', measurements: ['cpu', 'mem'] }))
      .toEqual({ swapDatabase: 'staging', changed: true });
  });

  test('flags a changed measurement set for a schema check without a database swap', () => {
    expect(describeInfluxRestoreChange(saved, { database: 'telegraf', measurements: ['cpu'] }))
      .toEqual({ swapDatabase: undefined, changed: true });
  });
});

describe('own map shapes in saved configurations (1.3.0)', () => {
  const square = (lon: number, lat: number) => [[lon, lat], [lon + 1, lat], [lon + 1, lat + 1], [lon, lat + 1], [lon, lat]];
  const shapes = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { c: 'A1', n: 'Area A' }, geometry: { type: 'Polygon', coordinates: [square(10, 50)] } },
      { type: 'Feature', properties: { c: 'B2', n: 'Area B' }, geometry: { type: 'Polygon', coordinates: [square(12, 50)] } },
    ],
  });
  const set = buildShapeSet(parseShapes(shapes), { name: 'Areas', source: 'Sales dept', codeProperty: 'c', nameProperty: 'n' });
  const mapSheet = (id: string, map: object): Sheet =>
    ({ id, name: id, visualizationState: { globalChartType: 'map', chartTypeParams: { map } } } as unknown as Sheet);
  const usingSet = mapSheet('sheet-1', { regionLevel: 'custom', shapeSetId: set.id });
  const exportSheets = (sheets: Sheet[]) =>
    exportConfiguration(sheets, sheets[0].id, sheets.length + 1, null, '', '');

  beforeEach(() => registerShapeSet(set));
  afterEach(() => removeShapeSet(set.id));

  test('the unsaved-changes configuration names the set by id only; saving adds the shapes', () => {
    const config = exportSheets([usingSet]);
    expect(config).not.toHaveProperty('shapeSets');
    const saved = withShapeSets(config);
    expect(saved.version).toBe('1.3.0');
    expect(saved.shapeSets).toEqual([
      expect.objectContaining({ id: set.id, name: 'Areas', source: 'Sales dept', codeProperty: 'c', nameProperty: 'n' }),
    ]);
    expect(typeof saved.shapeSets![0].topology).toBe('string');
  });

  test('saves only sets that a sheet uses as its own shapes, once each', () => {
    const notCustom = mapSheet('sheet-2', { regionLevel: 'auto', shapeSetId: set.id });
    const again = mapSheet('sheet-3', { regionLevel: 'custom', shapeSetId: set.id });
    expect(withShapeSets(exportSheets([notCustom])).shapeSets).toBeUndefined();
    expect(withShapeSets(exportSheets([usingSet, again])).shapeSets).toHaveLength(1);
  });

  test('a set that is not loaded cannot be saved', () => {
    const missing = mapSheet('sheet-1', { regionLevel: 'custom', shapeSetId: 'gone' });
    expect(withShapeSets(exportSheets([missing])).shapeSets).toBeUndefined();
  });

  test('round-trips through the indented file, the shapes on one line', () => {
    const json = JSON.stringify(withShapeSets(exportSheets([usingSet])), null, 2);
    expect(json.split('\n').filter((line) => line.includes('"topology"'))).toHaveLength(1);

    removeShapeSet(set.id);
    const loaded = importConfiguration(json);
    registerSavedShapeSets(loaded.shapeSets);
    expect(getShapeSet(set.id)).toEqual(set);
  });

  test('a 1.2.0 file without shapes still loads; a malformed list is dropped', () => {
    const config = JSON.parse(JSON.stringify(exportSheets([usingSet])));
    config.version = '1.2.0';
    expect(validateConfiguration(config).shapeSets).toBeUndefined();
    const malformed = { ...JSON.parse(JSON.stringify(exportSheets([usingSet]))), shapeSets: 'nope' };
    expect(validateConfiguration(malformed)).not.toHaveProperty('shapeSets');
  });
});
