// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * `table-refactor` chart type generator.
 *
 * Builds a Tableau-style table directly as a `GridResultModel` (without going
 * through the legacy `PlotResult` pipeline).
 *
 * Cell content (symbols and text coexist in the same cell):
 * - Text — stacked rows of formatted text, sourced from `labelFields` (Tableau's
 *   Label/Text shelf), in shelf order, while the sheet's "Show labels" is on.
 * - Symbols — deduped symbol marks (Tableau "Marks" card). Mixed values within
 *   a cell produce a preview stack (see `discreteGridSymbolLayout`). Symbols are
 *   emitted when Size or Shape holds a field (they have no meaning for text),
 *   or when the table shows no text (see `shouldRenderSymbols`).
 * - Color goes to the symbols when the table draws them, else to the text.
 * - Fill — the Background field colours the cell (a pane, as in a facet grid).
 * A populated (rowTuple, colTuple) cell may therefore carry symbols, text, or
 * both; a cell with neither is emitted as an empty cell.
 *
 * Headers come from the discrete dimensions on the Y/X axes, in declaration
 * order.
 *
 * Pagination (PR 8): when `tablePageSize` is supplied via the generation
 * context, the generator pages over the *distinct row-tuples* (i.e. the rows
 * of the rendered table, not over data rows). The current page is given by
 * `tablePage` (0-based). The full data set is still buffered locally in this
 * frontend-side implementation; a future PR can swap the data fetch for true
 * server-side LIMIT/OFFSET. The page metadata is exposed via
 * `GridResultModel.pagination` so the pager UI can drive itself off of it.
 */

import { getAggregationSpec } from '../../aggregations';
import { CategoryOrders, ColorChannel, Field, TooltipField } from '../../types';
import { FacetBackgroundInfo } from '../types';
import {
  GridCellModel,
  GridHeaderAxis,
  GridHeaders,
  GridLayoutModel,
  GridResultModel,
  GridTrackSize,
  MarkSymbolSpec,
  MeasureBand,
  MeasureBands,
  TableGridCellContent,
  TextGridCellRow,
} from '../gridModel';
import { buildFacetSpace } from '../faceting/facetSpace';
import { getFieldColumnName } from '../helpers/fields';
import { getFieldDisplayName, getResultColumnName } from '../../utils/fieldUtils';
import {
  DEFAULT_CHART_COLOR,
  MIN_NON_PLOT_GRID_ROW_PX,
  TABLE_DEFAULT_CELL_WIDTH_PX,
  TABLE_MAX_AUTO_CELL_WIDTH_PX,
  TABLE_MIN_CELL_HEIGHT_PX,
  TABLE_MIN_CELL_WIDTH_PX,
} from '../../config/chartLayoutConfig';
import {
  deriveShapeScaleInfo,
  getSymbolForValue,
  isManualShapeOption,
  MANUAL_NO_SHAPE,
  ShapeScaleInfo,
} from '../utils/shapeUtils';
import { deriveColorScaleInfo, ColorScaleInfo, resolveColorForRow, toNumeric } from '../utils/colorSchemeUtils';
import { backgroundSchemeIdFor, buildBackgroundColorMap, hexToRgba } from '../utils/facetBackgroundUtils';
import { createSizeScale, SizeScale } from '../utils/sizeUtils';
import { formatTooltipValue, tooltipLabel } from '../utils/tooltipUtils';
import { getWindowCalcSpec } from '../../utils/windowCalcUtils';

export interface TableGridInput {
  xFields: Field[];
  yFields: Field[];
  rows: any[];
  color?: ColorChannel;
  sizeField?: Field;
  sizeRange?: [number, number];
  manualSize?: number;
  shapeField?: Field;
  manualShape?: string;
  labelFields?: Field[];
  /** The sheet's "Show labels". Off: the text is hidden and the cells show symbols. Absent: on. */
  labelsEnabled?: boolean;
  /** The Background field and its look: fills the cells. */
  background?: { field: Field; scheme?: string; opacity?: number };
  /** Fields of the Tooltip shelf: listed in the cell tooltips only. */
  tooltipFields?: Field[];
  /** Font size (px) for cell text, driven by the Labels font-size slider. */
  labelFontSize?: number;
  fieldAliasLookup?: Record<string, string>;
  tablePage?: number;
  tablePageSize?: number;
  categoryOrders?: CategoryOrders;
}

/** Default symbol used when no shape encoding resolves to a specific shape. */
const DEFAULT_SYMBOL = 'circle';

const DEFAULT_COLOR_CHANNEL: ColorChannel = {
  field: null,
  scheme: '',
  bias: 0,
  reversed: false,
  manual: '',
};

/**
 * Default mark area for table-refactor symbol cells when no size encoding is
 * available (no `sizeField`, no `manualSize`).
 * `MarkCell` interprets `size` as Plot-style symbol area (π · r²).
 * The chosen value renders ~16 viewBox units across (a roughly 16% wide
 * symbol inside a 100×100 cell viewBox).
 */
const DEFAULT_MARK_AREA = 200;

/**
 * Default symbol radius (in pixels) when the manual-size slider is not set.
 * Picked so that `π · DEFAULT_SYMBOL_RADIUS²` ≈ `DEFAULT_MARK_AREA`, i.e. the
 * "no size encoding" visual matches the previous hard-coded default.
 */
