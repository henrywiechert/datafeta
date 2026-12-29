// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * The "S" (sampled) pill is derived from the result row count. preserve_extremes
 * reserves 2 slots per preserved field for min/max rows, so a capped result can
 * come back with `max - 2*fields` .. `max` rows. The pill must still light up.
 */
import { postProcessQueryResult, prepareBudgetedQuery, SamplingBudget } from './queryExecutorPlan';

jest.mock('../utils/dataValidation', () => ({
  validateAndCleanData: (r: any) => ({ ...r }),
  remapCastExpressionColumns: (r: any) => r,
}));

const run = (rowCount: number, samplingBudget: SamplingBudget) =>
  postProcessQueryResult({
    result: { columns: [], rows: [], row_count: rowCount } as any,
    fieldsForRemapping: [],
    samplingBudget,
  }).sampled;

describe('postProcessQueryResult sampled detection', () => {
  const pointBudget: SamplingBudget = {
    maxPoints: 20000,
    shouldAttachBudget: true,
    pointReservedRows: 4, // 2 continuous fields * 2 extremes
  };

  it('flags a point result at exactly the budget', () => {
    expect(run(20000, pointBudget)).toEqual({ limit: 20000, type: 'point' });
  });

  it('flags a point result short of the budget by the reserved extremes', () => {
    expect(run(19996, pointBudget)).toEqual({ limit: 20000, type: 'point' });
  });

  it('does not flag a point result below the reserved window', () => {
    expect(run(19995, pointBudget)).toBeUndefined();
  });

  it('does not widen the window without reserved rows (random/stratified)', () => {
    expect(run(19999, { maxPoints: 20000, shouldAttachBudget: true })).toBeUndefined();
  });

  it('flags a stratified result by the full size in its rows, not by the limit', () => {
    const stratified: SamplingBudget = { maxPoints: 20000, shouldAttachBudget: true, stratified: true };
    const sampledOf = (rowCount: number, fullSize: number | bigint) =>
      postProcessQueryResult({
        result: { columns: [], rows: [{ v: 1, total_cnt: fullSize }], row_count: rowCount } as any,
        fieldsForRemapping: [],
        samplingBudget: stratified,
      }).sampled;

    // Three categories, each share rounded down.
    expect(sampledOf(19998, 90000)).toEqual({ limit: 20000, type: 'point' });
    expect(sampledOf(19998, BigInt(90000))).toEqual({ limit: 20000, type: 'point' });
    // Complete, although it has exactly as many rows as the limit.
    expect(sampledOf(20000, 20000)).toBeUndefined();
  });

  it('flags a line result inside the reserved window', () => {
    const lineBudget: SamplingBudget = {
      maxPoints: Infinity,
      shouldAttachBudget: false,
      lineBudgetMaxRows: 5000,
      lineReservedRows: 4,
    };
    expect(run(4996, lineBudget)).toEqual({ limit: 5000, type: 'line' });
    expect(run(4995, lineBudget)).toBeUndefined();
  });
});

describe('prepareBudgetedQuery limits the dots of a beeswarm', () => {
  const limitOf = (args: Partial<Parameters<typeof prepareBudgetedQuery>[0]>) =>
    prepareBudgetedQuery({
      queryDesc: {
        target_table: 't',
        dimensions: [
          { field: 'value', flavour: 'continuous', axis: 'x' },
          { field: 'cat', flavour: 'discrete', axis: 'y' },
        ],
        measures: [],
      } as any,
      colorField: null,
      distributionVariant: 'beeswarm',
      ...args,
    }).queryDescExec.result_budget?.max_rows;

  it('to 10,000', () => {
    expect(limitOf({})).toBe(10_000);
    expect(limitOf({ globalChartType: 'tick' })).toBe(10_000);
  });

  // A single swarm has no second dimension, by which other charts of single rows are recognized.
  const oneField = {
    queryDesc: { target_table: 't', dimensions: [{ field: 'value', flavour: 'continuous', axis: 'x' }], measures: [] } as any,
  };

  it('to 10,000 without a category too', () => {
    expect(limitOf(oneField)).toBe(10_000);
  });

  it.each(['tick-strip', 'box-plot', 'beeswarm'] as const)('and a density chart of one field is limited after a %s', (distributionVariant) => {
    expect(limitOf({ ...oneField, distributionVariant, globalChartType: 'density' })).toBe(50_000);
  });

  it('to the limit in the settings', () => {
    const limitWith = (maxPointsBeeswarm: number) => limitOf({
      optimizationSettings: { maxPointsSingle: 50_000, maxPointsFaceted: 50_000, maxPointsBeeswarm } as any,
    });
    expect(limitWith(2000)).toBe(2000);
    expect(limitWith(30_000)).toBe(30_000);
    expect(limitWith(80_000)).toBe(50_000);
  });

  it('unless the settings have a lower limit', () => {
    const optimizationSettings = { maxPointsSingle: 4000, maxPointsFaceted: 4000 } as any;
    expect(limitOf({ optimizationSettings })).toBe(4000);
  });

  it('but no other chart, although the variant is still selected', () => {
    expect(limitOf({ distributionVariant: 'tick-strip' })).toBe(50_000);
    expect(limitOf({ globalChartType: 'density' })).toBe(50_000);
  });
});

test('a result knows whether it was asked for duplicate rows', () => {
  const keeps = (hints?: { enable_global_distinct: boolean }) => postProcessQueryResult({
    result: { columns: [], rows: [], row_count: 0 } as any, fieldsForRemapping: [], samplingBudget: null, optimizationHints: hints as any,
  }).keepsDuplicateRows;
  expect(keeps({ enable_global_distinct: false })).toBe(true);
  expect(keeps({ enable_global_distinct: true })).toBeUndefined();
  expect(keeps()).toBeUndefined();
});
