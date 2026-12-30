// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from 'react';

const COLOR_SCHEME_ATTRIBUTE = 'data-df-color-scheme';

function readCellBackground(): string {
  if (typeof document === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue('--df-chart-cell-bg').trim();
}

/**
 * The cell background of the active colour scheme as a concrete colour, for
 * the few places that must compute with it (see `inkOnFill`). Follows a change
 * of the scheme. Styling reads the token through CSS instead.
 */
export function useChartCellBackground(): string {
  const [color, setColor] = useState(readCellBackground);

  useEffect(() => {
    const observer = new MutationObserver(() => setColor(readCellBackground()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: [COLOR_SCHEME_ATTRIBUTE] });
    return () => observer.disconnect();
  }, []);

  return color;
}
