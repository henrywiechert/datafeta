// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useRef } from 'react';
import { ViewSpec } from '../../../../viewPlanner';

/**
 * The view spec to draw `queryResult` with.
 *
 * A view spec depends on the applied filters, so it changes the moment a filter
 * does, while the result on screen still belongs to the old filters. Drawing
 * that result again with the new spec is wasted work (seconds on large line
 * charts) and delays the re-query it runs ahead of. This returns the spec that
 * was current when the result arrived for as long as the filters differ from
 * the ones the result was queried with; every other change passes straight
 * through.
 *
 * @param filterHash identity of the effective filters (not of the object holding them)
 */
export function useResultPairedViewSpec(
  viewSpec: ViewSpec | null,
  queryResult: unknown,
  filterHash: string,
): ViewSpec | null {
  const pairedRef = useRef({ queryResult, filterHash, viewSpec });
  const paired = pairedRef.current;

  if (paired.queryResult !== queryResult) {
    // New data: it was queried under the filters in force now.
    pairedRef.current = { queryResult, filterHash, viewSpec };
    return viewSpec;
  }
  if (paired.filterHash === filterHash) {
    paired.viewSpec = viewSpec;
    return viewSpec;
  }
  return paired.viewSpec;
}
