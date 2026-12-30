// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Plot from '@observablehq/plot';
import { CustomTooltipConfig, Field, TooltipField } from '../types';
import { FacetBackgroundInfo, PiePlotSpec } from './types';

/**
 * Canonical grid model emitted by the chart generator and consumed by ChartGrid.
 *
 * The generator's public entry point (`generatePlot`) returns a `GridResultModel`.
 * Internally the chart pipeline still threads a legacy `PlotResult` between
 * faceting and chart-type helpers; the boundary translation lives in
 * `buildGridFromPlotResult` and is invoked once at the public boundary.
 */

export type GridTrackSize = number | 'fr';

export interface GridCellPosition {
  row: number;
  col: number;
}

export interface GridLayoutModel {
  type: 'grid' | 'vertical' | 'horizontal';
  columns: number;
  rows: number;
  columnSizes: GridTrackSize[];
  rowSizes: GridTrackSize[];
  minColumnSizes?: number[];
  minRowSizes?: number[];
  /**
   * The track sizes follow the content of the cells (a table). They change
   * with the data, so a size the user has set is kept while the number of
   * rows and columns stays, not only while the sizes stay.
   */
  contentSized?: boolean;
}

export interface GridHeaderLevel {
  fieldLabel: string;
  /** The field whose values the headers show, to filter by them and to sort them. */
  field?: Field;
  values: any[];
}

export interface GridHeaderAxis {
  levels: GridHeaderLevel[];
  /** Span (in cell tracks) covered by a single base facet group at the innermost level. */
  baseSpan: number;
  /**
   * Ordered tuples of header values used by hierarchical header rendering to
   * compute accurate spans. FacetLabels renders no value cells when absent.
   */
  orderedValueTuples?: any[][];
}

export interface GridHeaders {
  rows?: GridHeaderAxis;
  cols?: GridHeaderAxis;
}

/**
 * A single axis-measure value band (Tableau-style). A measure placed on the
 * Y axis becomes a value *column* (one value per body row); a measure on the
 * X axis becomes a value *row* (one value per body column). Bands are rendered
 * adjacent to the dimension headers, separate from the Labels/Symbol body grid.
 */
export interface MeasureBand {
  /** Result-set column carrying the aggregated value (e.g. `SUM(sales)`). */
  column: string;
  /** Display label (alias-aware), shown as the band header. */
  label: string;
  /**
   * One pre-formatted value per body leaf along the band's aligned axis:
   * row bands (Y measures) are indexed by body row; col bands (X measures) by
   * body column. An empty string marks a leaf with no value (or one that could
   * not be rolled up to the band grain).
   */
  values: string[];
}

/**
 * Axis-measure value bands for the table chart. `rows` holds Y-axis measures
 * (rendered as value columns aligned to body rows); `cols` holds X-axis
 * measures (value rows aligned to body columns). Emitted only by the table
 * generator; other chart kinds leave this undefined.
 */
export interface MeasureBands {
  rows: MeasureBand[];
  cols: MeasureBand[];
}

export interface PlotGridCellContent {
  kind: 'plot';
  options: Plot.PlotOptions;
  facetBackground?: FacetBackgroundInfo;
}

/**
 * Pie cell rendered by `PieSvgRenderer`. Carries the resolved `PiePlotSpec`
 * and an optional custom tooltip configuration. Pie cells render without
 * external axes (see `usesOnlyAxislessRenderers`).
 */
export interface PieGridCellContent {
  kind: 'pie';
  pieSpec: PiePlotSpec;
  tooltipConfig?: CustomTooltipConfig;
  facetBackground?: FacetBackgroundInfo;
  /**
   * Axis label for the pie's measure field, rendered through the shared
   * `AxisLabel` mechanism so pie charts get the same header treatment as other
   * chart types. `orientation` mirrors where the measure is placed: a measure
   * on the X axis labels the bottom (`'x'`); a measure on the Y axis labels the
   * left (`'y'`).
   */
  axisLabel?: { text: string; orientation: 'x' | 'y' };
}

/**
 * Stacked rows of formatted text inside a single table-style cell. Each row
 * is sourced from either a label field or an aggregated measure, formatted
 * via the same helpers used elsewhere in the app.
 */
