// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { nextCategorySelection, type CategorySelection, type CategorySelectMode } from './categorySelection';

const source = {};
const axisValues = ['DE', 'FR', 'IT', 'US', null];
const pick = (current: CategorySelection | null, value: any, mode: CategorySelectMode, fieldKey = 'country') =>
  nextCategorySelection(current, { fieldKey, value, axisValues, mode, source });
const valuesAfter = (...clicks: Array<[any, CategorySelectMode]>) =>
  clicks.reduce<CategorySelection | null>((current, [value, mode]) => pick(current, value, mode), null)?.values;

describe('nextCategorySelection', () => {
  it('selects one category, and clears it when it is clicked again', () => {
    expect(valuesAfter(['DE', 'single'], ['FR', 'single'])).toEqual(['FR']);
    expect(valuesAfter(['FR', 'single'], ['FR', 'single'])).toBeUndefined();
    expect(valuesAfter(['DE', 'single'], ['FR', 'toggle'], ['FR', 'single'])).toEqual(['FR']);
  });

  it('adds and removes categories, also the empty one', () => {
    expect(valuesAfter(['DE', 'toggle'], [null, 'toggle'])).toEqual(['DE', null]);
    expect(valuesAfter(['DE', 'toggle'], [null, 'toggle'], [undefined, 'toggle'])).toEqual(['DE']);
    expect(valuesAfter(['DE', 'toggle'], ['DE', 'toggle'])).toBeUndefined();
  });

  it('selects a range in both directions, always from the category clicked last without Shift', () => {
    expect(valuesAfter(['FR', 'single'], ['US', 'range'])).toEqual(['FR', 'IT', 'US']);
    expect(valuesAfter(['FR', 'single'], ['US', 'range'], ['DE', 'range'])).toEqual(['DE', 'FR']);
    expect(valuesAfter(['US', 'range'])).toEqual(['US']);
  });

  it('keeps the selection on a right-click inside it', () => {
    expect(valuesAfter(['DE', 'single'], ['FR', 'toggle'], ['DE', 'context'])).toEqual(['DE', 'FR']);
    expect(valuesAfter(['DE', 'single'], ['FR', 'toggle'], ['US', 'context'])).toEqual(['US']);
  });

  it('starts again on the axis of another field', () => {
    expect(pick(pick(null, 'DE', 'single'), 'A', 'toggle', 'product')).toEqual(
      { fieldKey: 'product', values: ['A'], anchor: 'A', source },
    );
  });
});