const DEFAULT_SYMBOL_RADIUS = 8;

/**
 * Convert a notional radius (the unit the size shelf works in — same as the
 * scatter plot's `r` value) into Plot-style symbol area expected by
 * `MarkSymbolSpec.size`.
 */
function radiusToSymbolArea(radius: number): number {
  if (!Number.isFinite(radius) || radius <= 0) return DEFAULT_MARK_AREA;
  return Math.PI * radius * radius;
}

/** Whether the cells show text: a field is on Label and the sheet's labels are not switched off. */
export function showsText(input: Pick<TableGridInput, 'labelFields' | 'labelsEnabled'>): boolean {
  return (input.labelFields ?? []).length > 0 && input.labelsEnabled !== false;
}

/**
 * Whether populated cells should carry a symbol mark.
 *
 * Symbols render when Size or Shape holds a field: both say something about a
 * symbol only. Without them a table that shows no text (no Label field, or
 * labels switched off) renders a presence dot, and a table with text renders
 * the text alone. A Color field does not ask for a symbol: it colours the
 * symbols if there are any, else the text.
 *
 * `manualSize`/`manualShape` are intentionally *not* treated as explicit
 * encodings: they are always populated with chart-type defaults upstream, so
 * they carry no signal about user intent.
 */
export function shouldRenderSymbols(
  input: Pick<TableGridInput, 'labelFields' | 'labelsEnabled' | 'shapeField' | 'sizeField'>,
): boolean {
  if (input.shapeField || input.sizeField) return true;
  return !showsText(input);
}

interface SymbolFingerprint {
  symbol: string;
  color: string;
  /** Per-row size in notional radius units (same as scatter's `r`). */
  radius: number;
}

function fingerprint(spec: SymbolFingerprint): string {
  return `${spec.symbol}\x1f${spec.color}`;
}

// Discrete measures behave like discrete dimensions here: their aggregated
// value becomes the header label instead of a continuous "Measure Values" band.
function discreteHeaderFields(fields: Field[]): Field[] {
  return fields.filter((f) => f.flavour === 'discrete');
}

function buildHeaderAxis(
  fields: Field[],
  tuples: any[][],
  fieldAliasLookup?: Record<string, string>,
): GridHeaderAxis | undefined {
  if (fields.length === 0 || tuples.length === 0) return undefined;

  const levels = fields.map((field, levelIdx) => {
    const seen = new Set<any>();
    const orderedValues: any[] = [];
    for (const tuple of tuples) {
      const value = tuple[levelIdx];
      const key = value instanceof Date ? value.getTime() : value;
      if (!seen.has(key)) {
        seen.add(key);
        orderedValues.push(value);
      }
    }
    return {
      fieldLabel: getFieldDisplayName(field, fieldAliasLookup),
      field,
      values: orderedValues,
    };
  });

  return {
    levels,
    baseSpan: 1,
    orderedValueTuples: tuples.map((t) => [...t]),
  };
}

function buildSymbolForRow(
  row: any,
  input: TableGridInput,
  colorChannel: ColorChannel,
  shapeScale: ShapeScaleInfo | null,
  colorScale: ColorScaleInfo | null,
  sizeScale: SizeScale,
): SymbolFingerprint {
  // Symbol resolution
  let symbol: string = DEFAULT_SYMBOL;
  if (input.shapeField && shapeScale) {
    const shapeColumn = getFieldColumnName(input.shapeField);
    symbol = getSymbolForValue(row?.[shapeColumn], shapeScale);
  } else if (input.manualShape && isManualShapeOption(input.manualShape) && input.manualShape !== MANUAL_NO_SHAPE) {
    symbol = input.manualShape;
  }

  // Color resolution. Delegates to the shared `resolveColorForRow` helper so
  // categorical and continuous (e.g. measure on color shelf) scales behave
  // identically to other chart types — symbol cells were previously only
  // honouring categorical scales.
  const fallbackColor = colorChannel.manual || DEFAULT_CHART_COLOR;
  const color = resolveColorForRow(row, colorScale, colorChannel.field ?? undefined, fallbackColor);

  // Size resolution. `sizeScale.getSizeForValue` returns a notional radius
  // (consistent with scatter / `r`). When no `sizeField` is set the scale
  // returns the manual radius for every value.
  let radius = DEFAULT_SYMBOL_RADIUS;
  if (input.sizeField) {
    const sizeColumn = getFieldColumnName(input.sizeField);
    const raw = sizeScale.getSizeForValue(row?.[sizeColumn]);
    if (Number.isFinite(raw) && raw > 0) radius = raw;
  } else if (Number.isFinite(input.manualSize as number) && (input.manualSize as number) > 0) {
    radius = input.manualSize as number;
  }

  return { symbol, color, radius };
}

/**
 * De-duplicate symbol specs by (symbol, color) fingerprint. When multiple rows
 * in the same cell share a fingerprint but differ in encoded size, take the
 * largest — visually clearer than averaging and keeps the dominant value
 * visible. The dedup-by-fingerprint matches PR 6 / 7 semantics so that color
 * and shape variation continues to drive separate mark stacks.
 */
