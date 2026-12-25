// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * The categories selected on the axes and in the facet headers of a chart grid.
 *
 * The selection belongs to a field, so every scale of that field shows it, in
 * all facets. It lives in a store next to the grid: a click re-renders the
 * scales' controls only, not the grid.
 */
import React, { createContext, useEffect, useState, useSyncExternalStore } from 'react';
import { categoryValueKey } from '../../../observable-plot-generator/utils/categoryColors';

export interface CategorySelection {
  /** Result column of the field. */
  fieldKey: string;
  values: any[];
  /** The category clicked last without Shift: a range starts there. */
  anchor: any;
  /** The scale or header level it was made on; it shows the tablet's action bar. */
  source: object;
}

/**
 * - `single`: only this category; clears the selection if it already is
 * - `toggle`: adds or removes it
 * - `range`: from the anchor to this category
 * - `context`: keeps the selection if the category is part of it (right-click)
 */
export type CategorySelectMode = 'single' | 'toggle' | 'range' | 'context';

export function nextCategorySelection(
  current: CategorySelection | null,
  { fieldKey, value, axisValues, mode, source }: {
    fieldKey: string;
    value: any;
    /** All categories of the scale, in drawing order. */
    axisValues: any[];
    mode: CategorySelectMode;
    source: object;
  },
): CategorySelection | null {
  const key = categoryValueKey(value);
  const only: CategorySelection = { fieldKey, values: [value], anchor: value, source };
  if (!current || current.fieldKey !== fieldKey) return only;
  const isSelected = current.values.some((selected) => categoryValueKey(selected) === key);

  switch (mode) {
    case 'context':
      return isSelected ? { ...current, source } : only;
    case 'toggle': {
      const values = isSelected
        ? current.values.filter((selected) => categoryValueKey(selected) !== key)
        : [...current.values, value];
      return values.length > 0 ? { fieldKey, values, anchor: value, source } : null;
    }
    case 'range': {
      const anchorKey = categoryValueKey(current.anchor);
      const from = axisValues.findIndex((candidate) => categoryValueKey(candidate) === anchorKey);
      const to = axisValues.findIndex((candidate) => categoryValueKey(candidate) === key);
      if (from < 0 || to < 0) return only;
      return { ...current, values: axisValues.slice(Math.min(from, to), Math.max(from, to) + 1), source };
    }
    default:
      return isSelected && current.values.length === 1 ? null : only;
  }
}

export class CategorySelectionStore {
  private selection: CategorySelection | null = null;
  private listeners = new Set<() => void>();

  private keepsNext = false;

  get = (): CategorySelection | null => this.selection;

  /** The next chart shows the same categories: after moving them, the selection stays. */
  keepForNextChart(): void {
    this.keepsNext = true;
  }

  chartChanged(): void {
    if (!this.keepsNext) this.set(null);
    this.keepsNext = false;
  }

  set(selection: CategorySelection | null): void {
    if (selection === this.selection) return;
    this.selection = selection;
    this.listeners.forEach((listener) => listener());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
}

/** The selection, if it belongs to this field. */
export function useCategorySelection(store: CategorySelectionStore, fieldKey: string): CategorySelection | null {
  const stored = useSyncExternalStore(store.subscribe, store.get);
  return stored?.fieldKey === fieldKey ? stored : null;
}

export const CategorySelectionContext = createContext<CategorySelectionStore | null>(null);

/** Marks the scales, menus and bars where a click does not clear the selection. */
export const CATEGORY_SELECTION_ATTRIBUTE = 'data-category-selection';
/** The resize handles pass taps on to the scale below them. */
const KEEPS_SELECTION = `[${CATEGORY_SELECTION_ATTRIBUTE}], [data-grid-resize-handle]`;

interface CategorySelectionProviderProps {
  /** Changes with every new chart: the selection is cleared then, unless the store is told to keep it. */
  chart: unknown;
  children: React.ReactNode;
}

export const CategorySelectionProvider: React.FC<CategorySelectionProviderProps> = ({ chart, children }) => {
  const [store] = useState(() => new CategorySelectionStore());

  useEffect(() => store.chartChanged(), [store, chart]);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest?.(KEEPS_SELECTION)) store.set(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') store.set(null);
    };
    // Capture: some parts of the chart keep clicks to themselves.
    document.addEventListener('click', handleClick, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleClick, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [store]);

  return <CategorySelectionContext.Provider value={store}>{children}</CategorySelectionContext.Provider>;
};
