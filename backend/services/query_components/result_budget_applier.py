# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Apply result budget / sampling strategies to SQL queries."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING, List

from backend.dialects import quote_identifier
from backend.services.query_components.sql_text import as_plain_scan, split_at_top_level_from

if TYPE_CHECKING:
    from backend.dialects import SqlDialect
    from backend.models.query import Dimension, QueryDescription


# Prefix for the helper rank columns added by preserve_extremes. They are
# projected away again, so the prefix only needs to not collide with real
# output column names.
RANK_COLUMN_PREFIX = "__rb_"

# Rows that _stratify_plain_scan_clickhouse draws from each category, however
# small. Larger shares come from a thinned scan that expects twice the share, so
# at more than 100 rows it practically never falls short.
SMALL_STRATUM_ROWS = 100


def _dimension_output_name(dim: "Dimension") -> str:
    if dim.date_part and dim.date_mode:
        return f"{dim.field}_{dim.date_part}_{dim.date_mode}"
    return dim.field


def _select_region(base_sql: str) -> str:
    split_sql = split_at_top_level_from(base_sql)
    return split_sql[0] if split_sql else base_sql


def _resolve_preserve_quote_fields(
    preserve_fields: list[str] | None,
    query_desc: "QueryDescription",
    select_region: str,
    quote_char: str,
) -> list[str]:
    """
    Map preserve_fields / dimensions to quoted column names present in SELECT.

    Datetime dimensions project aliases like dt_year_distinct, not the raw dt column.
    """
    dims = query_desc.dimensions or []
    resolved: list[str] = []
    seen: set[str] = set()

    def add_if_present(output_name: str) -> None:
        qf = quote_identifier(output_name, quote_char)
        if qf in select_region and output_name not in seen:
            seen.add(output_name)
            resolved.append(qf)

    if preserve_fields:
        for field in preserve_fields:
            matched = False
            for dim in dims:
                out = _dimension_output_name(dim)
                if field == dim.field or field == out:
                    add_if_present(out)
                    matched = True
            if not matched:
                add_if_present(field)
    else:
        for dim in dims:
            if dim.flavour != "continuous":
                continue
            if dim.date_mode == "distinct":
                continue
            add_if_present(_dimension_output_name(dim))

    return resolved


def apply_result_budget(
    sql: str,
    query_desc: QueryDescription,
    *,
    dialect: "SqlDialect",
    logger: logging.Logger | None = None,
) -> str:
    """
    Apply result budget / sampling to SQL queries.
    
    Supports strategies:
    - 'none': No sampling
    - 'random': Random sampling with ORDER BY rand() LIMIT n
    - 'stratified': Proportional sampling across categories (window functions)
    - 'preserve_extremes': Include min/max rows for stable axis scales
    
    Args:
        sql: The SQL query to apply budget to
        query_desc: Query description containing result_budget settings
        dialect: SQL dialect for database-specific syntax
        logger: Optional logger instance
        
    Returns:
        SQL with result budget applied
    """
    logger = logger or logging.getLogger(__name__)
    
    budget = getattr(query_desc, "result_budget", None)
    if not budget:
        return sql
    if not getattr(budget, "max_rows", None) or budget.strategy == "none":
        return sql

    max_rows = int(budget.max_rows)
    strategy = budget.strategy
    stratify_field = getattr(budget, "stratify_field", None)
    min_per = int(getattr(budget, "min_per_stratum", None) or 0)
    base_sql = sql.strip().rstrip(";")

    # --- Stratified sampling ---
    if strategy == "stratified" and stratify_field:
        result = _apply_stratified_sampling(
            base_sql, query_desc, stratify_field, max_rows, min_per, dialect, logger
        )
        if result is not None:
            return result
        strategy = "random"

    # --- Preserve extremes ---
    if strategy == "preserve_extremes":
        result = _apply_preserve_extremes(
            base_sql, query_desc, max_rows, dialect, logger
        )
        if result is not None:
            return result
        strategy = "random"

    # --- Fallback: random global sample ---
    rand_func = dialect.random_func_name()
    return f'SELECT * FROM (\n{base_sql}\n) AS base\nORDER BY {rand_func}()\nLIMIT {max_rows}'