function aggregateSymbols(specs: SymbolFingerprint[]): MarkSymbolSpec[] {
  const seen = new Map<string, MarkSymbolSpec & { _radius: number }>();
  for (const spec of specs) {
    const key = fingerprint(spec);
    const prev = seen.get(key);
    if (!prev) {
      seen.set(key, {
        symbol: spec.symbol,
        color: spec.color,
        size: radiusToSymbolArea(spec.radius),
        _radius: spec.radius,
      });
    } else if (spec.radius > prev._radius) {
      prev.size = radiusToSymbolArea(spec.radius);
      prev._radius = spec.radius;
    }
  }
  return Array.from(seen.values()).map(({ _radius, ...rest }) => rest);
}

function buildEmptyCell(rowIdx: number, colIdx: number): GridCellModel {
  return {
    id: `table-cell-${rowIdx}-${colIdx}`,
    position: { row: rowIdx, col: colIdx },
    content: { kind: 'empty' },
  };
}

/**
 * Build a populated table cell carrying symbols and/or text. Falls back to an
 * empty cell when neither is present, so downstream renderers can skip drawing.
 */
function buildTableCell(
  rowIdx: number,
  colIdx: number,
  symbols: MarkSymbolSpec[],
  rows: TextGridCellRow[],
  fontSize?: number,
  tooltipFields: TooltipField[] = [],
  fill?: FacetBackgroundInfo,
): GridCellModel {
  // A cell with nothing but a fill still shows what its rows are.
  if (symbols.length === 0 && rows.length === 0 && !fill?.backgroundColor) {
    return buildEmptyCell(rowIdx, colIdx);
  }
  const content: TableGridCellContent = {
    kind: 'table-cell',
    symbols,
    rows,
    ...(fontSize !== undefined ? { fontSize } : {}),
    ...(tooltipFields.length > 0 ? { tooltipFields } : {}),
    ...(fill ? { facetBackground: fill } : {}),
  };
  return {
    id: `table-cell-${rowIdx}-${colIdx}`,
    position: { row: rowIdx, col: colIdx },
    content,
  };
}

interface TextRowSource {
  source: 'label' | 'measure';
  /** Result-set column carrying the per-row value. */
  column: string;
  /** Display label (alias-aware). */
  label: string;
  /** Originating field, used for value-type-aware formatting (e.g. datetimes). */
  field: Field;
}

function normalizeLabelFieldForResultColumn(field: Field): Field {
  if (field.type !== 'measure' || field.aggregation) return field;
  return {
    ...field,
    aggregation: field.flavour === 'continuous' ? 'sum' : 'count',
  };
}

/**
 * Collect the ordered list of fields contributing per-cell text rows.
 * Text mode is driven solely by `labelFields` (Tableau "Label" / "Text" shelf).
 * Duplicates by result-column are de-duped so the same label only renders once.
 */
function collectTextRowSources(input: TableGridInput): TextRowSource[] {
  const seen = new Set<string>();
  const result: TextRowSource[] = [];

  for (const field of input.labelFields ?? []) {
    const column = getFieldColumnName(normalizeLabelFieldForResultColumn(field));
    if (seen.has(column)) continue;
    seen.add(column);
    result.push({
      source: field.type === 'measure' ? 'measure' : 'label',
      column,
      label: getFieldDisplayName(field, input.fieldAliasLookup),
      field,
    });
  }

  return result;
}

/**
 * Build the list of text rows for a single cell from one (already aggregated)
 * data row. Skips sources whose value is missing — the backend may omit them
 * when the cell is empty for that source.
 */
function buildTextRowsFromRow(row: any, sources: TextRowSource[], color?: string): TextGridCellRow[] {
  const rows: TextGridCellRow[] = [];
  for (const src of sources) {
    const raw = row?.[src.column];
    if (raw === undefined || raw === null) continue;
    rows.push({
      source: src.source,
      label: src.label,
      value: formatTooltipValue(raw, src.field),
      ...(color ? { color } : {}),
      ...(src.field.labelBold ? { bold: true } : {}),
      ...(src.field.labelItalic ? { italic: true } : {}),
    });
  }
  return rows;
}

/**
 * The text rows of a cell. `colorOf` gives the text colour of a data row: the
 * rows of a cell that differ in the Color field keep their values apart, each
 * in its colour.
 */
