// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import type { AxisRange, ValueAxisStart } from '../types';

/** What the scale of a value axis offers. `fieldId` is its measure or Measure Values field. */
export interface ValueAxisActions {
  /** Undefined makes both ends automatic. */
  onRangeChange: (fieldId: string, range: AxisRange | undefined) => void;
  onStartChange: (fieldId: string, start: ValueAxisStart) => void;
  /** For all axes of the sheet, also those of measures added later. */
  onStartChangeForAll: (start: ValueAxisStart) => void;
  /** Whether stacks show the shares of their parts (100%) instead of their values, on the whole sheet. */
  onSharesChange: (shares: boolean) => void;
}
