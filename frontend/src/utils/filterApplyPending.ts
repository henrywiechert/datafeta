// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { FilterConfig } from '../types';
import { mergeFilterConfigurations } from './effectiveFilters';

/**
 * Stable stringify for filter-config maps so key order and nested key order
 * do not create false pending signals.
 */
function sortedConfigEntries(config: FilterConfig): Array<[string, unknown]> {
  const entries = Object.entries(config as unknown as Record<string, unknown>);
  entries.sort(([a], [b]) => a.localeCompare(b));
  return entries;
}

function stableStringifyConfigs(configurations: Record<string, FilterConfig>): string {
  const normalized = Object.keys(configurations)
    .sort()
    .map((id) => [id, sortedConfigEntries(configurations[id])] as const);
  return JSON.stringify(normalized);
}

/**
 * True when two configs of one filter say the same thing. A key set to
 * undefined counts as absent: the controls build configs with explicit
 * undefined keys, and a save/load round trip drops them.
 */
export function isSameFilterConfig(a: FilterConfig | undefined, b: FilterConfig | undefined): boolean {
  if (!a || !b) return a === b;
  const defined = (config: FilterConfig) =>
    JSON.stringify(sortedConfigEntries(config).filter(([, value]) => value !== undefined));
  return defined(a) === defined(b);
}

/**
 * True when merged draft filter configs differ from merged applied configs
 * (sheet + session). Metadata is ignored — Apply only commits configurations.
 */
export function hasPendingFilterApply(
  draftLocal: Record<string, FilterConfig>,
  draftSession: Record<string, FilterConfig>,
  appliedLocal: Record<string, FilterConfig>,
  appliedSession: Record<string, FilterConfig>,
): boolean {
  const draft = mergeFilterConfigurations(draftLocal, draftSession);
  const applied = mergeFilterConfigurations(appliedLocal, appliedSession);
  return stableStringifyConfigs(draft) !== stableStringifyConfigs(applied);
}
