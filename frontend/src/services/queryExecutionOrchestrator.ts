// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { apiService } from '../apiService';
import { canComputeLocally } from '../aggregations';
import { QueryDescription } from '../types';
import { duckdbService, DuckDBService } from './duckdbService';
import { columnCacheManager } from './columnCacheManager';
import { filterTierManager } from './filterTierManager';
import { queryDecisionEngine, QueryDecision } from './queryDecisionEngine';
import {
  applyPointBudgetSql,
  applyLineBudgetSql,
  buildAggregateSql,
  buildDuckDbDateTimePartSelectItem,
  buildSelectSql,
  quoteIdent,
  SelectItem,
} from './localSqlBuilder';
import { arrowTableToRows } from './arrowResultAdapter';
import { logSqlQuery } from '../devtools/queryLog';
import { dateTimeOutputName, resolveDateTime } from '../datetime/datetimeSemantics';

export interface PointBudgetOptions {
  isPointChart: boolean;
  isScatter?: boolean;
  stratifyField?: string;
  maxPoints: number;
  minPerStratum: number;
  strategy?: 'none' | 'random' | 'stratified' | 'preserve_extremes';
  preserveFields?: string[];
  // For aggregated line charts: limit result rows with preserved min/max
  lineBudgetMaxRows?: number;
  // All continuous dimension fields to preserve extremes for (axis scale stability)
  continuousFields?: string[];
}

export interface QueryExecutionOrchestratorInput {
  /** Query description representing the user's intended view (dimensions/measures/aggregations). */
  viewQueryDesc: QueryDescription;
  /** Query description used for backend fetching (may be a raw slice for caching). */
  fetchQueryDesc: QueryDescription;
  /** Needed for cache routing and invalidation */
  selectedTable: string;
  selectedDatabase?: string;
  /** Full filter configs (tiering logic runs inside decision engine) */
  filterConfigurations: Record<string, any>;
  /** Required output columns (dims output names + measure source fields) */
  requiredColumns: string[];
  requiresAggregation: boolean;
  /** For pre-aggregation decision */
  dimensions: string[];
  /** Base/refinement split already computed by caller for building raw slice and local WHERE */
  baseFilterConfigs: Record<string, any>;
  refinementFilterConfigs: Record<string, any>;
  pointBudget: PointBudgetOptions;
  signal?: AbortSignal;
}

export interface OrchestratedQueryResult {
  result: any;
  decision?: QueryDecision;
}

interface QueryExecutionOrchestratorDependencies {
  apiService: typeof apiService;
  duckdbService: DuckDBService;
  columnCacheManager: typeof columnCacheManager;
  filterTierManager: typeof filterTierManager;
  queryDecisionEngine: typeof queryDecisionEngine;
}

/**
 * Central orchestrator that encapsulates:
 * - query decision (cache hit vs fetch)
 * - Arrow fetch for caching
 * - caching into DuckDB (column cache)
 * - local SQL execution (refinement filters, aggregation, point budget)
 *
 * UI hooks should call this and keep only dispatch/validation logic locally.
 */
class QueryExecutionOrchestrator {
  private deps: QueryExecutionOrchestratorDependencies;

  constructor(deps?: Partial<QueryExecutionOrchestratorDependencies>) {
    this.deps = {
      apiService: deps?.apiService || apiService,
      duckdbService: deps?.duckdbService || duckdbService,
      columnCacheManager: deps?.columnCacheManager || columnCacheManager,
      filterTierManager: deps?.filterTierManager || filterTierManager,
      queryDecisionEngine: deps?.queryDecisionEngine || queryDecisionEngine,
    };
  }

  private _getDimOutputName(d: any): string {
    // Part-only by rule: "Full DateTime" keeps the plain field name.
    return dateTimeOutputName(d.field, resolveDateTime(d));
  }

  private _selectItemKey(item: SelectItem): string {
    return item.kind === 'expr' ? item.alias : (item.alias || item.column);
  }

  private _dedupeSelectItemsPreserveOrder(items: SelectItem[]): SelectItem[] {
    const out: SelectItem[] = [];
    const seen = new Set<string>();
    for (const it of items) {
      const key = this._selectItemKey(it);
      if (!seen.has(key)) {
        out.push(it);
        seen.add(key);
      }
    }
    return out;
  }