def _apply_stratified_sampling(
    base_sql: str,
    query_desc: "QueryDescription",
    stratify_field: str,
    max_rows: int,
    min_per: int,
    dialect: "SqlDialect",
    logger: logging.Logger,
) -> str | None:
    """
    Apply stratified sampling with window functions.
    
    Preserves proportions across discrete categories. With preserve_fields, the
    rows with the smallest and largest value of each stratum are drawn first, so
    they count towards its share instead of adding to the budget.
    
    Returns:
        SQL string with stratified sampling, or None if stratify field not found.
    """
    quote_char = dialect.quote_char
    qf = quote_identifier(stratify_field, quote_char)
    
    select_region = _select_region(base_sql)
    
    if qf not in select_region:
        logger.warning(
            "Result budget stratified sampling requested, but stratify field %s not present in SELECT; "
            "falling back to random sampling.",
            stratify_field,
        )
        return None

    rand_func = f"{dialect.random_func_name()}()"

    # Floor at one row per stratum. The proportional target truncates to 0 for
    # any category holding less than 1/max_rows of the rows, which removes the
    # category from the chart entirely (a whole tick strip disappears) -- far
    # more misleading than the handful of extra rows this costs.
    floor_per = max(min_per, 1)

    # Integer truncation: ClickHouse uses intDiv, others use cast
    if dialect.name == "clickhouse":
        proportional_expr = f"intDiv({max_rows} * cat_cnt, total_cnt)"
        floor_cap_expr = f"intDiv({max_rows}, greatest(strata.n_strata, 1))"
    else:
        proportional_expr = f"cast({max_rows} * cat_cnt / total_cnt as integer)"
        floor_cap_expr = f"cast({max_rows} / greatest(strata.n_strata, 1) as integer)"

    # A field with very high cardinality (e.g. 50k discrete colors) would
    # otherwise guarantee `floor_per` rows for EACH stratum, blowing the
    # result past max_rows by orders of magnitude (50k * 200 = 10M rows).
    # Shrink the floor as cardinality grows so the total stays bounded by
    # max_rows, but never below 1 so no category is fully dropped.
    floor_expr = f"greatest(least({floor_per}, {floor_cap_expr}), 1)"

    preserve_fields = query_desc.result_budget.preserve_fields
    preserved = (
        _resolve_preserve_quote_fields(preserve_fields, query_desc, select_region, quote_char)
        if preserve_fields
        else []
    )
    plain_scan = as_plain_scan(base_sql) if dialect.name == "clickhouse" else None
    if plain_scan is not None:
        return _stratify_plain_scan_clickhouse(
            plain_scan, qf, preserved, max_rows, floor_per,
            f"greatest({floor_expr}, {proportional_expr})", dialect,
        )

    row_source = "base"
    projection = "base.*"
    draw_order = rand_func
    if preserved:
        # Ranked by row_number, not compared with min()/max(): of many equal
        # smallest values only one row goes first, or they would crowd out the rest.
        ranks = {
            f"{RANK_COLUMN_PREFIX}{end}_{idx}": f"{field} {direction}"
            for idx, field in enumerate(preserved)
            for end, direction in (("min", "ASC"), ("max", "DESC"))
        }
        rank_exprs = ",\n      ".join(
            f"row_number() OVER (PARTITION BY {qf} ORDER BY {order}) AS {quote_identifier(name, quote_char)}"
            for name, order in ranks.items()
        )
        is_extreme = " OR ".join(f"{quote_identifier(name, quote_char)} = 1" for name in ranks)
        row_source = f"""(
    SELECT
      base.*,
      {rank_exprs}
    FROM base
  ) AS ranked"""
        projection = dialect.star_except(list(ranks))
        draw_order = f"CASE WHEN {is_extreme} THEN 0 ELSE 1 END, {rand_func}"

    return f"""
WITH base AS (
  {base_sql}
)
SELECT * FROM (
  SELECT
    {projection},
    row_number() OVER (PARTITION BY {qf} ORDER BY {draw_order}) AS rn,
    count(*) OVER (PARTITION BY {qf}) AS cat_cnt,
    count(*) OVER () AS total_cnt
  FROM {row_source}
) AS sampled
CROSS JOIN (
  SELECT count(DISTINCT {qf}) AS n_strata FROM base
) AS strata
WHERE rn <= greatest({floor_expr}, {proportional_expr})
""".strip()


