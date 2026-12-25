// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * The "S" (sampled) pill is derived from the result row count. preserve_extremes
 * reserves 2 slots per preserved field for min/max rows, so a capped result can
 * come back with `max - 2*fields` .. `max` rows. The pill must still light up.
 */
import { postProcessQueryResult, SamplingBudget } from './queryExecutorPlan';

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
