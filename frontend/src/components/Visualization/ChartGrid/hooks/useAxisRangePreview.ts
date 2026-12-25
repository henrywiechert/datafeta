// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from 'react';
import type { AxisRangePreview } from '../utils/axisRangeDrag';

/**
 * The end of a value axis that is being dragged on one of the scales of a strip.
 * After the release it stays until the redrawn chart arrives, or the numbers
 * would jump back for a moment.
 */
export function useAxisRangePreview(cells: unknown) {
  const [preview, setPreview] = useState<AxisRangePreview | null>(null);
  useEffect(() => setPreview(null), [cells]);
  return [preview, setPreview] as const;
}
