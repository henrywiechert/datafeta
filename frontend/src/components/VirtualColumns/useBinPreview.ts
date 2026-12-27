// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useState } from 'react';
import { VirtualTableDefinition } from '../../types';
import { fetchBinCounts, fetchFieldStats } from '../../apiService';
import {
  BinCounts,
  binIndexOf,
  binWidthSteps,
  finestBinWidth,
  interquartileRange,
  mergeBins,
  suggestBinWidth,
} from '../../utils/binningUtils';

/** Where the values to bin come from. */
export interface BinSource {
  field: string;
  isInteger: boolean;
  table: string;
  database?: string;
  /** The JOIN or UNION of the chart, whose rows are the ones to bin. */
  virtualTable?: VirtualTableDefinition;
}

export interface FieldStats {
  min: number;
  max: number;
  rowCount: number;
}

interface CountedBins {
  width: number;
  counts: BinCounts;
}

/** More bins than this are narrower than a pixel in the preview. */
export const MAX_PREVIEW_BINS = 1000;
const TYPING_PAUSE_MS = 400;

/** Without `finest` there is no better suggestion than the one from the range. */
function suggestWidth(stats: FieldStats, finest: CountedBins | null, isInteger: boolean): number {
  const iqr = finest ? interquartileRange(finest.counts, finest.width) : undefined;
  const width = suggestBinWidth(stats.min, stats.max, stats.rowCount, iqr);
  return isInteger ? Math.max(1, width) : width;
}

/** The width the dialog suggests, for bins that are created without it. */
export async function loadSuggestedWidth(source: BinSource, signal: AbortSignal): Promise<number> {
  const { field, isInteger, table, database, virtualTable } = source;
  const stats = await fetchFieldStats(table, field, database, virtualTable, signal);
  const width = finestBinWidth(stats.min, stats.max, isInteger);
  const counts = await fetchBinCounts(table, field, width, database, virtualTable, signal);
  return suggestWidth(stats, { width, counts }, isInteger);
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Statistics, suggested width and rows per bin for the binning dialog.
 *
 * The rows are counted once with a fine width. The widths of the slider are
 * multiples of it and need no further query; other widths get one of their own.
 *
 * @param chosenWidth Width set by the user, or null to follow the suggestion.
 * @returns `width` is the width in use, or null if there is no valid one (yet).
 */
export function useBinPreview(source: BinSource, chosenWidth: number | null) {
  const { field, isInteger, table, database, virtualTable } = source;
  const [stats, setStats] = useState<FieldStats | null>(null);
  const [finest, setFinest] = useState<CountedBins | null>(null);
  const [other, setOther] = useState<CountedBins | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [otherError, setOtherError] = useState<{ width: number; message: string } | null>(null);

  useEffect(() => {
    const request = new AbortController();
    const load = async () => {
      try {
        const loaded = await fetchFieldStats(table, field, database, virtualTable, request.signal);
        if (request.signal.aborted) return;
        setStats(loaded);
        const width = finestBinWidth(loaded.min, loaded.max, isInteger);
        const counts = await fetchBinCounts(table, field, width, database, virtualTable, request.signal);
        if (!request.signal.aborted) setFinest({ width, counts });
      } catch (e) {
        if (request.signal.aborted) return;
        console.error('Failed to load the bins of a field:', e);
        setLoadError(messageOf(e));
      }
    };
    void load();
    return () => request.abort();
  }, [field, isInteger, table, database, virtualTable]);

  const suggestedWidth = useMemo(
    () => (stats && (finest || loadError) ? suggestWidth(stats, finest, isInteger) : null),
    [stats, finest, loadError, isInteger]
  );

  const steps = useMemo(
    () => (stats && finest ? binWidthSteps(finest.width, stats.max - stats.min) : []),
    [stats, finest]
  );

  const requestedWidth = chosenWidth ?? suggestedWidth;
  const width = requestedWidth !== null && Number.isFinite(requestedWidth) && requestedWidth > 0 ? requestedWidth : null;
  const binCount = stats && width ? binIndexOf(stats.max, width) - binIndexOf(stats.min, width) + 1 : null;

  const merged = useMemo(
    () => (finest && width ? mergeBins(finest.counts, finest.width, width) : null),
    [finest, width]
  );
  const counts = merged ?? (other && other.width === width ? other.counts : null);

  const missingWidth = finest && !counts && binCount !== null && binCount <= MAX_PREVIEW_BINS ? width : null;
  useEffect(() => {
    if (missingWidth === null) return undefined;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const loaded = await fetchBinCounts(table, field, missingWidth, database, virtualTable, request.signal);
        if (!request.signal.aborted) setOther({ width: missingWidth, counts: loaded });
      } catch (e) {
        if (!request.signal.aborted) setOtherError({ width: missingWidth, message: messageOf(e) });
      }
    }, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [missingWidth, field, table, database, virtualTable]);

  const error = loadError ?? (otherError && otherError.width === width ? otherError.message : null);

  return { stats, width, suggestedWidth, steps, binCount, counts, error };
}