export interface TextGridCellRow {
  /** Origin of the value: a discrete label field or an aggregated measure. */
  source: 'label' | 'measure';
  /** Display label for the row (e.g. field display name). */
  label: string;
  /** Pre-formatted display value. */
  value: string;
  /** Colour of the text, from the Color field. Absent: the normal ink. */
  color?: string;
  /** Text style of the row's Label field. */
  bold?: boolean;
  italic?: boolean;
}

/**
 * Symbol marks rendered directly inside a cell (Tableau "Marks" card style).
 * Mixed values are rendered as a small preview stack of symbols.
 */
export interface MarkSymbolSpec {
  /** Observable Plot symbol name (e.g. 'circle', 'square'). */
  symbol: string;
  /** Fill color (hex/css). */
  color: string;
  /** Symbol size in pixel area (matches `Plot.dot` size). */
  size: number;
  /** Optional opacity. */
  opacity?: number;
}

/**
 * A single table cell. Symbols (Tableau "Marks") and text rows (Tableau
 * "Label"/"Text") coexist in the same cell: a cell may carry symbols, text
 * rows, or both. At least one of the two arrays is non-empty (a cell with
 * neither is emitted as {@link EmptyGridCellContent} instead).
 */
export interface TableGridCellContent {
  kind: 'table-cell';
  /** Zero or more symbols. >1 renders as a mixed/preview stack. */
  symbols: MarkSymbolSpec[];
  /** Zero or more stacked text rows. */
  rows: TextGridCellRow[];
  /** Font size (px) for the text rows. Falls back to the CSS default when absent. */
  fontSize?: number;
  /**
   * What the cell stands for, shown in its tooltip: the header values, then
   * the text rows with their field names, then the encoding and Tooltip fields.
   */
  tooltipFields?: TooltipField[];
  /** The cell's fill, from the Background field. The renderer picks the ink that reads on it. */
  facetBackground?: FacetBackgroundInfo;
}

export interface EmptyGridCellContent {
  kind: 'empty';
  facetBackground?: FacetBackgroundInfo;
}

export type GridCellContent =
  | PlotGridCellContent
  | PieGridCellContent
  | TableGridCellContent
  | EmptyGridCellContent;

export interface GridCellMetadata {
  title?: string;
  xField?: Field;
  yField?: Field;
}

export interface GridCellModel {
  id: string;
  position: GridCellPosition;
  content: GridCellContent;
  metadata?: GridCellMetadata;
}

export interface PlotGridCellModel extends GridCellModel {
  content: PlotGridCellContent;
}

export interface PieGridCellModel extends GridCellModel {
  content: PieGridCellContent;
}

export interface TableGridCellModel extends GridCellModel {
  content: TableGridCellContent;
}

export interface EmptyGridCellModel extends GridCellModel {
  content: EmptyGridCellContent;
}

export interface GridResultModel {
  cells: GridCellModel[];
  layout: GridLayoutModel;
  /**
   * Set when this grid only re-applies a pan/zoom viewport to the grid on
   * screen (same data, cells and layout). ChartGrid then shows it directly
   * instead of through the dimmed stale-content transition used for
   * structural changes.
   */
  viewportRefresh?: boolean;
  headers?: GridHeaders;
  /**
   * Axis-measure value bands for the `table-refactor` chart. Rendered between
   * the dimension headers and the body grid (Y measures → value columns, X
   * measures → value rows). Undefined for all other chart kinds.
   */
  measureBands?: MeasureBands;
  /**
   * Filter actions and link columns for the tooltips of table cells. One for
   * the whole grid, not per cell; injected by ChartArea after generation.
   */
  tableTooltip?: Pick<CustomTooltipConfig, 'onFilterAction' | 'linkColumns'>;
  /**
   * Carried through from the generator for downstream consumers (e.g. debug view).
   * Not used by ChartGrid itself.
   */
  sharedDomains?: { byMeasure?: Record<string, [number, number]> };
  /**
   * Pagination metadata for the 'table-refactor' chart type.
   * Populated by `generateTableGrid` when a non-zero `tablePageSize` is supplied
   * via `ChartGenerationContext`. Consumers (e.g. ChartArea pager UI) read this
   * to drive a pager component. Absent for non-paged chart kinds.
   */
  pagination?: {
    /** Total number of distinct row-tuples in the underlying data set. */
    totalRowTuples: number;
    /** Number of row-tuples requested per page (sanitized). */
    pageSize: number;
    /** 0-based page index that produced these cells (sanitized). */
    page: number;
  };
}