def _stratify_plain_scan_clickhouse(
    base_sql: str,
    qf: str,
    preserved: list[str],
    max_rows: int,
    floor_per: int,
    share_expr: str,
    dialect: "SqlDialect",
) -> str:
    """
    Stratified sampling for a base query that returns table rows as they are.

    Ranking all rows of a table sorts them several times, which exceeds the time
    limit on hundreds of millions of rows. Here one GROUP BY collects what each
    category can need, and only those rows are ranked:

    - few: a random sample of fixed size, for categories with a small share
    - many: a random part of all rows, about 2 * max_rows over all categories
    - the rows with the smallest and the largest value of each preserved field
    """
    few_rows = max(SMALL_STRATUM_ROWS, floor_per)
    extreme = quote_identifier(f"{RANK_COLUMN_PREFIX}extreme", dialect.quote_char)
    helper_names = [f"{RANK_COLUMN_PREFIX}extreme"]
    extreme_aggs: List[str] = []
    extreme_arrays: List[str] = []
    rank_exprs: List[str] = []
    first_ranks: List[str] = []
    for idx, field in enumerate(preserved):
        ends: List[str] = []
        for end, func, direction in (("min", "argMin", "ASC"), ("max", "argMax", "DESC")):
            name = f"{RANK_COLUMN_PREFIX}{end}_{idx}"
            rank = quote_identifier(name, dialect.quote_char)
            helper_names.append(name)
            extreme_aggs.append(f"{func}(tuple(*), {field}) AS {RANK_COLUMN_PREFIX}{end}_row_{idx}")
            ends.append(f"({RANK_COLUMN_PREFIX}{end}_row_{idx}, 1)")
            # Sampled rows go first, so an extreme that is in the sample anyway is not added.
            rank_exprs.append(
                f"row_number() OVER (PARTITION BY {qf} ORDER BY {field} {direction}, {extreme}) AS {rank}"
            )
            first_ranks.append(f"{rank} = 1")
        # Of a category with only NULLs, argMin returns a row of default values.
        extreme_aggs.append(f"count({field}) > 0 AS {RANK_COLUMN_PREFIX}has_values_{idx}")
        extreme_arrays.append(f", if({RANK_COLUMN_PREFIX}has_values_{idx}, [{', '.join(ends)}], [])")

    aggregates = "".join(f",\n            {agg}" for agg in extreme_aggs)
    ranks = "".join(f",\n      {rank}" for rank in rank_exprs)
    is_extreme = " OR ".join(first_ranks) or "0"

    # untuple() loses the column names; the empty first part of the UNION sets them.
    return f"""
WITH base AS (
  {base_sql}
)
SELECT * FROM (
  SELECT
    {dialect.star_except(helper_names)},
    row_number() OVER (PARTITION BY {qf} ORDER BY CASE WHEN {is_extreme} THEN 0 ELSE 1 END, rand()) AS rn
  FROM (
    SELECT
      *{ranks}
    FROM (
      SELECT *, 0 AS {extreme}, 0 AS cat_cnt, 0 AS total_cnt, 0 AS n_strata FROM base WHERE 0
      UNION ALL
      SELECT untuple(tupleElement(drawn, 1)), tupleElement(drawn, 2), cat_cnt, total_cnt, n_strata
      FROM (
        SELECT
          cat_cnt, total_cnt, n_strata,
          arrayJoin(arrayConcat(
            arrayMap(r -> (r, 0), if({share_expr} > {few_rows}, {RANK_COLUMN_PREFIX}many, {RANK_COLUMN_PREFIX}few)){''.join(extreme_arrays)}
          )) AS drawn
        FROM (
          SELECT *, sum(cat_cnt) OVER () AS total_cnt, count({RANK_COLUMN_PREFIX}stratum) OVER () AS n_strata
          FROM (
            SELECT
            {qf} AS {RANK_COLUMN_PREFIX}stratum,
            count() AS cat_cnt,
            groupArraySample({few_rows})(tuple(*)) AS {RANK_COLUMN_PREFIX}few,
            groupArrayIf(tuple(*), rand() < 4294967296 * {2 * max_rows} / (SELECT count() FROM base)) AS {RANK_COLUMN_PREFIX}many{aggregates}
            FROM base
            GROUP BY {qf}
          ) AS counted
        ) AS strata
      ) AS drawn_rows
    ) AS candidates
  ) AS ranked
  WHERE {extreme} = 0 OR {is_extreme}
) AS strata
WHERE rn <= {share_expr}
""".strip()


