// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { getAggregationSpec } from '../aggregations';
import {
  buildDateTimeAlias,
  getDistinctExtractPart,
  getTimelineUnit,
  getModuloForPart,
} from '../datetime/datetimeSemantics';

/**
 * Configuration for local SQL builder.
 * Set useSimpleExpressions=true for clean data sources (ClickHouse, etc.)
 * where defensive type checking is unnecessary.
 */
export const localSqlConfig = {
  /** 
   * When true, skip defensive type checking and string parsing.
   * Use this for clean data sources like ClickHouse where columns are properly typed.
   * When false, use defensive expressions for dirty CSV-style data.
   */
  useSimpleExpressions: true,  // Default to simple - the defensive mode was causing DuckDB WASM crashes
};

export function quoteIdent(name: string): string {
  // DuckDB uses standard SQL identifier quoting via double quotes.
  return `"${String(name).replace(/"/g, '""')}"`;
}

/**
 * Build a DuckDB timestamp expression for a column.
 *
 * In simple mode: just use the column directly (trust the types)
 * In defensive mode: handle various input formats (CSV-style dirty data)
 */
export function buildDuckDbTimestampExpr(colName: string): string {
  const col = quoteIdent(colName);
  
  // Simple mode: trust the data types
  if (localSqlConfig.useSimpleExpressions) {
    return col;
  }

  // Defensive mode for dirty data:
  // DuckDB typeof() returns strings like 'TIMESTAMP', 'DATE', 'VARCHAR', ...
  // Treat DATE/TIMESTAMP* as safe; otherwise try-cast from string-like columns.
  //
  // Many CSV-derived datasets store time as epoch seconds/milliseconds in an integer column.
  // In those cases, TRY_CAST(... AS TIMESTAMP) will not work, but to_timestamp()/epoch_ms() will.
  const numericTypes =
    "('TINYINT','SMALLINT','INTEGER','BIGINT','HUGEINT','UTINYINT','USMALLINT','UINTEGER','UBIGINT','DECIMAL','REAL','FLOAT','DOUBLE')";
  return `CASE
  WHEN ${col} IS NULL THEN NULL
  WHEN typeof(${col}) LIKE 'TIMESTAMP%' THEN CAST(${col} AS TIMESTAMP)
  WHEN typeof(${col}) = 'DATE' THEN CAST(${col} AS TIMESTAMP)
  WHEN typeof(${col}) = 'TIMESTAMPTZ' THEN CAST(${col} AS TIMESTAMP)
  WHEN typeof(${col}) IN ${numericTypes} THEN
    CASE
      -- Heuristic: epoch milliseconds are typically >= 1e12 (vs seconds ~ 1e9).
      WHEN abs(CAST(${col} AS DOUBLE)) >= 1e12 THEN CAST(epoch_ms(CAST(${col} AS BIGINT)) AS TIMESTAMP)
      ELSE CAST(to_timestamp(CAST(${col} AS DOUBLE)) AS TIMESTAMP)
    END
  ELSE TRY_CAST(${col} AS TIMESTAMP)
END`;
}

export type SelectItem =
  | { kind: 'column'; column: string; alias?: string }
  | { kind: 'expr'; expr: string; alias: string };

export function buildSelectItemSql(item: SelectItem): string {
  if (item.kind === 'column') {
    const col = quoteIdent(item.column);
    if (item.alias && item.alias !== item.column) {
      return `${col} AS ${quoteIdent(item.alias)}`;
    }
    return col;
  }
  return `${item.expr} AS ${quoteIdent(item.alias)}`;
}

/**
 * Build DuckDB SQL expression for datetime parts in UTC.
 *
 * Modes:
 * - distinct: bounded part extraction (minute 0-59, hour 0-23, ...)
 * - timeline: date_trunc bins along the full timeline
 *
 * Weekday (distinct) is normalized to ISO (Mon=1 ... Sun=7).
 */
