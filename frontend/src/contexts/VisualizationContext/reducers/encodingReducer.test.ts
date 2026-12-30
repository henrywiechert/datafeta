// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { encodingReducer } from './encodingReducer';
import { initialState } from '../initialState';

describe('encodingReducer event layer', () => {
  const name = { id: 'name', columnName: 'name', type: 'dimension', flavour: 'discrete', dataType: 'string' } as const;

  test('sets and removes the Events field without re-running the main query', () => {
    const set = encodingReducer(initialState, { type: 'SET_EVENT_FIELD', payload: name })!;
    expect(set.eventField).toBe(name);
    expect(set.queryVersion).toBe(initialState.queryVersion);

    const removed = encodingReducer(set, { type: 'REMOVE_EVENT_FIELD' })!;
    expect(removed.eventField).toBeNull();
    expect(removed.queryVersion).toBe(initialState.queryVersion);
  });

  test('merges settings into the current ones', () => {
    const next = encodingReducer(initialState, { type: 'UPDATE_EVENT_LAYER_PARAMS', payload: { mode: 'bands' } })!;
    expect(next.eventLayerParams).toEqual({ ...initialState.eventLayerParams, mode: 'bands' });
  });
});

describe('encodingReducer facet depth sizing', () => {
  test('stores one top facet depth height override without changing scalar fallback', () => {
    const next = encodingReducer(initialState, {
      type: 'SET_FACET_TOP_VALUES_DEPTH_HEIGHT',
      payload: { depthIndex: 2, heightPx: 44 },
    } as any);

    expect(next).not.toBeNull();
    expect(next!.facetLabelStyles.topValues.heightPx).toBeNull();
    expect(next!.facetLabelStyles.topValues.heightPxByDepth).toEqual([undefined, undefined, 44]);
  });

  test('stores one left facet depth width override without changing scalar fallback', () => {
    const next = encodingReducer(initialState, {
      type: 'SET_FACET_LEFT_VALUES_DEPTH_WIDTH',
      payload: { depthIndex: 1, widthPx: 96 },
    } as any);

    expect(next).not.toBeNull();
    expect(next!.facetLabelStyles.leftValues.widthPx).toBeNull();
    expect(next!.facetLabelStyles.leftValues.widthPxByDepth).toEqual([undefined, 96]);
  });

  test('returns the same reference when a depth override is unchanged', () => {
    const state = {
      ...initialState,
      facetLabelStyles: {
        ...initialState.facetLabelStyles,
        topValues: {
          ...initialState.facetLabelStyles.topValues,
          heightPxByDepth: [18, 24],
        },
      },
    };

    const next = encodingReducer(state, {
      type: 'SET_FACET_TOP_VALUES_DEPTH_HEIGHT',
      payload: { depthIndex: 1, heightPx: 24 },
    } as any);

    expect(next).toBe(state);
  });

  test('stores top facet value per-depth style arrays through the generic style action', () => {
    const next = encodingReducer(initialState, {
      type: 'SET_FACET_TOP_VALUES_STYLE',
      payload: {
        orientationByDepth: ['horizontal', 'angled'],
        horizontalAlignByDepth: ['start'],
        wrapModeByDepth: ['nowrap'],
      },
    } as any);

    expect(next).not.toBeNull();
    expect(next!.facetLabelStyles.topValues.orientationByDepth).toEqual(['horizontal', 'angled']);
    expect(next!.facetLabelStyles.topValues.horizontalAlignByDepth).toEqual(['start']);
    expect(next!.facetLabelStyles.topValues.wrapModeByDepth).toEqual(['nowrap']);
  });

  test('ignores invalid negative facet depth indexes', () => {
    const next = encodingReducer(initialState, {
      type: 'SET_FACET_LEFT_VALUES_DEPTH_WIDTH',
      payload: { depthIndex: -1, widthPx: 50 },
    } as any);

    expect(next).toBe(initialState);
  });

  test('stores a Y-measure band column width override by band index', () => {
    const next = encodingReducer(initialState, {
      type: 'SET_MEASURE_BAND_COL_WIDTH',
      payload: { bandIndex: 1, widthPx: 120 },
    } as any);

    expect(next).not.toBeNull();
    expect(next!.facetLabelStyles.measureBands?.colWidthsPx).toEqual([undefined, 120]);
    expect(next!.facetLabelStyles.measureBands?.rowHeightsPx).toBeUndefined();
  });

  test('stores an X-measure band row height override without disturbing column widths', () => {
    const withCol = encodingReducer(initialState, {
      type: 'SET_MEASURE_BAND_COL_WIDTH',
      payload: { bandIndex: 0, widthPx: 100 },
    } as any);
    const next = encodingReducer(withCol!, {
      type: 'SET_MEASURE_BAND_ROW_HEIGHT',
      payload: { bandIndex: 0, heightPx: 40 },
    } as any);

    expect(next).not.toBeNull();
    expect(next!.facetLabelStyles.measureBands?.colWidthsPx).toEqual([100]);
    expect(next!.facetLabelStyles.measureBands?.rowHeightsPx).toEqual([40]);
  });

  test('ignores invalid negative measure band indexes', () => {
    const next = encodingReducer(initialState, {
      type: 'SET_MEASURE_BAND_COL_WIDTH',
      payload: { bandIndex: -1, widthPx: 80 },
    } as any);

    expect(next).toBe(initialState);
  });
});
describe('encodingReducer map region field', () => {
  const country = { id: 'country-id', columnName: 'country', type: 'dimension', flavour: 'discrete', dataType: 'string' } as any;

  test('setting it re-runs the query (the choropleth groups by it)', () => {
    const next = encodingReducer({ ...initialState, queryVersion: 2 }, { type: 'SET_REGION_FIELD', payload: country });
    expect(next!.regionField).toBe(country);
    expect(next!.queryVersion).toBe(3);
  });

  test('setting the same field leaves the state alone', () => {
    const state = { ...initialState, regionField: country };
    expect(encodingReducer(state, { type: 'SET_REGION_FIELD', payload: country })).toBe(state);
  });

  test('removing it re-runs the query; removing nothing leaves the state alone', () => {
    const state = { ...initialState, regionField: country, queryVersion: 2 };
    const next = encodingReducer(state, { type: 'REMOVE_REGION_FIELD' });
    expect(next!.regionField).toBeNull();
    expect(next!.queryVersion).toBe(3);
    expect(encodingReducer(initialState, { type: 'REMOVE_REGION_FIELD' })).toBe(initialState);
  });
});

