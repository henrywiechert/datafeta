// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { createContext, useContext } from 'react';
import { FilterConfig } from '../types';
import type { EffectiveFilterState } from '../utils/scopedFilters';

/**
 * What a filter control needs when it is rendered outside the Properties
 * panel: the merged sheet + session filter state and the operations to edit,
 * apply and hide one filter.
 *
 * The filter cards shown next to the chart read this instead of taking props,
 * so a draft edit re-renders the cards and not the chart area between them and
 * the page that owns the filter controller.
 */
export interface FilterControlsApi {
  effective: EffectiveFilterState;
  /** Write a config into the draft layer (records the undo point of an edit batch). */
  updateFilterConfig: (fieldId: string, config: FilterConfig) => void;
  /** Commit one filter's config to the chart and re-query. */
  applyFilterConfig: (fieldId: string, config: FilterConfig) => void;
  /** Without it the cards have no hide button (a dashboard's panel shows every global filter). */
  toggleFilterShown?: (fieldId: string) => void;
}

const FilterControlsContext = createContext<FilterControlsApi | null>(null);

export function FilterControlsProvider({
  value,
  children,
}: {
  value: FilterControlsApi;
  children: React.ReactNode;
}) {
  return (
    <FilterControlsContext.Provider value={value}>
      {children}
    </FilterControlsContext.Provider>
  );
}

/** Returns null when no provider is mounted. */
export function useFilterControls(): FilterControlsApi | null {
  return useContext(FilterControlsContext);
}