export function buildDuckDbDateTimePartSelectItem(args: {
  field: string;
  datePart?: string;
  dateMode: string;
}): SelectItem {
  const { field, datePart, dateMode } = args;
  const ts = buildDuckDbTimestampExpr(field);

  // "Full DateTime": a mode but no part is the parsed timestamp itself, under the
  // PLAIN field name — matching the backend's select_builder. Without this branch
  // local execution returns the raw source string where remote returns a
  // timestamp. The alias matters: get it wrong and the column vanishes from the
  // result rows, since buildDateTimeAlias needs a part.
  if (!datePart) {
    return { kind: 'expr', expr: ts, alias: field };
  }

  const alias = buildDateTimeAlias(field, datePart as any, dateMode as any);

  // We interpret timestamps as UTC in local DuckDB. Most cached timestamps are timezone-naive
  // and already represent UTC, so this is intentionally a no-op beyond robust parsing.
  const utcTs = ts;

  if (dateMode === 'timeline') {
    // Special-case weekday timeline: treat as day-binning (same as backend)
    const unit = getTimelineUnit(datePart as any);
    return { kind: 'expr', expr: `date_trunc('${unit}', ${utcTs})`, alias };
  }

  if (datePart === 'weekday') {
    // DuckDB EXTRACT(DOW) is 0=Sunday..6=Saturday; normalize to ISO weekday 1=Mon..7=Sun.
    const dow = `EXTRACT(DOW FROM ${utcTs})`;
    const iso = `((CAST(${dow} AS INTEGER) + 6) % 7) + 1`;
    return { kind: 'expr', expr: iso, alias };
  }

  // Sub-second parts: EXTRACT(MILLISECOND/MICROSECOND) in DuckDB includes the seconds
  // component (e.g., 56.789s returns 56789 for MILLISECOND). Apply modulo to get just the part.
  const modulo = getModuloForPart(datePart as any);
  if (modulo) {
    const extractPart = getDistinctExtractPart(datePart as any);
    const castType = datePart === 'millisecond' ? 'INTEGER' : 'BIGINT';
    return { kind: 'expr', expr: `CAST(EXTRACT(${extractPart} FROM ${utcTs}) AS ${castType}) % ${modulo}`, alias };
  }

  // Distinct mode for supported parts
  return { kind: 'expr', expr: `EXTRACT(${getDistinctExtractPart(datePart as any)} FROM ${utcTs})`, alias };
}

export function buildDuckDbDateTimePartExpr(args: {
  field: string;
  datePart?: string;
  dateMode: string;
}): string {
  const item = buildDuckDbDateTimePartSelectItem(args);
  // DateTime parts always produce an expression; fall back defensively.
  return item.kind === 'expr' ? item.expr : quoteIdent(args.field);
}

/**
 * Build a numeric expression for aggregation.
 * 
 * When useSimpleExpressions is true: just use the column directly
 * When false: defensive mode with type checking and string parsing for dirty data
 */
export function buildNumericExpr(colName: string): string {
  const col = quoteIdent(colName);
  
  // Simple mode: trust the data types, just use column directly
  if (localSqlConfig.useSimpleExpressions) {
    return col;
  }

  // Defensive mode for dirty data (CSV imports, mixed types)
  // Goal:
  // - If the cached DuckDB column is already numeric, DON'T do expensive string parsing.
  // - If it's string-like, parse common numeric string formats.
  // - In both cases, treat NaN/Inf as NULL so SUM/AVG don't get poisoned.

  const isBadFloat = (expr: string) =>
    `LOWER(CAST(${expr} AS VARCHAR)) IN ('nan','-nan','inf','infinity','-inf','-infinity')`;

  // Numeric path: keep the value, but drop NaN/Inf.
  const numeric = `CASE
  WHEN ${col} IS NULL THEN NULL
  WHEN ${isBadFloat(col)} THEN NULL
  ELSE CAST(${col} AS DOUBLE)
END`;

  // String parsing path:
  // - Cast to VARCHAR, trim, remove embedded quotes, remove spaces
  // - If there's a '.', treat ',' as thousands separator (remove)
  // - Else, treat ',' as decimal separator (replace with '.')
  const cleaned = `REPLACE(REPLACE(TRIM(CAST(${col} AS VARCHAR)), '"', ''), ' ', '')`;
  const parsed = `TRY_CAST(CASE WHEN INSTR(${cleaned}, '.') > 0 THEN REPLACE(${cleaned}, ',', '') ELSE REPLACE(${cleaned}, ',', '.') END AS DOUBLE)`;
  const parsedSafe = `CASE
  WHEN ${parsed} IS NULL THEN NULL
  WHEN ${isBadFloat(parsed)} THEN NULL
  ELSE ${parsed}
END`;

  // Use DuckDB's typeof() to avoid guessing based on Arrow metadata.
  // typeof() returns strings like 'DOUBLE', 'VARCHAR', etc.
  return `CASE
  WHEN typeof(${col}) IN ('TINYINT','SMALLINT','INTEGER','BIGINT','HUGEINT','UTINYINT','USMALLINT','UINTEGER','UBIGINT','DECIMAL','REAL','FLOAT','DOUBLE') THEN (${numeric})
  ELSE (${parsedSafe})
END`;
}

export type MeasureLike = {
  field: string;
  aggregation?: string;
  alias: string;
};