describe('encodingReducer map region fill', () => {
  const pop = { id: 'pop-id', columnName: 'pop', type: 'measure', flavour: 'continuous', dataType: 'float' } as any;

  test('setting or removing it leaves the main query alone (the region layer queries it)', () => {
    const next = encodingReducer({ ...initialState, queryVersion: 2 }, { type: 'SET_REGION_FILL_FIELD', payload: pop })!;
    expect(next.regionFillField).toBe(pop);
    expect(next.queryVersion).toBe(2);
    const removed = encodingReducer(next, { type: 'REMOVE_REGION_FILL_FIELD' })!;
    expect(removed.regionFillField).toBeNull();
    expect(removed.queryVersion).toBe(2);
    expect(encodingReducer(initialState, { type: 'REMOVE_REGION_FILL_FIELD' })).toBe(initialState);
  });

  test('updates its palette settings', () => {
    const next = encodingReducer(initialState, { type: 'UPDATE_REGION_FILL_STYLE', payload: { regionFillScheme: 'greens', regionFillReversed: true } })!;
    expect(next).toMatchObject({ regionFillScheme: 'greens', regionFillReversed: true, regionFillBias: 0 });
  });
});

describe('encodingReducer category colors', () => {
  it('sets and clears manual colors of one field', () => {
    const set = encodingReducer(initialState, {
      type: 'SET_CATEGORY_COLORS',
      payload: { fieldKey: 'region', colors: { North: '#111111', South: '#222222' } },
    })!;
    expect(set.categoryColors).toEqual({ region: { North: '#111111', South: '#222222' } });

    const cleared = encodingReducer(set, {
      type: 'SET_CATEGORY_COLORS',
      payload: { fieldKey: 'region', colors: { North: null } },
    })!;
    expect(cleared.categoryColors).toEqual({ region: { South: '#222222' } });
  });

  it('drops a field whose last manual color is cleared', () => {
    const state = { ...initialState, categoryColors: { region: { North: '#111111' }, kind: { a: '#333333' } } };
    const next = encodingReducer(state, {
      type: 'SET_CATEGORY_COLORS',
      payload: { fieldKey: 'region', colors: { North: null } },
    })!;
    expect(next.categoryColors).toEqual({ kind: { a: '#333333' } });
  });

  it('resets all manual colors of one field only', () => {
    const state = { ...initialState, categoryColors: { region: { North: '#111111' }, kind: { a: '#333333' } } };
    const next = encodingReducer(state, { type: 'RESET_CATEGORY_COLORS', payload: { fieldKey: 'region' } })!;
    expect(next.categoryColors).toEqual({ kind: { a: '#333333' } });
    expect(encodingReducer(next, { type: 'RESET_CATEGORY_COLORS', payload: { fieldKey: 'region' } })).toBe(next);
  });
});

describe('encodingReducer value axis start', () => {
  test('stores the choice without re-running the query', () => {
    const next = encodingReducer(initialState, { type: 'SET_VALUE_AXIS_START', payload: 'fit' })!;
    expect(next.valueAxisStart).toBe('fit');
    expect(next.queryVersion).toBe(initialState.queryVersion);
  });

  test('keeps the state when nothing changes', () => {
    expect(encodingReducer(initialState, { type: 'SET_VALUE_AXIS_START', payload: 'auto' })).toBe(initialState);
  });
});

describe('encodingReducer background field', () => {
  const sales = { id: 'sales', columnName: 'sales', type: 'measure', flavour: 'continuous', dataType: 'float' } as const;
  const segment = { id: 'segment', columnName: 'segment', type: 'dimension', flavour: 'discrete', dataType: 'string' } as const;

  test('a measure starts with a stronger fill than the pale tint of facet panes', () => {
    const next = encodingReducer(initialState, { type: 'SET_FACET_BACKGROUND_FIELD', payload: sales })!;
    expect(next.facetBackgroundField).toBe(sales);
    expect(next.facetBackgroundOpacity).toBe(0.6);
  });

  test('an opacity set by hand and a discrete field keep their opacity', () => {
    const tuned = { ...initialState, facetBackgroundOpacity: 0.3 };
    expect(encodingReducer(tuned, { type: 'SET_FACET_BACKGROUND_FIELD', payload: sales })!.facetBackgroundOpacity).toBe(0.3);
    expect(encodingReducer(initialState, { type: 'SET_FACET_BACKGROUND_FIELD', payload: segment })!.facetBackgroundOpacity)
      .toBe(initialState.facetBackgroundOpacity);
  });
});
