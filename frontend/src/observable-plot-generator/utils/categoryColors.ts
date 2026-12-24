// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Colors for the values of a discrete color field.
 *
 * Each value has a stable palette slot: its position among all values of the
 * field (`allValues`), or a hash of the value when the field has too many
 * values to list, so filtering does not shift the colors of the values that
 * stay. The palette repeats, so two visible values can share a slot; the
 * later one then takes the first palette color no visible value uses. Manual
 * colors win, and automatic colors avoid the manual colors of visible values.
 */
import type { CategoryColors } from '../../types/channels';

/** Key for a null/undefined value in `CategoryColors.manual`. */
export const NULL_CATEGORY_KEY = '__NULL__';

/** The key a value is stored under in `CategoryColors.manual`. */
export function categoryValueKey(value: unknown): string {
  if (value === null || value === undefined) return NULL_CATEGORY_KEY;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** True when `categories` changes anything for the field with result column `columnName`. */
export function categoryColorsApply(categories: CategoryColors | undefined, columnName: string): categories is CategoryColors {
  if (!categories || categories.fieldKey !== columnName) return false;
  return Boolean(categories.allValues) || Object.keys(categories.manual).length > 0;
}

const sameColor = (c: string) => c.trim().toLowerCase();

/** FNV-1a hash of a value key: a stable slot for values of a field too large to list. */
function hashSlot(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * One color per entry of `visible` (the sorted values the chart shows).
 * Without `allValues` the slots are the positions in `visible`.
 */
export function assignCategoryColors(
  visible: readonly unknown[],
  palette: readonly string[],
  categories: Pick<CategoryColors, 'manual' | 'allValues'>,
): string[] {
  const n = palette.length;
  if (n === 0) return [];

  const slotByKey = new Map<string, number>();
  if (categories.allValues === 'too-many') {
    for (const value of visible) {
      const key = categoryValueKey(value);
      slotByKey.set(key, hashSlot(key));
    }
  } else {
    (categories.allValues ?? visible).forEach((value, index) => {
      const key = categoryValueKey(value);
      if (!slotByKey.has(key)) slotByKey.set(key, index);
    });
  }

  const used = new Set<string>();
  const colors: Array<string | undefined> = visible.map((value) => {
    const manual = categories.manual[categoryValueKey(value)];
    if (!manual) return undefined;
    used.add(sameColor(manual));
    return manual;
  });

  // Lower slots first: a value on the palette's first lap keeps its color
  // against a later value that wraps around onto it. (With hashed slots this
  // is just a fixed order that does not depend on which values are visible.)
  const automatic = visible
    .map((value, index) => ({ index, slot: slotByKey.get(categoryValueKey(value)) }))
    .filter(({ index }) => colors[index] === undefined)
    .sort((a, b) => (a.slot ?? Infinity) - (b.slot ?? Infinity) || a.index - b.index);

  for (const { index, slot } of automatic) {
    const stable = slot !== undefined ? palette[slot % n] : undefined;
    const color = (stable && !used.has(sameColor(stable)) ? stable : undefined)
      ?? palette.find((c) => !used.has(sameColor(c)))
      ?? stable
      ?? palette[index % n];
    used.add(sameColor(color));
    colors[index] = color;
  }

  return colors as string[];
}