export function isPlotGridCell(cell: GridCellModel): cell is PlotGridCellModel {
  return cell.content.kind === 'plot';
}

export function getPlotGridCells(grid: GridResultModel | null): PlotGridCellModel[] {
  return (grid?.cells || []).filter(isPlotGridCell);
}

export function hasPlotGridCells(grid: GridResultModel | null): boolean {
  return getPlotGridCells(grid).length > 0;
}

export function getPlotGridCellAtRow(grid: GridResultModel | null, row: number): PlotGridCellModel | undefined {
  return getPlotGridCells(grid).find((cell) => cell.position.row === row);
}

export function getPlotGridCellAtCol(grid: GridResultModel | null, col: number): PlotGridCellModel | undefined {
  return getPlotGridCells(grid).find((cell) => cell.position.col === col);
}

export function getPlotGridCellById(grid: GridResultModel | null, id: string | null): PlotGridCellModel | undefined {
  if (!id) return undefined;
  return getPlotGridCells(grid).find((cell) => cell.id === id);
}

function getPieGridCells(grid: GridResultModel | null): PieGridCellModel[] {
  return (grid?.cells || []).filter(
    (cell): cell is PieGridCellModel => cell.content.kind === 'pie',
  );
}

/**
 * Resolve the X-axis label for a grid column, considering both plot cells
 * (`options.x.label`) and pie cells (`axisLabel` with `'x'` orientation). Used
 * by the shared X-axis label renderer so pie charts display the measure label.
 */
export function getXAxisLabelAtCol(grid: GridResultModel | null, col: number): string {
  const plot = getPlotGridCellAtCol(grid, col);
  if (plot) return ((plot.content.options as any)?.x?.label as string) || '';
  const pie = getPieGridCells(grid).find(
    (cell) => cell.position.col === col && cell.content.axisLabel?.orientation === 'x',
  );
  return pie?.content.axisLabel?.text || '';
}

/**
 * Resolve the Y-axis label for a grid row, considering both plot cells
 * (`options.y.label`) and pie cells (`axisLabel` with `'y'` orientation).
 */
export function getYAxisLabelAtRow(grid: GridResultModel | null, row: number): string {
  const plot = getPlotGridCellAtRow(grid, row);
  if (plot) return ((plot.content.options as any)?.y?.label as string) || '';
  const pie = getPieGridCells(grid).find(
    (cell) => cell.position.row === row && cell.content.axisLabel?.orientation === 'y',
  );
  return pie?.content.axisLabel?.text || '';
}

/** True when any pie cell carries an axis label with the given orientation. */
export function gridHasPieAxisLabels(grid: GridResultModel | null, orientation: 'x' | 'y'): boolean {
  return getPieGridCells(grid).some(
    (cell) => cell.content.axisLabel?.orientation === orientation && Boolean(cell.content.axisLabel.text),
  );
}

export function hasColumnHeaders(grid: GridResultModel | null): boolean {
  return (grid?.headers?.cols?.levels.length ?? 0) > 0;
}

/**
 * Whether Zoom facet applies to a cell: it enlarges a chart. A table cell
 * holds a few values or a symbol, with nothing to enlarge.
 */
export function canZoomCell(grid: GridResultModel | null, cellId: string): boolean {
  return grid?.cells.find((cell) => cell.id === cellId)?.content.kind !== 'table-cell';
}

export function hasRowHeaders(grid: GridResultModel | null): boolean {
  return (grid?.headers?.rows?.levels.length ?? 0) > 0;
}

/**
 * Truthy when the grid carries any facet header metadata (rows or cols).
 * Mirrors the legacy `spec.facetLabels` truthiness check used by layout templates.
 */
export function hasFacetHeaders(grid: GridResultModel | null): boolean {
  return Boolean(grid?.headers);
}

/**
 * True when every cell renders without external X/Y axes (pie cells, or plot
 * cells flagged via the `__hideExternalAxes` option). Empty and table cells
 * are also axis-less. Returns false for an empty grid.
 */
export function usesOnlyAxislessRenderers(grid: GridResultModel | null): boolean {
  const cells = grid?.cells ?? [];
  if (cells.length === 0) return false;
  return cells.every((cell) => {
    switch (cell.content.kind) {
      case 'pie':
      case 'table-cell':
      case 'empty':
        return true;
      case 'plot':
        return (cell.content.options as any)?.__hideExternalAxes === true;
      default:
        return false;
    }
  });
}