def _apply_preserve_extremes(
    base_sql: str,
    query_desc: "QueryDescription",
    max_rows: int,
    dialect: "SqlDialect",
    logger: logging.Logger,
) -> str | None:
    """
    Apply preserve_extremes sampling strategy.

    Preserves min/max rows for stable axis scales in scatter plots.

    A base query that only scans goes to _sample_plain_scan. Any other one is
    evaluated exactly once: rows are ranked by every preserve column (ascending
    and descending) and by a random ordering in a single window pass, then the
    extremes and the random sample are selected from that one ranked set. A CTE/subquery is inlined at each reference rather than
    materialised, so ranking in one pass avoids re-running the (potentially
    join-heavy) base query per branch, and selecting from a single ranked set
    means an extreme row can never also come back as part of the sample.

    Returns:
        SQL string with extremes preserved, or None if no continuous fields found.
    """
    budget = query_desc.result_budget
    preserve_fields = getattr(budget, "preserve_fields", None)

    quote_char = dialect.quote_char
    select_region = _select_region(base_sql)
    quoted_columns = _resolve_preserve_quote_fields(
        preserve_fields, query_desc, select_region, quote_char
    )

    if not quoted_columns:
        logger.info(
            "preserve_extremes: no preserve columns found in SELECT; falling back to random"
        )
        return None

    rand_func = f"{dialect.random_func_name()}()"
    # Extremes are kept on top of the sample, so reserve their slots to stay
    # within max_rows.
    sample_limit = max(1, max_rows - len(quoted_columns) * 2)

    plain_scan = as_plain_scan(base_sql)
    if plain_scan is not None:
        return _sample_plain_scan(plain_scan, quoted_columns, sample_limit, rand_func, dialect)

    rank_exprs: List[str] = []
    rank_names: List[str] = []
    keep_predicates: List[str] = []

    def add_rank(name: str, order_sql: str, predicate_tmpl: str) -> None:
        quoted_name = quote_identifier(name, quote_char)
        rank_names.append(name)
        rank_exprs.append(f"row_number() OVER (ORDER BY {order_sql}) AS {quoted_name}")
        keep_predicates.append(predicate_tmpl.format(col=quoted_name))

    for idx, qf in enumerate(quoted_columns):
        add_rank(f"{RANK_COLUMN_PREFIX}min_{idx}", f"{qf} ASC", "{col} = 1")
        add_rank(f"{RANK_COLUMN_PREFIX}max_{idx}", f"{qf} DESC", "{col} = 1")

    add_rank(f"{RANK_COLUMN_PREFIX}sample", rand_func, "{col} <= " + str(sample_limit))

    ranked_select = ",\n    ".join(rank_exprs)
    keep_clause = "\n   OR ".join(keep_predicates)

    return f"""SELECT {dialect.star_except(rank_names)} FROM (
  SELECT
    *,
    {ranked_select}
  FROM (
{base_sql}
  ) AS base
) AS ranked
WHERE {keep_clause}
ORDER BY {quoted_columns[0]} ASC""".strip()


def _sample_plain_scan(
    base_sql: str,
    quoted_columns: list[str],
    sample_limit: int,
    rand_func: str,
    dialect: "SqlDialect",
) -> str:
    """
    preserve_extremes for a base query that returns table rows as they are.

    Ranking sorts every row of the table once per rank, which takes minutes and
    runs out of memory on hundreds of millions of rows. ORDER BY with a LIMIT
    only keeps the rows it returns, so the sample and each extreme are read in a
    scan of their own.

    An extreme row is added only if its value lies outside the sample, so a row
    of the sample never comes back twice.
    """
    extreme = quote_identifier(f"{RANK_COLUMN_PREFIX}extreme", dialect.quote_char)
    helper_names = [f"{RANK_COLUMN_PREFIX}extreme"]
    range_exprs: List[str] = []
    outside_sample: List[str] = []
    for idx, qf in enumerate(quoted_columns):
        for func, operator in (("min", "<"), ("max", ">")):
            name = f"{RANK_COLUMN_PREFIX}{func}_{idx}"
            bound = quote_identifier(name, dialect.quote_char)
            helper_names.append(name)
            range_exprs.append(f"{func}(CASE WHEN {extreme} = 0 THEN {qf} END) OVER () AS {bound}")
            outside_sample.append(f"{qf} {operator} {bound}")
            outside_sample.append(f"({bound} IS NULL AND {qf} IS NOT NULL)")

    base = f"(\n{base_sql}\n) AS base"
    extreme_rows = "\n    UNION ALL\n    ".join(
        f"SELECT * FROM (SELECT * FROM {base} ORDER BY {qf} {direction} LIMIT 1) AS e"
        for qf in quoted_columns
        for direction in ("ASC", "DESC")
    )
    ranges = ",\n    ".join(range_exprs)
    keep_clause = "\n   OR ".join(outside_sample)

    # DISTINCT: one row can be the extreme of several columns.
    return f"""SELECT {dialect.star_except(helper_names)} FROM (
  SELECT
    *,
    {ranges}
  FROM (
    SELECT *, 0 AS {extreme} FROM (
      SELECT * FROM {base} ORDER BY {rand_func} LIMIT {sample_limit}
    ) AS sample
    UNION ALL
    SELECT *, 1 AS {extreme} FROM (SELECT DISTINCT * FROM (
    {extreme_rows}
    ) AS candidates) AS extremes
  ) AS drawn
) AS marked
WHERE {extreme} = 0
   OR {keep_clause}
ORDER BY {quoted_columns[0]} ASC"""