export function buildMeasureExpr(m: MeasureLike): string {
  const fn = (m.aggregation || 'sum').toLowerCase();
  const alias = quoteIdent(m.alias);

  // COUNT(*) counts rows, so there is no column to reference.
  if (fn === 'count' && (!m.field || m.field === '*')) return `COUNT(*) AS ${alias}`;

  const spec = getAggregationSpec(fn);
  if (!spec) {
    // Never fall back to SUM: a wrong number under a correct-looking label is
    // worse than a failed query.
    throw new Error(`Local SQL builder: unknown aggregation '${fn}'`);
  }
  if (!spec.localSql) {
    // The orchestrator forces backend execution for these; reaching here means
    // that guard and this registry have drifted apart.
    throw new Error(`Local SQL builder does not support aggregation '${fn}'`);
  }

  const expr = spec.localSql({
    raw: quoteIdent(m.field),
    numeric: buildNumericExpr(m.field),
  });
  return `${expr} AS ${alias}`;
}

export function buildSelectSql(args: {
  tableName: string;
  columns?: string[];
  selectItems?: SelectItem[];
  whereClause?: string;
  distinct?: boolean;
}): string {
  const items: SelectItem[] =
    args.selectItems && args.selectItems.length > 0
      ? args.selectItems
      : (args.columns || []).map((c) => ({ kind: 'column', column: c }));
  const selectCols = items.map(buildSelectItemSql).join(', ');
  const distinctKeyword = args.distinct ? 'DISTINCT ' : '';
  let sql = `SELECT ${distinctKeyword}${selectCols} FROM ${quoteIdent(args.tableName)}`;
  if (args.whereClause) sql += ` WHERE ${args.whereClause}`;
  return sql;
}

export function buildAggregateSql(args: {
  tableName: string;
  dimensionColumns?: string[];
  dimensionSelectItems?: SelectItem[];
  measures: MeasureLike[];
  whereClause?: string;
}): string {
  const dimItems: SelectItem[] =
    args.dimensionSelectItems && args.dimensionSelectItems.length > 0
      ? args.dimensionSelectItems
      : (args.dimensionColumns || []).map((c) => ({ kind: 'column', column: c }));
  const selectDims = dimItems.map(buildSelectItemSql).join(', ');
  const groupByCols = dimItems.map((d) =>
    d.kind === 'expr' ? quoteIdent(d.alias) : quoteIdent(d.alias || d.column)
  );
  const selectMeasures = args.measures.map(buildMeasureExpr).join(', ');
  const selectList = [selectDims, selectMeasures].filter(Boolean).join(', ');

  let sql = `SELECT ${selectList} FROM ${quoteIdent(args.tableName)}`;
  if (args.whereClause) sql += ` WHERE ${args.whereClause}`;
  if (groupByCols.length > 0) {
    sql += ` GROUP BY ${groupByCols.join(', ')}`;
  }
  return sql;
}

/**
 * Keep the min/max rows for every preserved field plus a random sample, in a
 * single pass over the base query.
 *
 * A CTE is inlined at each reference rather than materialised, so ranking once
 * avoids re-running the base query per branch. And because every returned row
 * comes from the same ranked set, an extreme can no longer also appear in the
 * sample — the previous UNION ALL of separate CTEs returned both copies, which
 * duplicated the endpoints whenever the base fit inside the budget.
 */
function buildPreserveExtremesSql(baseSql: string, fields: string[], maxRows: number): string {
  const rankExprs: string[] = [];
  const rankNames: string[] = [];
  const keep: string[] = [];

  const addRank = (name: string, orderSql: string, predicate: (col: string) => string) => {
    const quoted = quoteIdent(name);
    rankNames.push(quoted);
    rankExprs.push(`row_number() OVER (ORDER BY ${orderSql}) AS ${quoted}`);
    keep.push(predicate(quoted));
  };

  fields.forEach((field, idx) => {
    const qf = quoteIdent(field);
    addRank(`__rb_min_${idx}`, `${qf} ASC`, col => `${col} = 1`);
    addRank(`__rb_max_${idx}`, `${qf} DESC`, col => `${col} = 1`);
  });

  // Extremes are kept on top of the sample, so reserve their slots to stay
  // within maxRows.
  const sampleLimit = Math.max(1, maxRows - fields.length * 2);
  addRank('__rb_sample', 'random()', col => `${col} <= ${sampleLimit}`);

  return `
SELECT * EXCLUDE (${rankNames.join(', ')}) FROM (
  SELECT
    *,
    ${rankExprs.join(',\n    ')}
  FROM (
    ${baseSql}
  ) AS base
) AS ranked
WHERE ${keep.join('\n   OR ')}
ORDER BY ${quoteIdent(fields[0])} ASC
  `.trim();
}

