// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { create } from 'zustand';

export const SHOW_NAME_END_KEY = 'fieldsPanel.fieldNames.showEnd';

interface FieldNameDisplayState {
  /** When true, long names in the Fields panel are cut at the start, so their end stays visible. */
  showNameEnd: boolean;
  toggleShowNameEnd: () => void;
}

export const useFieldNameDisplayStore = create<FieldNameDisplayState>((set, get) => ({
  showNameEnd: localStorage.getItem(SHOW_NAME_END_KEY) === 'true',
  toggleShowNameEnd: () => {
    const showNameEnd = !get().showNameEnd;
    localStorage.setItem(SHOW_NAME_END_KEY, String(showNameEnd));
    set({ showNameEnd });
  },
}));
