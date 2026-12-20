// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { create } from 'zustand';
import { resetBus } from '../services/resetBus';

/**
 * All values of discrete color fields, by data source and field (see
 * `useColorValueDomain`). 'too-many' when the field has too many values to
 * list; `null` when the query failed. Shared by every sheet and tile, cleared
 * on (dis)connect.
 */
export type ColorValueDomain = any[] | 'too-many' | null;

interface ColorValueDomainState {
  domains: Record<string, ColorValueDomain>;
  setDomain: (key: string, values: ColorValueDomain) => void;
  clear: () => void;
}

export const useColorValueDomainStore = create<ColorValueDomainState>((set) => ({
  domains: {},
  setDomain: (key, values) => set((state) => ({ domains: { ...state.domains, [key]: values } })),
  clear: () => set({ domains: {} }),
}));

resetBus.subscribe('connection:reset', () => useColorValueDomainStore.getState().clear());
