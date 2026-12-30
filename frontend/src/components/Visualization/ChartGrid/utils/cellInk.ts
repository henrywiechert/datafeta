// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { getContrastTextColor } from '../../../../observable-plot-generator/utils/colorSchemeUtils';

/** Below this opacity a fill is a tint of the page, and the page's own ink still reads on it. */
const TINT_OPACITY = 0.3;

type Rgb = [number, number, number];

function parseHex(color: string): Rgb | null {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return null;
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function parseFill(fill: string): { rgb: Rgb; opacity: number } | null {
  const match = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/.exec(fill.trim());
  if (!match) return null;
  return { rgb: [Number(match[1]), Number(match[2]), Number(match[3])], opacity: Number(match[4]) };
}

const toHex = (rgb: Rgb) => `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;

/**
 * Ink for text on a cell fill, or undefined to keep the page's ink.
 *
 * A fill is a colour with an opacity over the cell background of the colour
 * scheme, so what the eye sees depends on both: the same fill is light on a
 * light page and dark on a dark one. The ink contrasts with that mix.
 *
 * @param fill The fill as written into the grid model: `rgba(r, g, b, opacity)`.
 * @param cellBackground The scheme's cell background as hex; when unknown the fill counts as opaque.
 */
export function inkOnFill(fill: string | null | undefined, cellBackground: string): string | undefined {
  const parsed = fill ? parseFill(fill) : null;
  if (!parsed || parsed.opacity < TINT_OPACITY) return undefined;
  const page = parseHex(cellBackground);
  const seen = page
    ? (parsed.rgb.map((channel, i) => channel * parsed.opacity + page[i] * (1 - parsed.opacity)) as Rgb)
    : parsed.rgb;
  return getContrastTextColor(toHex(seen));
}
