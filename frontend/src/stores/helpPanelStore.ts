// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { create } from 'zustand';

/** Pages of the user manual that the Help panel can show, as paths below /help/. */
export type HelpPage = 'field-basics' | 'building-charts' | 'filtering' | 'combining-tables' | 'calculated-columns' | 'sheets-dashboards' | 'saving-sharing';

interface HelpPanelState {
  /** The page shown, or null while the panel is closed. */
  page: HelpPage | null;
  openPage: (page: HelpPage) => void;
  close: () => void;
}

export const useHelpPanelStore = create<HelpPanelState>((set) => ({
  page: null,
  openPage: (page) => set({ page }),
  close: () => set({ page: null }),
}));
