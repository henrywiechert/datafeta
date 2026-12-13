import type { Field } from '../../types';
import {
  MAP_BIN_LAT_COLUMN,
  MAP_BIN_LON_COLUMN,
  mapBinField,
  mapBinningFields,
  mapBinVirtualColumns,
  usesMapBinColumns,
} from '../mapBinning';
import { autoBinWidthForExtent } from '../../components/Visualization/ChartArea/hooks/useMapAutoBinWidth';

const dim = (columnName: string, flavour: Field['flavour'] = 'continuous'): Field => ({
  id: columnName,
  columnName,
  type: 'dimension',
  flavour,
  dataType: 'float',
});

const base = { globalChartType: 'map' as const, xAxisFields: [dim('lon')], yAxisFields: [dim('lat')], aggregates: true };

describe('mapBinningFields', () => {
  it('picks continuous lon/lat of an aggregating map', () => {
    expect(mapBinningFields(base)).toEqual({ lonField: base.xAxisFields[0], latField: base.yAxisFields[0] });
  });
  it.each([
    ['not a map', { globalChartType: 'scatter' as const }],
    ['points chosen', { mapParams: { binning: 'points' as const, binWidth: null } }],
    ['no aggregation', { aggregates: false }],
    ['discrete (user-binned) lon', { xAxisFields: [dim('lon_bin', 'discrete')] }],
  ])('is undefined: %s', (_name, patch) => {
    expect(mapBinningFields({ ...base, ...patch })).toBeUndefined();
  });
});

describe('bin columns', () => {
  const binning = { lonField: dim('lon'), latField: dim('lat'), width: 0.5 };
  it('defines both hidden columns once the width is known', () => {
    const cols = mapBinVirtualColumns(binning);
    expect(cols.map((c) => c.name)).toEqual([MAP_BIN_LON_COLUMN, MAP_BIN_LAT_COLUMN]);
    expect(cols[0].expression).toBe('FLOOR("lon" / 0.5) * 0.5');
    expect(mapBinVirtualColumns({ ...binning, width: null })).toEqual([]);
  });
  it('replaces the field but keeps its id', () => {
    const f = mapBinField('lon', binning.lonField);
    expect(f).toMatchObject({ id: 'lon', columnName: MAP_BIN_LON_COLUMN, flavour: 'discrete', is_virtual: true });
  });
  it('detects bin columns in a query', () => {
    expect(usesMapBinColumns(mapBinVirtualColumns(binning))).toBe(true);
    expect(usesMapBinColumns([])).toBe(false);
    expect(usesMapBinColumns(undefined)).toBe(false);
  });
});

describe('autoBinWidthForExtent', () => {
  it('rounds the step up to a nice number, at most 64 bins on the longer side', () => {
    expect(autoBinWidthForExtent(360, 170)).toBe(10); // 5.6 -> 10
    expect(autoBinWidthForExtent(2, 1)).toBe(0.05); // 0.03125 -> 0.05
  });
  it('is null without an extent', () => {
    expect(autoBinWidthForExtent(0, 0)).toBeNull();
    expect(autoBinWidthForExtent(NaN, 1)).toBeNull();
  });
});