function buildTextRowsFromBucket(
  bucket: any[],
  sources: TextRowSource[],
  colorOf?: (row: any) => string | undefined,
): TextGridCellRow[] {
  const rows: TextGridCellRow[] = [];
  const seen = new Set<string>();
  for (const row of bucket) {
    for (const textRow of buildTextRowsFromRow(row, sources, colorOf?.(row))) {
      const key = `${textRow.source}\x1f${textRow.label}\x1f${textRow.value}\x1f${textRow.color ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(textRow);
    }
  }
  return rows;
}

interface TooltipSource {
  field: Field;
  /** Result-set column carrying the value. */
  column: string;
  label: string;
}

/**
 * The fields a cell tooltip lists, in order: row headers, column headers, the
 * text rows of the cell, then Color, Size, Shape, Background and the Tooltip
 * shelf. A column is listed once, at its first place.
 */
function collectTooltipSources(
  facetCtx: FacetSpaceContext,
  input: TableGridInput,
  textSources: TextRowSource[],
): TooltipSource[] {
  const sources: TooltipSource[] = [];
  const seen = new Set<string>();
  const add = (field: Field | null | undefined, column: string) => {
    if (!field || seen.has(column)) return;
    seen.add(column);
    sources.push({ field, column, label: tooltipLabel(field, input.fieldAliasLookup) });
  };

  for (const field of [...facetCtx.yHeaderFields, ...facetCtx.xHeaderFields]) {
    add(field, getFieldColumnName(field));
  }
  for (const src of textSources) {
    add(normalizeLabelFieldForResultColumn(src.field), src.column);
  }
  for (const field of [input.color?.field, input.sizeField, input.shapeField, input.background?.field]) {
    if (field) add(field, getFieldColumnName(field));
  }
  for (const field of input.tooltipFields ?? []) {
    add(field, getResultColumnName(field));
  }
  return sources;
}

function distinctValueKey(value: any): string {
  return value instanceof Date ? `D:${value.getTime()}` : `${typeof value}:${String(value)}`;
}

/**
 * Tooltip fields of one cell. A field with several values in the cell (the
 * rows of a cell differ in it) shows the first and counts the others.
 */
function buildTooltipFields(bucket: any[], sources: TooltipSource[]): TooltipField[] {
  const fields: TooltipField[] = [];
  for (const src of sources) {
    const distinct = new Map<string, any>();
    for (const row of bucket) {
      const value = row?.[src.column];
      // A column the result does not carry: nothing to say about it.
      if (value === undefined) continue;
      const key = distinctValueKey(value);
      if (!distinct.has(key)) distinct.set(key, value);
    }
    if (distinct.size === 0) continue;
    const value = distinct.values().next().value;
    fields.push({
      label: src.label,
      value,
      formattedValue: formatTooltipValue(value, src.field),
      sourceField: src.field,
      rawValue: value,
      ...(distinct.size > 1 ? { extraCount: distinct.size - 1 } : {}),
    });
  }
  return fields;
}

/** The text of `.tableCellText` (ChartGrid.module.css): its default size, line height, row gap, and the cell's padding and border. */
const CELL_TEXT_DEFAULT_FONT_PX = 12;
const CELL_TEXT_LINE_HEIGHT = 1.15;
const CELL_TEXT_ROW_GAP_PX = 2;
const CELL_VERTICAL_CHROME_PX = 5;

/**
 * Height of each table row: the compact default, or what the most text rows of
 * one of its cells need. A cell stacks one row per Label field, and several of
 * each when its data rows differ (e.g. in the Color field).
 */
function rowHeights(cells: GridCellModel[], rows: number, fontSize: number | undefined): number[] {
  const lines = new Array<number>(rows).fill(0);
  for (const cell of cells) {
    if (cell.content.kind !== 'table-cell') continue;
    lines[cell.position.row] = Math.max(lines[cell.position.row] ?? 0, cell.content.rows.length);
  }
  const font = fontSize ?? CELL_TEXT_DEFAULT_FONT_PX;
  return lines.map((count) => Math.max(
    MIN_NON_PLOT_GRID_ROW_PX,
    Math.ceil(count * font * CELL_TEXT_LINE_HEIGHT + Math.max(0, count - 1) * CELL_TEXT_ROW_GAP_PX + CELL_VERTICAL_CHROME_PX),
  ));
}

/**
 * Width of text without measuring it (the generator has no DOM): numbers are
 * written with equally wide digits, which are wide in the app's font; other
 * text averages narrower. Rather a little too wide than cut.
 */
const DIGIT_WIDTH_EM = 0.7;
const CHAR_WIDTH_EM = 0.62;
const BOLD_WIDTH_FACTOR = 1.08;
/** Horizontal padding and border of a cell, and of a header value (ChartGrid.module.css). */
const CELL_HORIZONTAL_CHROME_PX = 10;
/** Font size of the header values above the columns unless the user has changed it. */
const HEADER_VALUE_FONT_PX = 10;

function textWidthPx(text: string, fontSize: number, numeric: boolean, bold = false): number {
  return text.length * fontSize * (numeric ? DIGIT_WIDTH_EM : CHAR_WIDTH_EM) * (bold ? BOLD_WIDTH_FACTOR : 1);
}

/**
 * Width of each table column: what its widest text and its header value need,
 * between the default width and the widest a column gets by itself. The table
 * is then as wide as its content, not as its area.
 */
function columnWidths(
  cells: GridCellModel[],
  cols: number,
  fontSize: number | undefined,
  headerValueLabels: string[] = [],
): number[] {
  const needed = new Array<number>(cols).fill(0);
  headerValueLabels.slice(0, cols).forEach((label, col) => {
    needed[col] = textWidthPx(label, HEADER_VALUE_FONT_PX, false);
  });
  const font = fontSize ?? CELL_TEXT_DEFAULT_FONT_PX;
  for (const cell of cells) {
    if (cell.content.kind !== 'table-cell') continue;
    for (const row of cell.content.rows) {
      const width = textWidthPx(row.value, font, row.source === 'measure', row.bold);
      if (width > (needed[cell.position.col] ?? 0)) needed[cell.position.col] = width;
    }
  }
  return needed.map((width) => Math.min(
    TABLE_MAX_AUTO_CELL_WIDTH_PX,
    Math.max(TABLE_DEFAULT_CELL_WIDTH_PX, Math.ceil(width + CELL_HORIZONTAL_CHROME_PX)),
  ));
}

function buildLayout(
  rows: number,
  cols: number,
  cells: GridCellModel[] = [],
  fontSize?: number,
  headerValueLabels: string[] = [],
): GridLayoutModel {
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  // Compact cells (Tableau-style table density), sized by their content.
  const columnSizes: GridTrackSize[] = columnWidths(cells, safeCols, fontSize, headerValueLabels);
  const rowSizes: GridTrackSize[] = rowHeights(cells, safeRows, fontSize);
  // Table-specific resize floor: allow much denser cells than the generic facet
  // grid (which falls back to MIN_CELL_WIDTH_PX / MIN_CELL_HEIGHT_PX).
  const minColumnSizes: number[] = Array.from({ length: safeCols }, () => TABLE_MIN_CELL_WIDTH_PX);
  const minRowSizes: number[] = Array.from({ length: safeRows }, () => TABLE_MIN_CELL_HEIGHT_PX);
  return {
    type: 'grid',
    columns: safeCols,
    rows: safeRows,
    columnSizes,
    rowSizes,
    minColumnSizes,
    minRowSizes,
    contentSized: true,
  };
}

function tupleKeyFromValues(values: any[]): string {
  return values
    .map((v) => (v instanceof Date ? `D:${v.getTime()}` : String(v)))
    .join('\x1e');
}

function bucketKey(rowTupleKey: string, colTupleKey: string): string {
  return `${rowTupleKey}\x1f${colTupleKey}`;
}

/**
 * Bucket data rows by (rowTuple, colTuple). Rows whose tuple values are
 * `undefined` (missing column) are skipped — they cannot map to a cell.
 */
function bucketRowsByCellTuple<T>(
  data: any[],
  yHeaderFields: Field[],
  xHeaderFields: Field[],
  project: (row: any) => T,
): Map<string, T[]> {
  const buckets = new Map<string, T[]>();
  for (const row of data) {
    const rowTupleParts: string[] = [];
    let rowSkip = false;
    for (let i = 0; i < yHeaderFields.length; i++) {
      const col = getFieldColumnName(yHeaderFields[i]);
      const v = row?.[col];
      if (v === undefined) {
        rowSkip = true;
        break;
      }
      rowTupleParts.push(v instanceof Date ? `D:${v.getTime()}` : String(v));
    }
    if (rowSkip) continue;

    const colTupleParts: string[] = [];
    let colSkip = false;
    for (let j = 0; j < xHeaderFields.length; j++) {
      const col = getFieldColumnName(xHeaderFields[j]);
      const v = row?.[col];
      if (v === undefined) {
        colSkip = true;
        break;
      }
      colTupleParts.push(v instanceof Date ? `D:${v.getTime()}` : String(v));
    }
    if (colSkip) continue;

    const key = bucketKey(rowTupleParts.join('\x1e'), colTupleParts.join('\x1e'));
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
    }
    bucket.push(project(row));
  }
  return buckets;
}

interface FacetSpaceContext {
  rowTuples: any[][];
  colTuples: any[][];
  xHeaderFields: Field[];
  yHeaderFields: Field[];
}

function buildFacetSpaceContext(input: TableGridInput): FacetSpaceContext {
  const xHeaderFields = discreteHeaderFields(input.xFields);
  const yHeaderFields = discreteHeaderFields(input.yFields);
  const data = Array.isArray(input.rows) ? input.rows : [];
  const facetSpace = buildFacetSpace(data, yHeaderFields, xHeaderFields, input.categoryOrders);
  return {
    xHeaderFields,
    yHeaderFields,
    rowTuples: facetSpace.safeRowCombos,
    colTuples: facetSpace.safeColCombos,
  };
}

interface MeasureBandSource {
  field: Field;
  /** Result-set column carrying the aggregated value (e.g. `SUM(sales)`). */
  column: string;
  /** Display label (alias-aware) used as the band header. */
  label: string;
}

/**
 * Axis measures contributing value bands, in shelf order. A measure missing an
 * explicit aggregation is normalized to the same default the query planner
 * applies (`sum` for continuous, `count` for discrete) so the result column
 * name matches the aggregated query output.
 */
function collectMeasureBandSources(
  fields: Field[],
  fieldAliasLookup?: Record<string, string>,
): MeasureBandSource[] {
  return fields
    .filter((field) => field.type === 'measure' && field.flavour === 'continuous')
    .map((field) => ({
      field,
      column: getFieldColumnName(normalizeLabelFieldForResultColumn(field)),
      label: getFieldDisplayName(field, fieldAliasLookup),
    }));
}

/**
 * Bucket data rows by a single axis's header (dimension) tuple. Rows missing a
 * header column are skipped. With no header fields every row falls into a
 * single bucket (keyed by the empty tuple) — the band carries one value.
 */
function bucketRowsBySingleAxis(data: any[], headerFields: Field[]): Map<string, any[]> {
  const buckets = new Map<string, any[]>();
  for (const row of data) {
    const parts: string[] = [];
    let skip = false;
    for (const field of headerFields) {
      const value = row?.[getFieldColumnName(field)];
      if (value === undefined) {
        skip = true;
        break;
      }
      parts.push(value instanceof Date ? `D:${value.getTime()}` : String(value));
    }
    if (skip) continue;
    const key = parts.join('\x1e');
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
    }
    bucket.push(row);
  }
  return buckets;
}

function toFiniteNumber(value: any): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Resolve one band cell value for a leaf from its bucket of (already aggregated)
 * body-grain rows.
 *
 * - A single matching row is already at the band grain → shown verbatim
 *   (correct for every aggregation, including AVG / COUNT_DISTINCT).
 * - Multiple rows must be rolled up to the band grain. Only aggregations the
 *   registry marks as exactly roll-uppable (SUM/COUNT/MIN/MAX) qualify; the
 *   rest (AVG/COUNT_DISTINCT/…) cannot be derived from the finer grain and
 *   render blank until a dedicated band-grain query supplies them.
 */
function resolveBandValue(field: Field, bucket: any[], column: string): string {
  const raws = bucket
    .map((row) => row?.[column])
    .filter((value) => value !== undefined && value !== null);
  if (raws.length === 0) return '';
  if (raws.length === 1) return formatTooltipValue(raws[0], field);

  const aggregation = (field.aggregation
    || (field.flavour === 'continuous' ? 'sum' : 'count')) as string;
  // Only an exact roll-up may be shown: an approximation (mean of means, summed
  // distinct counts, summed ranks) would read as a real band total.
  if (getWindowCalcSpec(field.windowCalc)?.noRollup) return '';
  const rollup = getAggregationSpec(aggregation)?.rollup;
  if (!rollup?.exact) return '';

  const nums = raws.map(toFiniteNumber).filter((n): n is number => n !== null);
  if (nums.length === 0) return '';
  return formatTooltipValue(rollup.combine(nums), field);
}

/**
 * Build the axis-measure value bands (Tableau "Measure Values"). Y-axis
 * measures become value columns aligned to body rows; X-axis measures become
 * value rows aligned to body columns. Each band value is aggregated at its own
 * axis grain (independent of the other axis) per the table view model.
 */
function buildMeasureBands(
  facetCtx: FacetSpaceContext,
  input: TableGridInput,
): MeasureBands | undefined {
  const ySources = collectMeasureBandSources(input.yFields, input.fieldAliasLookup);
  const xSources = collectMeasureBandSources(input.xFields, input.fieldAliasLookup);
  if (ySources.length === 0 && xSources.length === 0) return undefined;

  const data = Array.isArray(input.rows) ? input.rows : [];
  const yBuckets = bucketRowsBySingleAxis(data, facetCtx.yHeaderFields);
  const xBuckets = bucketRowsBySingleAxis(data, facetCtx.xHeaderFields);

  const rows: MeasureBand[] = ySources.map((src) => ({
    column: src.column,
    label: src.label,
    values: facetCtx.rowTuples.map((tuple) =>
      resolveBandValue(src.field, yBuckets.get(tupleKeyFromValues(tuple)) ?? [], src.column)),
  }));
  const cols: MeasureBand[] = xSources.map((src) => ({
    column: src.column,
    label: src.label,
    values: facetCtx.colTuples.map((tuple) =>
      resolveBandValue(src.field, xBuckets.get(tupleKeyFromValues(tuple)) ?? [], src.column)),
  }));

  return { rows, cols };
}

function buildHeadersForFacetSpace(
  facetCtx: FacetSpaceContext,
  input: TableGridInput,
): GridHeaders | undefined {
  const rowsAxis = buildHeaderAxis(
    facetCtx.yHeaderFields,
    facetCtx.rowTuples.filter((t: any[]) => t.length > 0),
    input.fieldAliasLookup,
  );
  const colsAxis = buildHeaderAxis(
    facetCtx.xHeaderFields,
    facetCtx.colTuples.filter((t: any[]) => t.length > 0),
    input.fieldAliasLookup,
  );
  if (!rowsAxis && !colsAxis) return undefined;
  return { rows: rowsAxis, cols: colsAxis };
}

/**
 * Per-cell symbol resolver, prepared once over the full dataset so symbol
 * radii/colors/shapes are comparable across the whole table. Returns `null`
 * when the table should not render symbols at all (see `shouldRenderSymbols`).
 */
function createSymbolResolver(
  input: TableGridInput,
  data: any[],
): ((bucket: any[]) => MarkSymbolSpec[]) | null {
  if (!shouldRenderSymbols(input)) return null;

  const color = input.color ?? DEFAULT_COLOR_CHANNEL;
  const colorScale = color.field ? deriveColorScaleInfo(data, color) : null;
  const shapeScale = input.shapeField && input.shapeField.flavour === 'discrete'
    ? deriveShapeScaleInfo(data, input.shapeField)
    : null;
  const manualRadius =
    Number.isFinite(input.manualSize as number) && (input.manualSize as number) > 0
      ? (input.manualSize as number)
      : DEFAULT_SYMBOL_RADIUS;
  const sizeScale = createSizeScale(
    data,
    input.sizeField ?? null,
    input.sizeRange ?? [manualRadius, manualRadius],
    manualRadius,
  );

  return (bucket: any[]) =>
    aggregateSymbols(
      bucket.map((row) => buildSymbolForRow(row, input, color, shapeScale, colorScale, sizeScale)),
    );
}

/** A cell whose rows hold values of a field that cannot be combined into one. */
const MIXED = Symbol('mixed');

/**
 * The value of a measure for one cell, from the values of the cell's data rows.
 *
 * A cell has several rows when another field splits it (a dimension on Color,
 * Shape, Label or Tooltip is grouped by). The parts are combined where that is
 * exact: a sum or count adds up, a minimum or maximum is that of the parts. An
 * average, median or distinct count of the whole cannot be had from the parts,
 * nor can a table calculation: such a cell is `MIXED`.
 *
 * @returns the value, `undefined` for a cell without one, or `MIXED`.
 */
function cellMeasureValue(field: Field, values: any[]): any {
  const present = values.filter((value) => value !== undefined && value !== null);
  if (present.length === 0) return undefined;
  if (present.length === 1) return present[0];

  if (getWindowCalcSpec(field.windowCalc)?.noRollup) return MIXED;
  const aggregation = (field.aggregation || (field.flavour === 'continuous' ? 'sum' : 'count')) as string;
  const rollup = getAggregationSpec(aggregation)?.rollup;
  if (!rollup?.exact) return MIXED;

  const numbers = present.map((value) => (typeof value === 'bigint' ? Number(value) : toNumeric(value)));
  if (numbers.some((n) => n === null)) return MIXED;
  const combined = rollup.combine(numbers as number[]);
  // The earliest or latest of dates is a date.
  return present.every((value) => value instanceof Date) ? new Date(combined) : combined;
}

/**
 * A measure on Background at the grain of the table's cells: one row per cell
 * with a value, holding it in the field's result column. Cells of all pages.
 *
 * The query's rows are finer than the cells when another field splits them, so
 * the range of the gradient, and with it the legend, has to be taken from
 * these rows and not from the query's (see `cellMeasureValue`).
 */
export function backgroundCellRows(rows: any[], xFields: Field[], yFields: Field[], field: Field): any[] {
  const column = getFieldColumnName(field);
  // `deriveColorScaleInfo` reads the result column, which is the same unless the measure has no aggregation yet.
  const columns = Array.from(new Set([column, getResultColumnName(field)]));
  const buckets = bucketRowsByCellTuple<any>(
    Array.isArray(rows) ? rows : [],
    discreteHeaderFields(yFields),
    discreteHeaderFields(xFields),
    (row) => row?.[column],
  );
  const cellRows: any[] = [];
  buckets.forEach((values) => {
    const value = cellMeasureValue(field, values);
    if (value === undefined || value === MIXED) return;
    cellRows.push(Object.fromEntries(columns.map((name) => [name, value])));
  });
  return cellRows;
}

/**
 * Per-cell fill from the Background field, prepared once over the full dataset
 * so a value has the same colour on every page. A discrete field gives the
 * colours of the Background legend; a cell whose rows differ in it has no
 * single colour and stays unfilled. A measure gives a gradient over the range
 * of the cells' values (`backgroundCellRows`); a cell whose value cannot be
 * had from its rows stays unfilled.
 */
function createFillResolver(
  input: TableGridInput,
  data: any[],
): ((bucket: any[]) => FacetBackgroundInfo | undefined) | null {
  const field = input.background?.field;
  if (!field) return null;
  const opacity = input.background?.opacity ?? 0.12;
  const schemeId = backgroundSchemeIdFor(field, input.background?.scheme);
  const column = getFieldColumnName(field);
  const filled = (hex: string | undefined): FacetBackgroundInfo | undefined =>
    (hex ? { backgroundColor: hexToRgba(hex, opacity), isMixed: false } : undefined);
  const unfilled: FacetBackgroundInfo = { backgroundColor: null, isMixed: true };

  if (field.flavour === 'continuous') {
    const scale = deriveColorScaleInfo(
      backgroundCellRows(data, input.xFields, input.yFields, field),
      { field, scheme: schemeId, bias: 0, reversed: false, manual: '' },
    );
    const scaleColumn = getResultColumnName(field);
    return (bucket) => {
      const value = cellMeasureValue(field, bucket.map((row) => row?.[column]));
      if (value === undefined) return undefined;
      if (value === MIXED) return unfilled;
      return filled(resolveColorForRow({ [scaleColumn]: value }, scale, field, '') || undefined);
    };
  }

  const colorMap = buildBackgroundColorMap(data, field, schemeId);
  return (bucket) => {
    const distinct = new Map<string, any>();
    for (const row of bucket) {
      const value = row?.[column];
      if (value !== undefined && !distinct.has(distinctValueKey(value))) distinct.set(distinctValueKey(value), value);
    }
    if (distinct.size === 0) return undefined;
    if (distinct.size > 1) return unfilled;
    return filled(colorMap.get(String(distinct.values().next().value)));
  };
}

/**
 * Colour of a data row's text, from the Color field. Only while the table
 * draws no symbols: with symbols the colour is theirs.
 */
function createTextColorResolver(
  input: TableGridInput,
  data: any[],
): ((row: any) => string | undefined) | undefined {
  const color = input.color;
  if (!color?.field || shouldRenderSymbols(input)) return undefined;
  const scale = deriveColorScaleInfo(data, color);
  const field = color.field;
  return (row) => resolveColorForRow(row, scale, field, '') || undefined;
}

/**
 * Build the cell list. Every (rowTuple, colTuple) bucket of data rows is
 * resolved into a combined cell carrying both symbols (when the table renders
 * symbols) and text rows (one per label source). A bucket that yields neither
 * — or has no matching rows at all — becomes an empty cell.
 *
 * The query is planned as aggregated, but label dimensions can still produce
 * multiple rows per X/Y cell, so every bucket row is considered and duplicate
 * rendered text rows are collapsed.
 */
function buildCells(
  facetCtx: FacetSpaceContext,
  input: TableGridInput,
): GridCellModel[] {
  const data = Array.isArray(input.rows) ? input.rows : [];
  const resolveSymbols = createSymbolResolver(input, data);
  const sources = showsText(input) ? collectTextRowSources(input) : [];
  const textColorOf = createTextColorResolver(input, data);
  const resolveFill = createFillResolver(input, data);
  // The tooltip names the Label fields also while their text is switched off.
  const tooltipSources = collectTooltipSources(facetCtx, input, collectTextRowSources(input));

  const buckets = bucketRowsByCellTuple<any>(
    data,
    facetCtx.yHeaderFields,
    facetCtx.xHeaderFields,
    (row) => row,
  );

  const cells: GridCellModel[] = [];
  for (let r = 0; r < facetCtx.rowTuples.length; r++) {
    const rowTupleKey = tupleKeyFromValues(facetCtx.rowTuples[r]);
    for (let c = 0; c < facetCtx.colTuples.length; c++) {
      const colTupleKey = tupleKeyFromValues(facetCtx.colTuples[c]);
      const bucket = buckets.get(bucketKey(rowTupleKey, colTupleKey));
      if (!bucket || bucket.length === 0) {
        cells.push(buildEmptyCell(r, c));
        continue;
      }
      const symbols = resolveSymbols ? resolveSymbols(bucket) : [];
      const textRows = sources.length > 0 ? buildTextRowsFromBucket(bucket, sources, textColorOf) : [];
      cells.push(buildTableCell(
        r, c, symbols, textRows, input.labelFontSize, buildTooltipFields(bucket, tooltipSources),
        resolveFill?.(bucket),
      ));
    }
  }
  return cells;
}

/** The header value written above each column: the value of the innermost column field. */
function columnHeaderValueLabels(facetCtx: FacetSpaceContext): string[] {
  const field = facetCtx.xHeaderFields[facetCtx.xHeaderFields.length - 1];
  if (!field) return [];
  return facetCtx.colTuples.map((tuple) => formatTooltipValue(tuple[tuple.length - 1], field));
}

/**
 * Sanitize a raw page-size value. Non-positive / non-finite inputs disable
 * pagination (returns 0).
 */
function sanitizePageSize(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw) || raw <= 0) return 0;
  return Math.floor(raw);
}

/**
 * Clamp a page index into [0, lastValidPage]. Falls back to 0 when pagination
 * is disabled or the input is invalid.
 */
function sanitizePage(raw: number | undefined, total: number, pageSize: number): number {
  if (pageSize <= 0) return 0;
  const idx = Number.isFinite(raw) && (raw as number) >= 0 ? Math.floor(raw as number) : 0;
  const lastValid = Math.max(0, Math.ceil(total / pageSize) - 1);
  return Math.min(idx, lastValid);
}

/**
 * Generate a table grid as a `GridResultModel`.
 *
 * Every cell may carry symbols and/or text (see `buildCells`). Row/column
 * headers come from the discrete dimensions on the Y/X axes.
 *
 * When `tablePageSize > 0` is provided in the context, the generator slices
 * the distinct row-tuples to the requested page window. The full data set is
 * still bucketed (cells outside the page window are simply not emitted). The
 * total row-tuple count and effective page index are surfaced via the
 * `pagination` field on the returned grid for the UI pager.
 */
export function generateTableGrid(input: TableGridInput): GridResultModel {
  const facetCtx = buildFacetSpaceContext(input);

  const totalRowTuples = facetCtx.rowTuples.length;
  const pageSize = sanitizePageSize(input.tablePageSize);
  const page = sanitizePage(input.tablePage, totalRowTuples, pageSize);

  const pagedFacetCtx: FacetSpaceContext = pageSize > 0
    ? {
        ...facetCtx,
        rowTuples: facetCtx.rowTuples.slice(page * pageSize, (page + 1) * pageSize),
      }
    : facetCtx;

  const cells = buildCells(pagedFacetCtx, input);

  return {
    cells,
    layout: buildLayout(
      pagedFacetCtx.rowTuples.length, pagedFacetCtx.colTuples.length, cells, input.labelFontSize,
      columnHeaderValueLabels(pagedFacetCtx),
    ),
    headers: buildHeadersForFacetSpace(pagedFacetCtx, input),
    measureBands: buildMeasureBands(pagedFacetCtx, input),
    pagination: pageSize > 0
      ? { totalRowTuples, pageSize, page }
      : undefined,
  };
}
