// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useMemo } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Field, FilterConfig, FilterMetadata } from '../../../../types';
import { MapRectangle, PlotBrushEvent, PlotRectangleEvent } from '../../ChartGrid/PlotArea';
import {
  invertQuantitative,
  invertBand,
  isBandScale,
  isTemporalScale,
  ScaleDescriptor,
} from '../../../../utils/scaleInversion';
import {
  addFieldAsContinuousFilter,
  updateExistingContinuousFilter,
  addFieldAsDiscreteZoomFilter,
  updateExistingDiscreteFilter,
  addFieldAsDateTimeZoomFilter,
  updateExistingDateTimeFilter,
  applyZoomFilters,
  buildZoomFilterConfig,
  filtersAggregate,
  findZoomFilter,
  Dispatch,
  ZoomSelection,
} from '../../../../utils/filterActions';
import { formatISODateTime } from '../../../../datetime/datetimeFormatUtils';
import { useDataSourceSessionFilters } from '../../../../contexts/DataSourceContext';
import { captureSessionFilterUndo } from '../../../../contexts/sessionFilterUndo';
import { useRecordUndoPoint } from '../../../../hooks/useRecordUndoPoint';
import { getResultColumnName } from '../../../../utils/fieldUtils';
import { getWindowCalcSpec } from '../../../../utils/windowCalcUtils';
import { isMeasureValuesField } from '../../../../utils/syntheticFields';
import { binStartsCentredIn, MAP_WORLD_SPACE_BOUNDS, roundedGeoBounds } from '../../../../utils/mapUtils';

/**
 * Format epoch ms to a filter-friendly ISO string using UTC components.
 *
 * The chart scale (type: 'utc') displays UTC hours. We must produce
 * literal digits that match exactly, then append 'Z' so ClickHouse's
 * parseDateTime64BestEffort interprets them as UTC.  Using Date.toISOString()
 * achieves the same result in the UTC-only path but breaks when the epoch
 * was silently shifted.  Building
 * the string from explicit UTC getters makes intent clear and avoids
 * accidental double-conversion.
 */
