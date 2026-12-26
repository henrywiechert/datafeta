// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only

// A live sheet's edits reach the stored sheets with a delay (useSheetStateSync).
// Code that reads the stored sheets right after an edit, such as saving or
// switching tabs, calls flush() first so the last edits are included.

type Listener = () => void;

const listeners = new Set<Listener>();

export const sheetSyncBus = {
  flush(): void {
    listeners.forEach((fn) => fn());
  },

  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};