/**
 * Apply line chart budget for aggregated queries with too many result rows.
 * Uses random sampling with preserved min/max for stable axis scales.
 * 
 * Preserves extremes for ALL continuous fields (X dimension + Y measures)
 * to ensure stable bounds on the entire cartesian grid.
 * 
 * Unlike point budget (which samples before aggregation), this samples
 * the aggregated result while preserving the line shape endpoints.
 */
export function applyLineBudgetSql(
  baseSql: string,
  budget: {
    maxRows: number;
    continuousFields?: string[];  // All continuous fields to preserve extremes for
  }
): string {
  const { maxRows, continuousFields } = budget;
  if (!baseSql || !Number.isFinite(maxRows)) return baseSql;

  // No continuous fields (e.g. discrete-only line chart): plain random sampling
  if (!continuousFields?.length) {
    return `SELECT * FROM (\n  ${baseSql}\n) AS base ORDER BY random() LIMIT ${maxRows}`;
  }
  
  return buildPreserveExtremesSql(baseSql, continuousFields, maxRows);
}

export function applyPointBudgetSql(
  baseSql: string,
  budget: { 
    stratifyField?: string; 
    maxRows: number; 
    minPerStratum?: number;
    strategy?: 'none' | 'random' | 'stratified' | 'preserve_extremes';
    preserveFields?: string[];
  }
): string {
  const { stratifyField, maxRows, minPerStratum = 0, strategy, preserveFields } = budget;
  if (!baseSql) return baseSql;

  // Skip budget application if strategy is 'none' or maxRows is infinite
  if (strategy === 'none' || !Number.isFinite(maxRows)) {
    return baseSql;
  }

  // Handle preserve_extremes strategy for scatter plots
  if (strategy === 'preserve_extremes' && preserveFields && preserveFields.length > 0) {
    return buildPreserveExtremesSql(baseSql, preserveFields, maxRows);
  }

  // Stratified sampling with discrete color/category field
  if (stratifyField) {
    const strat = quoteIdent(stratifyField);
    // Floor at one row per stratum -- see the backend applier: a proportional
    // target of 0 drops the whole category out of the chart.
    const floorPerStratum = Math.max(minPerStratum, 1);
    // A field with very high cardinality (e.g. 50k discrete colors) would
    // otherwise guarantee floorPerStratum rows for EACH category, blowing the
    // result past maxRows by orders of magnitude. Shrink the floor as
    // cardinality grows so the total stays bounded by maxRows, but never
    // below 1 so no category is fully dropped.
    const floorExpr = `greatest(least(${floorPerStratum}, cast(${maxRows} / greatest(n_strata, 1) as integer)), 1)`;

    // The smallest and largest value of each stratum are drawn first, as in the
    // backend applier: they count towards its share instead of adding to the budget.
    const ranks = (preserveFields ?? []).flatMap((field, idx) =>
      ([['min', 'ASC'], ['max', 'DESC']] as const).map(([end, direction]) => ({
        name: quoteIdent(`__rb_${end}_${idx}`),
        order: `${quoteIdent(field)} ${direction}`,
      }))
    );
    const rowSource = ranks.length > 0
      ? `(
    SELECT
      base.*,
      ${ranks.map(({ name, order }) => `row_number() OVER (PARTITION BY ${strat} ORDER BY ${order}) AS ${name}`).join(',\n      ')}
    FROM base
  ) AS ends`
      : 'base';
    const projection = ranks.length > 0 ? `* EXCLUDE (${ranks.map(({ name }) => name).join(', ')})` : 'base.*';
    const drawOrder = ranks.length > 0
      ? `CASE WHEN ${ranks.map(({ name }) => `${name} = 1`).join(' OR ')} THEN 0 ELSE 1 END, random()`
      : 'random()';
    return `
WITH base AS (
  ${baseSql}
),
ranked AS (
  SELECT
    ${projection},
    row_number() OVER (PARTITION BY ${strat} ORDER BY ${drawOrder}) AS rn,
    count(*) OVER (PARTITION BY ${strat}) AS cat_cnt,
    count(*) OVER () AS total_cnt
  FROM ${rowSource}
)
SELECT * FROM ranked
CROSS JOIN (
  SELECT count(DISTINCT ${strat}) AS n_strata FROM base
) AS strata
WHERE rn <= greatest(${floorExpr}, cast(${maxRows} * cat_cnt / total_cnt as integer))
    `.trim();
  }

  // Fallback: random sampling
  return `SELECT * FROM (${baseSql}) AS base ORDER BY random() LIMIT ${maxRows}`;
}