function epochMsToFilterISO(ms: number): string {
  const d = new Date(ms);
  return formatISODateTime({
    date: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
    time: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}`,
    milliseconds: String(d.getUTCMilliseconds()).padStart(3, '0'),
  });
}

/**
 * Parse a filter ISO string (with Z suffix) back to epoch ms,
 * treating the literal digits as UTC — matching how epochMsToFilterISO
 * produced them.
 */
function filterISOToEpochMs(iso: string): number {
  return new Date(iso).getTime();
}

/** Distinct datetime axes use integer parts (year, month, …); snap brush range. */
function normalizeDistinctBrushRange(
  field: Field,
  min: number,
  max: number,
): { min: number; max: number } {
  if (field.dateTimeMode === 'distinct' && field.dateTimePart) {
    return { min: Math.floor(min), max: Math.ceil(max) };
  }
  return { min, max };
}

function zoomFilterIds(configs: Record<string, FilterConfig>): string[] {
  return Object.entries(configs)
    .filter(([, cfg]) => cfg.isZoomFilter)
    .map(([fieldId]) => fieldId);
}

/** The brushed pixel range on `scale`, or null when it selects nothing. */
function brushSelection(
  field: Field,
  scale: ScaleDescriptor,
  startPx: number,
  endPx: number,
): ZoomSelection | null {
  if (isBandScale(scale)) {
    const selectedValues = invertBand(startPx, endPx, scale);
    return selectedValues.length > 0 ? { type: 'discrete', selectedValues } : null;
  }
  const v1 = invertQuantitative(startPx, scale);
  const v2 = invertQuantitative(endPx, scale);
  if (isTemporalScale(scale)) {
    const minMs = Math.min(v1, v2);
    const maxMs = Math.max(v1, v2);
    if (maxMs - minMs <= 0) return null;
    return { type: 'datetime', startDate: epochMsToFilterISO(minMs), endDate: epochMsToFilterISO(maxMs) };
  }
  const { min, max } = normalizeDistinctBrushRange(field, Math.min(v1, v2), Math.max(v1, v2));
  if (max - min <= 0) return null;
  // The axis of an aggregated measure shows the aggregate, so the range is one of the aggregate.
  return { type: filtersAggregate(field) ? 'measure' : 'continuous', min, max };
}

/** The selection as a range of a pan/zoom viewport (dates in epoch ms), or null for a list of values. */
function viewportRangeOf(selection: ZoomSelection): { min: number; max: number } | null {
  if (selection.type === 'continuous' || selection.type === 'measure') return { min: selection.min, max: selection.max };
  if (selection.type === 'datetime') {
    return { min: filterISOToEpochMs(selection.startDate), max: filterISOToEpochMs(selection.endDate) };
  }
  return null;
}

/** A zoom filter widened to twice its span (clamped to the metadata bounds), or null to leave it. */
function widenedSelection(cfg: FilterConfig, meta: FilterMetadata | undefined): ZoomSelection | null {
  // The full range of an aggregate is not known, so nothing clamps it.
  if (cfg.type === 'measure' && cfg.min != null && cfg.max != null) {
    const span = cfg.max - cfg.min;
    return { type: 'measure', min: cfg.min - span / 2, max: cfg.max + span / 2 };
  }
  if (cfg.type === 'continuous' && cfg.min != null && cfg.max != null) {
    const mid = (cfg.min + cfg.max) / 2;
    const halfSpan = (cfg.max - cfg.min) / 2;
    let newMin = mid - halfSpan * 2;
    let newMax = mid + halfSpan * 2;

    // Clamp to metadata bounds if available
    if (meta && meta.type === 'continuous') {
      if (meta.min != null) newMin = Math.max(newMin, meta.min);
      if (meta.max != null) newMax = Math.min(newMax, meta.max);
    }
    return { type: 'continuous', min: newMin, max: newMax };
  }
  if (cfg.type === 'datetime' && cfg.startDate != null && cfg.endDate != null) {
    const startMs = filterISOToEpochMs(cfg.startDate);
    const endMs = filterISOToEpochMs(cfg.endDate);
    const mid = (startMs + endMs) / 2;
    const halfSpan = (endMs - startMs) / 2;
    let newStartMs = mid - halfSpan * 2;
    let newEndMs = mid + halfSpan * 2;

    if (meta && meta.type === 'datetime') {
      newStartMs = Math.max(newStartMs, filterISOToEpochMs(meta.min));
      newEndMs = Math.min(newEndMs, filterISOToEpochMs(meta.max));
    }
    return { type: 'datetime', startDate: epochMsToFilterISO(newStartMs), endDate: epochMsToFilterISO(newEndMs) };
  }
  if (cfg.type === 'discrete') {
    if (!meta || meta.type !== 'discrete') return null;
    const allValues: any[] = meta.availableValues;
    const currentSet = new Set(cfg.selectedValues.map(String));

    // Find index range of currently selected values in the ordered domain
    let minIdx = allValues.length;
    let maxIdx = -1;
    for (let i = 0; i < allValues.length; i++) {
      if (currentSet.has(String(allValues[i]))) {
        if (i < minIdx) minIdx = i;
        if (i > maxIdx) maxIdx = i;
      }
    }
    if (maxIdx < 0) return null;

    // Expand by the same count on each side (2x total span)
    const span = maxIdx - minIdx + 1;
    const expand = Math.max(1, Math.floor(span / 2));
    const newMinIdx = Math.max(0, minIdx - expand);
    const newMaxIdx = Math.min(allValues.length - 1, maxIdx + expand);
    return { type: 'discrete', selectedValues: allValues.slice(newMinIdx, newMaxIdx + 1) };
  }
  return null;
}

/** The coordinate fields of a map, with the width of the bins of a binned one. */
export interface MapZoomFields {
  lonField: Field;
  latField: Field;
  lonBinWidth?: number | null;
  latBinWidth?: number | null;
}

/**
 * Whether a zoom can apply to all sheets. A range of an aggregate cannot: its
 * groups are those of this sheet, and a sheet that aggregates nothing can't run it.
 */
const canBeGlobal = (selection: ZoomSelection): boolean => selection.type !== 'measure';

/** A zoom to write as a global filter; `existing` is the global zoom filter on the column so far. */
interface GlobalZoom {
  fieldId: string;
  existing: FilterConfig | undefined;
  field: Field;
  selection: ZoomSelection;
}

interface UseBrushZoomParams {
  dispatch: Dispatch;
  filterFields: Field[];
  appliedFilterConfigurations: Record<string, FilterConfig>;
  filterMetadata: Record<string, FilterMetadata>;
  /** Drop the pan/zoom viewport of the given columns, or of all. */
  onClearViewport?: (columns?: string[]) => void;
  /** Zoom the view of a column without filtering or re-querying. */
  onZoomViewport?: (column: string, range: { min: number; max: number }) => void;
  /** The coordinates of a map; without them its rectangle zoom does nothing. */
  mapFields?: MapZoomFields | null;
  /**
   * The value axis shows stacked parts (or their shares, 100%). A filter on the
   * measure compares each part, not the position on the axis, so a zoom does nothing there.
   */
  valueAxisIsStacked?: boolean;
  /**
   * Whether a measure is drawn as bars. Bars do not zoom along their value axis:
   * they can stack without showing it (split by a Tooltip or Label dimension),
   * and the filter would then compare the parts.
   */
  drawsBars?: (measure: Field) => boolean;
}

/**
 * Orchestrates chart brush → filter creation/update and zoom-out logic.
 *
 * A brush released with Shift writes global (session) zoom filters instead of
 * sheet ones. Zoom-out and reset act on both scopes.
 */
export function useBrushZoom({
  dispatch,
  filterFields,
  appliedFilterConfigurations,
  filterMetadata,
  onClearViewport,
  onZoomViewport,
  mapFields,
  valueAxisIsStacked = false,
  drawsBars,
}: UseBrushZoomParams) {
  const recordUndoPoint = useRecordUndoPoint();
  const {
    sessionFilterFields,
    sessionFilterConfigurations,
    sessionAppliedFilterConfigurations,
    sessionFilterMetadata,
    addSessionFilterField,
    removeSessionFilterField,
    setAndApplySessionFilterConfiguration,
  } = useDataSourceSessionFilters();

  const captureGlobalUndo = useCallback(
    (fieldIds: string[]) => fieldIds.map((fieldId) =>
      captureSessionFilterUndo(fieldId, sessionFilterFields, sessionAppliedFilterConfigurations, sessionFilterConfigurations)),
    [sessionFilterFields, sessionAppliedFilterConfigurations, sessionFilterConfigurations],
  );

  /** The global zoom to write for a field: on its existing global zoom filter, or a new one. */
  const globalZoomFor = useCallback(
    (field: Field, selection: ZoomSelection): GlobalZoom => {
      const existing = findZoomFilter(sessionAppliedFilterConfigurations, field.columnName);
      return { fieldId: existing?.fieldId ?? uuidv4(), existing: existing?.config, field, selection };
    },
    [sessionAppliedFilterConfigurations],
  );

  const writeSheetZoom = useCallback(
    (field: Field, selection: ZoomSelection) => {
      if (selection.type === 'measure') {
        applyZoomFilters([{ field, selection }], filterFields, appliedFilterConfigurations, dispatch);
        return;
      }
      const existing = findZoomFilter(appliedFilterConfigurations, field.columnName);
      if (selection.type === 'discrete') {
        if (existing) {
          updateExistingDiscreteFilter(
            existing.fieldId,
            field.columnName,
            selection.selectedValues,
            dispatch,
            field.dateTimePart,
            field.dateTimeMode,
          );
        } else {
          addFieldAsDiscreteZoomFilter(field, selection.selectedValues, filterFields, dispatch);
        }
      } else if (selection.type === 'datetime') {
        if (existing) {
          updateExistingDateTimeFilter(existing.fieldId, field.columnName, selection.startDate, selection.endDate, dispatch);
        } else {
          addFieldAsDateTimeZoomFilter(field, selection.startDate, selection.endDate, filterFields, dispatch);
        }
      } else if (existing) {
        updateExistingContinuousFilter(
          existing.fieldId,
          field.columnName,
          selection.min,
          selection.max,
          dispatch,
          field.dateTimePart,
          field.dateTimeMode,
          existing.config,
        );
      } else {
        addFieldAsContinuousFilter(field, selection.min, selection.max, filterFields, dispatch);
      }
    },
    [dispatch, filterFields, appliedFilterConfigurations],
  );

  const writeGlobalZooms = useCallback(
    (zooms: GlobalZoom[]) => {
      for (const { fieldId, existing, field, selection } of zooms) {
        if (!existing) {
          addSessionFilterField({
            ...field,
            id: fieldId,
            flavour: selection.type === 'discrete' ? 'discrete' : 'continuous',
          });
        }
        setAndApplySessionFilterConfiguration(
          fieldId,
          buildZoomFilterConfig(fieldId, field.columnName, selection, field.dateTimePart, field.dateTimeMode, existing),
        );
      }

      // This sheet's own zooms on the columns would AND with the global ones.
      // Removing them re-queries the sheet; otherwise nothing else would.
      const sheetZoomIds = zooms.flatMap(({ field }) =>
        findZoomFilter(appliedFilterConfigurations, field.columnName)?.fieldId ?? []);
      if (sheetZoomIds.length > 0) {
        dispatch({ type: 'SET_FILTER_FIELDS', payload: filterFields.filter((f) => !sheetZoomIds.includes(f.id)) });
        sheetZoomIds.forEach((fieldId) => dispatch({ type: 'REMOVE_FILTER_CONFIGURATION', payload: fieldId }));
      } else {
        dispatch({ type: 'FORCE_QUERY_REFRESH' });
      }
    },
    [dispatch, filterFields, appliedFilterConfigurations, addSessionFilterField, setAndApplySessionFilterConfiguration],
  );

  /** What a pixel range along an axis of the plot selects, or null where it can't become a zoom. */
  const axisSelection = useCallback(
    (plotElement: Element, axis: 'x' | 'y', field: Field | undefined, startPx: number, endPx: number): ZoomSelection | null => {
      if (!field) return null;
      if (field.type === 'measure' && (valueAxisIsStacked || drawsBars?.(field))) return null;
      // The axis holds several measures, and no filter covers them all.
      if (isMeasureValuesField(field)) return null;

      const scaleFn = (plotElement as any).scale;
      if (!scaleFn) return null;
      const scale: ScaleDescriptor | undefined = scaleFn(axis);
      if (!scale || !scale.domain || !scale.range) return null;

      return brushSelection(field, scale, startPx, endPx);
    },
    [valueAxisIsStacked, drawsBars],
  );

  const handleBrushEnd = useCallback(
    (event: PlotBrushEvent) => {
      const { brush, plotElement, xField, yField, viewportColumn } = event;
      // Only the zoom gesture (Ctrl/Cmd+drag, plus Shift for all sheets)
      // creates filters here; measure gesture (Alt/Option+drag) is handled elsewhere.
      if (brush.gesture !== 'zoom') return;
      const field = brush.axis === 'x' ? xField : yField;
      const selection = axisSelection(plotElement, brush.axis, field, brush.startPx, brush.endPx);
      if (!field || !selection) return;

      // A table calculation's values exist only in the result: a filter would
      // compare them with the raw column, and change them by filtering before
      // the calc. Zoom the view instead (no filter, so Shift changes nothing).
      if (getWindowCalcSpec(field.windowCalc)) {
        if (viewportColumn && (selection.type === 'continuous' || selection.type === 'measure')) {
          onZoomViewport?.(viewportColumn, { min: selection.min, max: selection.max });
        }
        return;
      }

      const globalZoom = brush.global && canBeGlobal(selection) ? globalZoomFor(field, selection) : null;
      recordUndoPoint(globalZoom ? captureGlobalUndo([globalZoom.fieldId]) : undefined);

      // The brush re-queries this column's range; a pan/zoom viewport on it
      // would now point into the old data.
      onClearViewport?.([field.columnName, getResultColumnName(field)]);

      if (globalZoom) {
        writeGlobalZooms([globalZoom]);
      } else {
        writeSheetZoom(field, selection);
      }
    },
    [axisSelection, recordUndoPoint, captureGlobalUndo, onClearViewport, onZoomViewport, globalZoomFor, writeGlobalZooms, writeSheetZoom],
  );

  const handleRectangleEnd = useCallback(
    (event: PlotRectangleEvent) => {
      const { plotElement, xField, yField, viewportColumns, global } = event;
      const zooms = ([['x', xField, event.x], ['y', yField, event.y]] as const).flatMap(([axis, field, [startPx, endPx]]) => {
        const selection = axisSelection(plotElement, axis, field, startPx, endPx);
        return field && selection ? [{ field, selection, viewportColumn: viewportColumns[axis] }] : [];
      });
      if (zooms.length === 0) return;

      // A filter on the other axis would change the values of a table
      // calculation, and the rectangle would no longer frame what it was drawn
      // around: zoom the view of both axes instead (no filter, so Shift changes nothing).
      if (zooms.some(({ field }) => getWindowCalcSpec(field.windowCalc))) {
        for (const { selection, viewportColumn } of zooms) {
          const range = viewportRangeOf(selection);
          if (viewportColumn && range) onZoomViewport?.(viewportColumn, range);
        }
        return;
      }

      // The rectangle stays on this sheet as a whole when one of its sides can't be global.
      const globalZooms = global && zooms.every(({ selection }) => canBeGlobal(selection))
        ? zooms.map(({ field, selection }) => globalZoomFor(field, selection))
        : null;
      recordUndoPoint(globalZooms ? captureGlobalUndo(globalZooms.map((zoom) => zoom.fieldId)) : undefined);
      // The rectangle re-queries the ranges of these columns; a pan/zoom
      // viewport on them would now point into the old data.
      onClearViewport?.(zooms.flatMap(({ field }) => [field.columnName, getResultColumnName(field)]));
      if (globalZooms) {
        writeGlobalZooms(globalZooms);
      } else {
        applyZoomFilters(zooms, filterFields, appliedFilterConfigurations, dispatch);
      }
    },
    [axisSelection, recordUndoPoint, captureGlobalUndo, onClearViewport, onZoomViewport, globalZoomFor, writeGlobalZooms, filterFields, appliedFilterConfigurations, dispatch],
  );

  const handleMapRectangle = useCallback(
    ({ x, y, resolution, global }: MapRectangle) => {
      if (!mapFields) return;
      const [worldX0, worldY0, worldX1, worldY1] = MAP_WORLD_SPACE_BOUNDS;
      const [lonMin, latMin, lonMax, latMax] = roundedGeoBounds(
        [x?.min ?? worldX0, y?.min ?? worldY0, x?.max ?? worldX1, y?.max ?? worldY1], resolution,
      );
      // A binned column holds bin starts, and the map draws a bin at its centre.
      // A drag along a border selects one direction only.
      const range = (field: Field, min: number, max: number, binWidth: number | null | undefined) =>
        ({ field, selection: { type: 'continuous' as const, ...binStartsCentredIn(min, max, binWidth ?? null) } });
      const ranges = [
        ...(x ? [range(mapFields.lonField, lonMin, lonMax, mapFields.lonBinWidth)] : []),
        ...(y ? [range(mapFields.latField, latMin, latMax, mapFields.latBinWidth)] : []),
      ];
      if (ranges.length === 0) return;
      const globalZooms = global ? ranges.map(({ field, selection }) => globalZoomFor(field, selection)) : null;
      recordUndoPoint(globalZooms ? captureGlobalUndo(globalZooms.map((zoom) => zoom.fieldId)) : undefined);
      // The views of the cells point into the old data; the map fits the rows that are left.
      onClearViewport?.();
      if (globalZooms) {
        writeGlobalZooms(globalZooms);
      } else {
        applyZoomFilters(ranges, filterFields, appliedFilterConfigurations, dispatch);
      }
    },
    [mapFields, recordUndoPoint, captureGlobalUndo, onClearViewport, globalZoomFor, writeGlobalZooms, filterFields, appliedFilterConfigurations, dispatch],
  );

  const handleZoomOut = useCallback(() => {
    const sheetIds = zoomFilterIds(appliedFilterConfigurations);
    const globalIds = zoomFilterIds(sessionAppliedFilterConfigurations);
    if (sheetIds.length === 0 && globalIds.length === 0) return;

    recordUndoPoint(captureGlobalUndo(globalIds));

    for (const fieldId of sheetIds) {
      const cfg = appliedFilterConfigurations[fieldId];
      const selection = widenedSelection(cfg, filterMetadata[fieldId]);
      if (!selection) continue;
      if (selection.type === 'continuous') {
        updateExistingContinuousFilter(fieldId, cfg.columnName, selection.min, selection.max, dispatch, cfg.dateTimePart, cfg.dateTimeMode, cfg);
      } else if (selection.type === 'datetime') {
        updateExistingDateTimeFilter(fieldId, cfg.columnName, selection.startDate, selection.endDate, dispatch);
      } else if (selection.type === 'measure') {
        dispatch({
          type: 'SET_FILTER_CONFIGURATION',
          payload: { fieldId, config: buildZoomFilterConfig(fieldId, cfg.columnName, selection) },
        });
        dispatch({ type: 'APPLY_FILTERS' });
      } else {
        updateExistingDiscreteFilter(fieldId, cfg.columnName, selection.selectedValues, dispatch);
      }
    }

    let globalChanged = false;
    for (const fieldId of globalIds) {
      const cfg = sessionAppliedFilterConfigurations[fieldId];
      const selection = widenedSelection(cfg, sessionFilterMetadata[fieldId] ?? filterMetadata[fieldId]);
      if (!selection) continue;
      setAndApplySessionFilterConfiguration(
        fieldId,
        buildZoomFilterConfig(fieldId, cfg.columnName, selection, cfg.dateTimePart, cfg.dateTimeMode, cfg),
      );
      globalChanged = true;
    }
    // Sheet updates apply (and re-query) on their own; global ones do not.
    if (globalChanged) dispatch({ type: 'FORCE_QUERY_REFRESH' });
  }, [
    appliedFilterConfigurations,
    sessionAppliedFilterConfigurations,
    filterMetadata,
    sessionFilterMetadata,
    dispatch,
    recordUndoPoint,
    captureGlobalUndo,
    setAndApplySessionFilterConfiguration,
  ]);

  const handleZoomReset = useCallback(() => {
    const sheetIds = zoomFilterIds(appliedFilterConfigurations);
    const globalIds = zoomFilterIds(sessionAppliedFilterConfigurations);
    if (sheetIds.length === 0 && globalIds.length === 0) return;

    recordUndoPoint(captureGlobalUndo(globalIds));

    if (sheetIds.length > 0) {
      const remainingFields = filterFields.filter((f) => !sheetIds.includes(f.id));
      dispatch({ type: 'SET_FILTER_FIELDS', payload: remainingFields });
      for (const fieldId of sheetIds) {
        dispatch({ type: 'REMOVE_FILTER_CONFIGURATION', payload: fieldId });
      }
    }
    for (const fieldId of globalIds) {
      removeSessionFilterField(fieldId);
    }
    // Removing a sheet filter re-queries; removing a global one does not.
    if (globalIds.length > 0 && sheetIds.length === 0) dispatch({ type: 'FORCE_QUERY_REFRESH' });
  }, [
    appliedFilterConfigurations,
    sessionAppliedFilterConfigurations,
    filterFields,
    dispatch,
    recordUndoPoint,
    captureGlobalUndo,
    removeSessionFilterField,
  ]);

  const hasActiveZoomFilters = useMemo(
    () =>
      Object.values(appliedFilterConfigurations).some((cfg) => cfg.isZoomFilter) ||
      Object.values(sessionAppliedFilterConfigurations).some((cfg) => cfg.isZoomFilter),
    [appliedFilterConfigurations, sessionAppliedFilterConfigurations],
  );

  return {
    handleBrushEnd,
    handleRectangleEnd,
    handleMapRectangle,
    handleZoomOut,
    handleZoomReset,
    hasActiveZoomFilters,
  };
}