  private _dedupePreserveOrder(values: string[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const v of values) {
      if (!seen.has(v)) {
        out.push(v);
        seen.add(v);
      }
    }
    return out;
  }

  private _buildLocalDimensionSelectItems(dimensions: any[] | undefined): SelectItem[] {
    const dims = dimensions || [];
    const items = dims.map((d: any): SelectItem => {
      // Mode-only: "Full DateTime" has a mode but no part, and still needs the
      // timestamp expression so local execution matches remote instead of
      // returning the raw source string.
      const r = resolveDateTime(d);
      if (r.isDateTime) {
        return buildDuckDbDateTimePartSelectItem({
          field: d.field,
          datePart: r.part,
          dateMode: r.mode!,
        });
      }
      return { kind: 'column', column: d.field };
    });
    return this._dedupeSelectItemsPreserveOrder(items);
  }

  /**
   * Columns we must have present in the local cache to compute the current view.
   * For datetime parts, this is the *base datetime column* (we compute parts locally).
   */
  private _getCacheRequiredColumns(viewQueryDesc: QueryDescription): string[] {
    const dimBaseCols = (viewQueryDesc.dimensions || []).map((d: any) => d.field);
    const measureCols = (viewQueryDesc.measures || [])
      .map((m: any) => m.field)
      .filter((f: any) => typeof f === 'string' && f !== '*');
    return this._dedupePreserveOrder([...dimBaseCols, ...measureCols]);
  }

  /**
   * Base columns of the view's continuous dimensions — the columns the backend
   * guards with IS NOT NULL when it runs the view query itself.
   *
   * Raw slices are fetched with `keep_null_rows`: the slice sends every column
   * (measures included) as a dimension, so the backend guard would drop each
   * row with a NULL in any carried measure — under-counting the other measures
   * and emptying the slice for an all-NULL one. Local queries re-apply the
   * guard for the view's own dimensions instead, so they match the backend.
   */
  private _getNullGuardColumns(viewQueryDesc: QueryDescription): string[] {
    return this._dedupePreserveOrder(
      (viewQueryDesc.dimensions || [])
        .filter((d: any) => d.flavour === 'continuous')
        .map((d: any) => d.field)
    );
  }

  private _buildLocalWhereClause(
    refinementWhere: string | null | undefined,
    viewQueryDesc: QueryDescription
  ): string | undefined {
    const terms = this._getNullGuardColumns(viewQueryDesc).map((c) => `${quoteIdent(c)} IS NOT NULL`);
    if (refinementWhere) terms.unshift(`(${refinementWhere})`);
    return terms.length > 0 ? terms.join(' AND ') : undefined;
  }

