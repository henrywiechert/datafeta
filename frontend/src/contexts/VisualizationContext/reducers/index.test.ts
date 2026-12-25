// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { BEESWARM_DOT_RADIUS, SIZE_DEFAULTS_BY_CHART_TYPE } from '../../../config/chartLayoutConfig';
import type { Field } from '../../../types';
import { initialState } from '../initialState';
import type { VisualizationState } from '../types';
import { visualizationReducer } from './index';

const region: Field = { id: 'region', columnName: 'region', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const city: Field = { id: 'city', columnName: 'city', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const sales: Field = {
  id: 'sales', columnName: 'sales', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum',
};
const cost: Field = {
  id: 'cost', columnName: 'cost', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum',
};

const CUSTOM_SIZE = 37;
const start = (overrides: Partial<VisualizationState>): VisualizationState => ({
  ...initialState, manualSize: CUSTOM_SIZE, ...overrides,
});

/**
 * The default mark size follows the automatically chosen chart type. It is set
 * by the action that changes the type: set afterwards from an effect, it was a
 * second state change and the chart was generated and drawn once more.
 */
describe('default mark size of the automatically chosen chart type', () => {
  it('is set by the drop that turns a table into a bar chart', () => {
    const state = visualizationReducer(
      start({ xAxisFields: [region] }),
      { type: 'SET_Y_AXIS_FIELDS', payload: [sales] },
    );

    expect(state.yAxisFields).toEqual([sales]);
    expect(state.manualSize).toBe(SIZE_DEFAULTS_BY_CHART_TYPE.bar);
  });

  it('is set by the drop that turns a bar chart into a scatter plot', () => {
    const state = visualizationReducer(
      start({ xAxisFields: [region], yAxisFields: [sales] }),
      { type: 'SET_X_AXIS_FIELDS', payload: [cost] },
    );

    expect(state.manualSize).toBe(SIZE_DEFAULTS_BY_CHART_TYPE.scatter);
  });

  it('leaves the size alone when the chart type stays', () => {
    const state = visualizationReducer(
      start({ xAxisFields: [region], yAxisFields: [sales] }),
      { type: 'SET_X_AXIS_FIELDS', payload: [region, city] },
    );

    expect(state.manualSize).toBe(CUSTOM_SIZE);
  });

  it('leaves the size alone while the user has picked a chart type', () => {
    const state = visualizationReducer(
      start({ xAxisFields: [region], globalChartType: 'line' }),
      { type: 'SET_Y_AXIS_FIELDS', payload: [sales] },
    );

    expect(state.manualSize).toBe(CUSTOM_SIZE);
  });

  it('is set when the user goes back to the automatic chart type', () => {
    const state = visualizationReducer(
      start({ xAxisFields: [region], yAxisFields: [sales], globalChartType: 'line' }),
      { type: 'SET_GLOBAL_CHART_TYPE', payload: null },
    );

    expect(state.manualSize).toBe(SIZE_DEFAULTS_BY_CHART_TYPE.bar);
  });

  it('is not applied by undo, which brings back the size of the restored sheet', () => {
    const state = visualizationReducer(
      start({ xAxisFields: [region], yAxisFields: [sales], manualSize: SIZE_DEFAULTS_BY_CHART_TYPE.bar }),
      { type: 'RESTORE_UNDOABLE_STATE', payload: { xAxisFields: [region], yAxisFields: [], manualSize: CUSTOM_SIZE } },
    );

    expect(state.yAxisFields).toEqual([]);
    expect(state.manualSize).toBe(CUSTOM_SIZE);
  });
});

describe('mark size of the distribution variants', () => {
  const value: Field = { id: 'value', columnName: 'value', type: 'dimension', flavour: 'continuous', dataType: 'float' };
  const select = (state: VisualizationState, payload: 'tick-strip' | 'box-plot' | 'beeswarm') =>
    visualizationReducer(state, { type: 'SET_DISTRIBUTION_VARIANT', payload });

  it.each([null, 'tick'] as const)('is a radius for a beeswarm, a thickness for the others (chart type %s)', (globalChartType) => {
    const beeswarm = select(start({ xAxisFields: [value], globalChartType }), 'beeswarm');
    expect(beeswarm.manualSize).toBe(BEESWARM_DOT_RADIUS);

    expect(select(beeswarm, 'box-plot').manualSize).toBe(SIZE_DEFAULTS_BY_CHART_TYPE.tick);
  });

  it('stays between variants that use it in the same way', () => {
    expect(select(start({ xAxisFields: [value] }), 'box-plot').manualSize).toBe(CUSTOM_SIZE);
  });

  it('stays when the chart is no distribution', () => {
    expect(select(start({ xAxisFields: [region], yAxisFields: [sales] }), 'beeswarm').manualSize).toBe(CUSTOM_SIZE);
  });

  it('is a radius when a drop makes the chart a beeswarm', () => {
    const beeswarm = select(start({ xAxisFields: [region], yAxisFields: [sales] }), 'beeswarm');
    const state = visualizationReducer(beeswarm, { type: 'SET_Y_AXIS_FIELDS', payload: [value] });

    expect(state.manualSize).toBe(BEESWARM_DOT_RADIUS);
  });
});