  async execute(input: QueryExecutionOrchestratorInput): Promise<OrchestratedQueryResult> {
    const {
      viewQueryDesc,
      fetchQueryDesc,
      selectedTable,
      selectedDatabase,
      filterConfigurations,
      requiresAggregation,
      dimensions,
      refinementFilterConfigs,
      pointBudget,
      signal,
    } = input;

    // If DuckDB isn't ready, fall back to Arrow endpoint.
    if (!this.deps.duckdbService.isReady) {
      const res = await this.deps.apiService.executeQueryArrow(viewQueryDesc, signal);
      return { result: res };
    }

    // For local execution, cache requirements are based on *base* columns, not derived datetime-part aliases.
    const cacheRequiredColumns = this._getCacheRequiredColumns(viewQueryDesc);

    const decision = await this.deps.queryDecisionEngine.decide({
      sourceTable: selectedTable,
      sourceDatabase: selectedDatabase || undefined,
      requiredColumns: cacheRequiredColumns,
      filterConfigurations,
      requiresAggregation,
      dimensions,
      virtualTable: (viewQueryDesc as any).virtual_table,
      virtualColumns: (viewQueryDesc as any).virtual_columns,
    });

    // Measure filters use HAVING which can only be evaluated by the backend aggregation query.
    // Override to pre_aggregated so we never attempt to cache raw rows and re-aggregate locally
    // (which would drop the HAVING condition and return unfiltered groups).
    const hasMeasureFilters = Object.values(filterConfigurations).some(
      (cfg: any) => cfg?.type === 'measure'
    );
    if (hasMeasureFilters && decision.strategy !== 'pre_aggregated') {
      decision.strategy = 'pre_aggregated';
      decision.requiresBackendQuery = true;
      decision.reason += ' (overridden: HAVING filter requires backend pre-aggregation)';
    }

    // Window calcs (table calculations, e.g. per-bucket difference) are computed by the
    // backend in an outer window-function SELECT over the aggregated result. The local
    // DuckDB aggregation path doesn't implement this wrapping (Phase 1), so force backend.
    // Likewise any aggregation the registry cannot express in local SQL (arg_max/arg_min:
    // the ordering column is not in the cached slice).
    const hasWindowCalcs = (viewQueryDesc.measures || []).some((m: any) => m?.window_calc);
    const backendOnlyAggregations = (viewQueryDesc.measures || [])
      .filter((m: any) => m?.aggregation && !canComputeLocally(m.aggregation))
      .map((m: any) => m.aggregation);
    if ((hasWindowCalcs || backendOnlyAggregations.length > 0) && decision.strategy !== 'pre_aggregated') {
      decision.strategy = 'pre_aggregated';
      decision.requiresBackendQuery = true;
      decision.reason += hasWindowCalcs
        ? ' (overridden: window calc requires backend pre-aggregation)'
        : ` (overridden: ${backendOnlyAggregations.join('/')} requires backend pre-aggregation)`;
    }

    // Cache-hit: query locally (refinement filters only).
    if (decision.strategy === 'cache_hit' && !decision.requiresBackendQuery) {
      const cacheTableName = this.deps.columnCacheManager.getCacheTableName(
        selectedTable,
        selectedDatabase || undefined,
        decision.baseFilterHash
      );

      if (cacheTableName) {
        const localWhere = this._buildLocalWhereClause(
          this.deps.filterTierManager.buildRefinementWhereClause(refinementFilterConfigs),
          viewQueryDesc
        );
        const dimSelectItems = this._buildLocalDimensionSelectItems(viewQueryDesc.dimensions as any);

        let localSql = '';
        if (!viewQueryDesc.measures || viewQueryDesc.measures.length === 0) {
          // Dimension-only query: use DISTINCT to avoid returning all raw rows,
          // unless the chart needs the duplicates (needsDuplicateRows)
          localSql = buildSelectSql({
            tableName: cacheTableName,
            selectItems: dimSelectItems,
            whereClause: localWhere,
            distinct: viewQueryDesc.optimization_hints?.enable_global_distinct !== false,
          });
        } else {
          localSql = buildAggregateSql({
            tableName: cacheTableName,
            dimensionSelectItems: dimSelectItems,
            measures: (viewQueryDesc.measures || []) as any,
            whereClause: localWhere,
          });
        }

        if (pointBudget.isPointChart && localSql) {
          localSql = applyPointBudgetSql(localSql, {
            stratifyField: pointBudget.stratifyField || undefined,
            maxRows: pointBudget.maxPoints,
            minPerStratum: pointBudget.minPerStratum,
            strategy: pointBudget.strategy,
            preserveFields: pointBudget.preserveFields,
          });
        } else if (pointBudget.lineBudgetMaxRows && localSql) {
          // Apply line budget for aggregated queries; continuousFields may be empty (discrete-only)
          localSql = applyLineBudgetSql(localSql, {
            maxRows: pointBudget.lineBudgetMaxRows,
            continuousFields: pointBudget.continuousFields,
          });
        }

        logSqlQuery({
          origin: 'local',
          sql: localSql,
          label: 'DuckDB (cache_hit)',
          meta: {
            selectedTable,
            selectedDatabase,
            baseFilterHash: decision.baseFilterHash,
            decision: { strategy: decision.strategy, reason: decision.reason },
          },
        });

        const localResult = await this.deps.duckdbService.query(localSql);
        return {
          decision,
          result: {
            columns: localResult.columns.map((c) => ({ name: c, type: 'unknown' })),
            rows: localResult.rows,
            row_count: localResult.rows.length,
            query_sql: localSql,
            local_query: true,
          },
        };
      }

      // Cache table missing unexpectedly; force remote below.
      decision.requiresBackendQuery = true;
    }

    // Backend query required:
    // - For raw_columns we fetch a raw slice (base filters only), cache it, and locally aggregate if needed.
    // - For pre_aggregated we just return backend Arrow->rows result.
    //
    // NOTE: fetchQueryDesc is built by the caller based on a *preview* decision.
    // If the strategy was overridden above (HAVING filters, window calcs,
    // backend-only aggregations), fetchQueryDesc may still be the raw slice — executing it
    // would return unaggregated rows. Use the view query unless we are actually
    // fetching raw columns.
    const backendQueryDesc =
      decision.strategy === 'raw_columns' ? fetchQueryDesc : viewQueryDesc;
    const arrowResult = await this.deps.apiService.executeQueryArrowRaw(backendQueryDesc, signal);

    // Cache only when we are building/refreshing a local raw slice (below threshold).
    if (decision.strategy === 'raw_columns' && arrowResult.arrowTable && arrowResult.arrowTable.numRows > 0) {
      try {
        await this.deps.columnCacheManager.cacheColumns(
          selectedTable,
          selectedDatabase || undefined,
          decision.baseFilterHash,
          arrowResult.arrowTable
        );

        // Update base filters after successful cache
        this.deps.filterTierManager.updateBaseFilters(filterConfigurations, selectedTable, selectedDatabase || undefined);
      } catch (cacheError) {
        console.warn('⚠️ Failed to cache in DuckDB:', cacheError);
      }
    }

    // If the current view needs aggregation and we fetched a raw slice, compute locally.
    if (decision.strategy === 'raw_columns' && requiresAggregation) {
      const cacheTableName = this.deps.columnCacheManager.getCacheTableName(
        selectedTable,
        selectedDatabase || undefined,
        decision.baseFilterHash
      );
      if (cacheTableName) {
        const localWhere = this._buildLocalWhereClause(
          this.deps.filterTierManager.buildRefinementWhereClause(refinementFilterConfigs),
          viewQueryDesc
        );
        const dimSelectItems = this._buildLocalDimensionSelectItems(viewQueryDesc.dimensions as any);

        let localAggSql = buildAggregateSql({
          tableName: cacheTableName,
          dimensionSelectItems: dimSelectItems,
          measures: (viewQueryDesc.measures || []) as any,
          whereClause: localWhere,
        });

        // Apply point/line budget for local aggregation (same as cache_hit path)
        if (pointBudget.isPointChart && localAggSql) {
          localAggSql = applyPointBudgetSql(localAggSql, {
            stratifyField: pointBudget.stratifyField || undefined,
            maxRows: pointBudget.maxPoints,
            minPerStratum: pointBudget.minPerStratum,
            strategy: pointBudget.strategy,
            preserveFields: pointBudget.preserveFields,
          });
        } else if (pointBudget.lineBudgetMaxRows && localAggSql) {
          // Apply line budget for aggregated queries; continuousFields may be empty (discrete-only)
          localAggSql = applyLineBudgetSql(localAggSql, {
            maxRows: pointBudget.lineBudgetMaxRows,
            continuousFields: pointBudget.continuousFields,
          });
        }

        logSqlQuery({
          origin: 'local',
          sql: localAggSql,
          label: 'DuckDB (local_aggregate)',
          meta: {
            selectedTable,
            selectedDatabase,
            baseFilterHash: decision.baseFilterHash,
            decision: { strategy: decision.strategy, reason: decision.reason },
          },
        });

        const localAgg = await this.deps.duckdbService.query(localAggSql);
        return {
          decision,
          result: {
            columns: localAgg.columns.map((c) => ({ name: c, type: 'unknown' })),
            rows: localAgg.rows,
            row_count: localAgg.rows.length,
            query_sql: localAggSql,
            local_query: true,
          },
        };
      }
    }

    // Otherwise, convert Arrow table to the standard result format (row-oriented).
    const columns = arrowResult.columns;
    let rows = arrowTableToRows(arrowResult.arrowTable);
    let rowCount = arrowResult.rowCount;

    // A raw slice returned as-is skipped the backend NULL guard (keep_null_rows);
    // apply it here for the view's continuous dimensions, as the local queries do.
    if (backendQueryDesc.keep_null_rows) {
      const present = new Set(columns.map((c) => c.name));
      const guardCols = this._getNullGuardColumns(viewQueryDesc).filter((c) => present.has(c));
      if (guardCols.length > 0) {
        rows = rows.filter((r) => guardCols.every((c) => r[c] !== null && r[c] !== undefined));
        rowCount = rows.length;
      }
    }

    return {
      decision,
      result: {
        columns,
        rows,
        row_count: rowCount,
        query_sql: arrowResult.querySql,
      },
    };
  }
}

export const queryExecutionOrchestrator = new QueryExecutionOrchestrator();
export { QueryExecutionOrchestrator };


