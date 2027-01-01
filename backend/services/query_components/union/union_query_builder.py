# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Builder responsible for translating UNION virtual tables into SQL."""

from __future__ import annotations

import logging
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

from backend.dialects.aggregations import union_reaggregation
from backend.dialects import quote_identifier
from backend.dialects.base import SqlDialect
from backend.exceptions import QueryGenerationError
from backend.models.data_source import TableJoinDefinition, VirtualTableDefinition
from backend.models.query import Dimension, Filter, Measure, QueryDescription

from backend.services.query_components.result_budget_applier import apply_result_budget
from backend.services.query_components.sql_text import split_at_top_level_from
from backend.services.query_components.window_calc_builder import (
    apply_window_calcs,
    strip_window_calcs,
)
from backend.services.query_components.union.source_filter_builder import (
    build_source_filter_where_clauses,
    build_source_only_query,
)
from backend.services.query_components.union.measure_casts import clickhouse_measure_casts
from backend.services.query_components.union.null_column_builder import (
    build_null_column,
    build_null_only_query,
    rebuild_select_with_nulls,
)
from backend.services.query_components.union.filter_scoping import (
    scope_filters_to_union_branch,
)
from backend.services.query_components.union.virtual_column_checker import (
    get_virtual_column_source_fields,
    can_compute_virtual_column,
)


def needs_outer_aggregation(query_desc: QueryDescription) -> bool:
    """True when the union wrapper re-aggregates per-branch measure values.

    Any dimension -- including _source_database/_source_table -- keys each output
    row to a single branch, so its value passes through the wrapper unmerged.
    """
    return (
        bool(query_desc.measures)
        and not query_desc.dimensions
        and not query_desc.orderBy
        and not bool(getattr(query_desc, "force_raw_rows", False))
    )


class UnionQueryBuilder:
    """Encapsulates the UNION-specific translation previously in QueryService."""

    def __init__(
        self,
        translate_single_table: Callable[[QueryDescription, str, str, bool, bool, Optional[object]], Tuple[str, List[Dict]]],
        *,
        connector: Optional[Any] = None,
        logger: Optional[logging.Logger] = None,
    ) -> None:
        self._translate_single_table = translate_single_table
        self._connector = connector
        self._logger = logger or logging.getLogger(__name__)

    def _get_table_columns(self, database: str, table_name: str) -> Dict[str, str]:
        """
        Get a mapping of column names to their data types for a specific table.
        
        Args:
            database: Database name
            table_name: Table name
            
        Returns:
            Dict mapping column name → data type.  Empty dict means
            "no column info available" (assume all columns exist).
        """
        if not self._connector:
            return {}
        
        try:
            columns = self._connector.list_columns(database, table_name)
            column_map = {col.name: col.data_type for col in columns}
            self._logger.debug(f"Table {database}.{table_name} has {len(column_map)} columns")
            return column_map
        except Exception as e:
            self._logger.warning(f"Could not fetch columns for {database}.{table_name}: {e}. Assuming all fields exist.")
            return {}

    def _get_branch_columns(
        self, database: str, table_name: str, joined_tables: List[TableJoinDefinition]
    ) -> Dict[str, str]:
        """Columns one branch can supply (name → data type).

        With JOINs these are the columns of all its tables, named `table.column`
        as the fields are.  Empty means "no column info available".
        """
        if not joined_tables:
            return self._get_table_columns(database, table_name)

        columns: Dict[str, str] = {}
        for name in [table_name, *(join.table_name for join in joined_tables)]:
            table_columns = self._get_table_columns(database, name)
            if not table_columns:
                return {}
            columns.update({f"{name}.{column}": data_type for column, data_type in table_columns.items()})
        return columns

    def _get_vc_source_map(
        self, query_desc: QueryDescription, table_refs: List[Tuple[str, str]]
    ) -> Dict[str, List[str]]:
        """The source columns of each virtual column, by its name."""
        if not query_desc.virtual_columns:
            return {}
        known_columns = {
            column
            for database, table in table_refs
            for column in self._get_branch_columns(
                database, table, query_desc.virtual_table.joined_tables
            )
        }
        return get_virtual_column_source_fields(query_desc.virtual_columns, self._logger, known_columns)

    @staticmethod
    def _branch_virtual_table(
        virtual_table: VirtualTableDefinition, table_name: str
    ) -> Optional[VirtualTableDefinition]:
        """The JOINs a branch repeats in its own database, or None for a plain table."""
        if not virtual_table.joined_tables:
            return None
        return virtual_table.model_copy(
            update={"primary_table": table_name, "mode": "join", "union_tables": []}
        )

    def _scope_filters_for_branch(
        self,
        single_desc: QueryDescription,
        database: str,
        table_name: str,
        table_columns: Dict[str, str],
        vc_source_map: Dict[str, Any],
    ) -> bool:
        """Restrict a branch's filters to the fields its table actually has.

        Mutates `single_desc.filters`.  Returns False when the branch cannot
        contribute any row and should be left out of the UNION — see
        `filter_scoping` for why that is now limited to NULL-excluding filters.
        """
        scoped = scope_filters_to_union_branch(
            single_desc.filters,
            table_columns,
            {m.alias for m in (single_desc.measures or []) if m.alias},
            lambda name: (
                name in vc_source_map
                and can_compute_virtual_column(name, vc_source_map, table_columns)
            ),
            table_name=table_name,
        )

        if scoped.blocking_fields:
            self._logger.info(
                "Skipping table %s.%s — filter on %s excludes NULLs and the field is absent "
                "here; all rows would be filtered out anyway",
                database, table_name, scoped.blocking_fields,
            )
            return False

        if scoped.ignored_fields:
            self._logger.info(
                "Table %s.%s: filter(s) on %s not applied — field absent from this table or "
                "the filter is limited to other tables",
                database, table_name, scoped.ignored_fields,
            )

        single_desc.filters = scoped.kept
        return True

    def _parse_table_references(
        self, 
        query_desc: QueryDescription
    ) -> List[Tuple[str, str]]:
        """Extract list of (database, table_name) tuples from query description."""
        virtual_table = query_desc.virtual_table
        primary_db = query_desc.target_database or ""
        
        # Parse primary table
        if not primary_db and '/' in virtual_table.primary_table:
            parts = virtual_table.primary_table.split('/', 1)
            primary_db, primary_table = parts if len(parts) == 2 else (primary_db, virtual_table.primary_table)
            table_refs = [(primary_db, primary_table)]
        else:
            table_refs = [(primary_db, virtual_table.primary_table)]
        
        # Parse union tables
        for ut in virtual_table.union_tables:
            if (ut.database is None or ut.database == "") and '/' in ut.table_name:
                parts = ut.table_name.split('/', 1)
                db, table = parts if len(parts) == 2 else (primary_db, ut.table_name)
            else:
                db = ut.database if ut.database else primary_db
                table = ut.table_name
            table_refs.append((db, table))
        
        return table_refs

    def _build_field_lists(
        self,
        query_desc: QueryDescription
    ) -> Tuple[List[Tuple[str, Dimension]], List[Tuple[str, Measure]]]:
        """Build ordered lists of (field_key, field) tuples for dimensions and measures."""
        dimension_fields = []
        for dim in query_desc.dimensions:
            if dim.field not in ("_source_database", "_source_table"):
                field_key = f"{dim.field}_{dim.date_part}_{dim.date_mode}" if (dim.date_part and dim.date_mode) else dim.field
                dimension_fields.append((field_key, dim))
        
        measure_fields = []
        for measure in query_desc.measures:
            field_key = measure.alias if measure.alias else f"{measure.aggregation}({measure.field})"
            measure_fields.append((field_key, measure))
        
        return dimension_fields, measure_fields

    def _split_fields_for_table(
        self,
        all_dimension_fields: List[Tuple[str, Dimension]],
        all_measure_fields: List[Tuple[str, Measure]],
        table_columns: Dict[str, str],
        vc_source_map: Dict[str, Any],
    ) -> Tuple[List[Dimension], List[str], List[Measure], List[Tuple[str, Measure]]]:
        """Split the requested fields into those a table has and those it lacks.

        Returns (existing_dimensions, missing_dimension_keys, existing_measures,
        missing_measure_keys).  For virtual columns, the source fields must exist.
        """
        existing_dimensions = []
        missing_dimension_keys = []
        for field_key, dim in all_dimension_fields:
            if dim.field in vc_source_map:
                if can_compute_virtual_column(dim.field, vc_source_map, table_columns):
                    existing_dimensions.append(dim)
                else:
                    missing_dimension_keys.append(field_key)
            elif not table_columns or dim.field in table_columns:
                existing_dimensions.append(dim)
            else:
                missing_dimension_keys.append(field_key)

        existing_measures = []
        missing_measure_keys = []
        for field_key, measure in all_measure_fields:
            # COUNT(*) is valid for any table; it does not require a column named "*".
            is_star_count = measure.aggregation == "count" and measure.field == "*"
            is_virtual = measure.field in vc_source_map
            if is_virtual and can_compute_virtual_column(measure.field, vc_source_map, table_columns):
                existing_measures.append(measure)
            elif not table_columns or measure.field in table_columns or is_star_count:
                existing_measures.append(measure)
            else:
                missing_measure_keys.append((field_key, measure))

        return existing_dimensions, missing_dimension_keys, existing_measures, missing_measure_keys

    def _build_outer_query(
        self,
        union_sql: str,
        all_measure_fields: List[Tuple[str, Measure]],
        needs_outer_aggregation: bool,
        needs_distinct: bool,
        distinct_columns: List[str],
        source_db_filters: List[Filter],
        source_table_filters: List[Filter],
        query_desc: QueryDescription,
        quote_char: str,
        dialect: SqlDialect,
    ) -> str:
        """
        Build the outer query wrapper around UNION SQL for aggregation, DISTINCT, WHERE, ORDER BY, LIMIT.
        
        Args:
            union_sql: The UNION ALL SQL
            all_measure_fields: All measure fields requested
            needs_outer_aggregation: Whether to apply outer aggregation
            needs_distinct: Whether to apply DISTINCT
            distinct_columns: Columns to apply DISTINCT on
            source_db_filters: Filters on _source_database
            source_table_filters: Filters on _source_table
            query_desc: Query description with orderBy, limit, offset
            quote_char: Quote character to use
            dialect: SQL dialect, for string literals
            
        Returns:
            Complete SQL with outer query wrapper
        """
        if needs_outer_aggregation:
            # Build outer aggregation query for measure-only queries
            # Re-aggregate across all union results to get overall min/max/sum/etc
            select_parts = []
            for field_key, measure in all_measure_fields:
                quoted = quote_identifier(field_key, quote_char)
                # How each aggregation merges across branches lives in one table
                # (backend.dialects.aggregations.UNION_REAGGREGATION).  Reaching
                # here with an unmergeable one is impossible: translate() rejects
                # those before any SQL is built.
                outer = union_reaggregation(measure.aggregation)
                if outer is None:
                    select_parts.append(quoted)
                else:
                    select_parts.append(f"{outer}({quoted}) AS {quoted}")
            
            outer_sql = f"SELECT {', '.join(select_parts)} FROM (\n{union_sql}\n) AS union_result"
            self._logger.info("Applied outer aggregation for measure-only UNION query to get overall min/max/sum")
        elif needs_distinct and distinct_columns:
            # For fetch_filter_values queries, we want unique values across all tables
            # so we should NOT include source tracking columns (they cause duplicates)
            # For regular dimension-only queries, we include source columns for identification
            if query_desc.fetch_filter_values:
                columns_list = ", ".join(distinct_columns)
                outer_sql = f"SELECT DISTINCT {columns_list} FROM (\n{union_sql}\n) AS union_result"
                self._logger.info("Applied DISTINCT to filter value query in UNION mode (unique across all tables)")
            else:
                # Include source tracking columns in the SELECT even with DISTINCT
                # They're excluded from the DISTINCT list but must be in the result
                all_columns = distinct_columns + [
                    f"{quote_char}_source_database{quote_char}",
                    f"{quote_char}_source_table{quote_char}"
                ]
                columns_list = ", ".join(all_columns)
                outer_sql = f"SELECT DISTINCT {columns_list} FROM (\n{union_sql}\n) AS union_result"
                self._logger.info("Applied DISTINCT to dimension-only UNION query (including source columns)")
        else:
            outer_sql = f"SELECT * FROM (\n{union_sql}\n) AS union_result"

        # Build WHERE clauses for source tracking filters
        where_clauses = []
        where_clauses.extend(build_source_filter_where_clauses(source_db_filters, dialect))
        where_clauses.extend(build_source_filter_where_clauses(source_table_filters, dialect))

        if where_clauses:
            outer_sql += f"\nWHERE {' AND '.join(where_clauses)}"

        if query_desc.orderBy:
            order_fragments = []
            for order in query_desc.orderBy:
                direction = "DESC" if order.direction == 'desc' else "ASC"
                order_fragments.append(f"{quote_identifier(order.field, quote_char)} {direction}")
            outer_sql += f"\nORDER BY {', '.join(order_fragments)}"

        if query_desc.limit is not None:
            outer_sql += f"\nLIMIT {query_desc.limit}"
            if query_desc.offset:
                outer_sql += f" OFFSET {query_desc.offset}"

        return outer_sql

    # ── CDF + UNION path ─────────────────────────────────────────────────────

    def _translate_cdf_union(
        self,
        query_desc: QueryDescription,
        table_refs: List[Tuple[str, str]],
        *,
        db_type: str,
        quote_char: str,
        with_sampling: bool,
        with_optimization: bool,
        optimizer: Optional[object],
    ) -> Tuple[str, List[Dict]]:
        """Handle CDF queries across UNION ALL tables.

        CDF queries bypass the standard dimension/measure pipeline and build
        their own SELECT (quantile breakpoints).  The normal UNION alignment
        logic (rebuild_select_with_nulls) cannot be applied, so we translate
        each sub-table independently and stitch the results together.
        """
        from backend.dialects import get_dialect
        dialect = get_dialect(db_type)

        union_queries: List[str] = []
        vc_source_map = self._get_vc_source_map(query_desc, table_refs)

        for database, table_name in table_refs:
            if hasattr(query_desc, "model_copy"):
                single_desc = query_desc.model_copy(deep=True)
            else:  # pragma: no cover
                single_desc = query_desc.copy(deep=True)

            single_desc.target_table = table_name
            single_desc.target_database = database
            single_desc.virtual_table = self._branch_virtual_table(query_desc.virtual_table, table_name)
            single_desc.result_budget = None
            single_desc.filters = [
                f for f in single_desc.filters
                if f.field not in ("_source_database", "_source_table")
            ]
            single_desc.orderBy = []
            single_desc.limit = None
            single_desc.offset = None

            # _source_database / _source_table are synthetic columns injected
            # by the union wrapper — they don't exist in source tables.  Strip
            # them from partition fields so the per-table CDF query doesn't try
            # to SELECT / GROUP BY a non-existent column.
            if single_desc.cdf_partition_fields:
                single_desc.cdf_partition_fields = [
                    pf for pf in single_desc.cdf_partition_fields
                    if pf not in ("_source_database", "_source_table")
                ]

            # Filters can only be evaluated by the tables that have the field; the
            # others keep their rows (see filter_scoping).
            if not self._scope_filters_for_branch(
                single_desc,
                database,
                table_name,
                self._get_branch_columns(database, table_name, query_desc.virtual_table.joined_tables),
                vc_source_map,
            ):
                continue

            single_sql, _ = self._translate_single_table(
                single_desc,
                table_name,
                db_type,
                with_sampling=with_sampling,
                with_optimization=with_optimization,
                optimizer=optimizer,
                connector=self._connector,
            )

            split_sql = split_at_top_level_from(single_sql)
            if split_sql:
                select_part, from_part = split_sql
                select_part = select_part.rstrip()
                if select_part.endswith(","):
                    select_part = select_part[:-1]
                modified_sql = (
                    f"{select_part}, "
                    f"{dialect.string_literal(database)} AS {quote_char}_source_database{quote_char}, "
                    f"{dialect.string_literal(table_name)} AS {quote_char}_source_table{quote_char} "
                    f"FROM{from_part}"
                )
                union_queries.append(f"({modified_sql})")
            else:
                union_queries.append(f"({single_sql})")

        if not union_queries:
            return "SELECT 1 WHERE 1=0", []

        union_sql = "\nUNION ALL\n".join(union_queries)

        # Outer query for source filters, ORDER BY, LIMIT
        source_db_filters = [f for f in query_desc.filters if f.field == "_source_database"]
        source_table_filters = [f for f in query_desc.filters if f.field == "_source_table"]
        needs_outer = (
            bool(query_desc.orderBy)
            or query_desc.limit is not None
            or query_desc.offset is not None
            or bool(source_db_filters)
            or bool(source_table_filters)
        )

        if needs_outer:
            final_sql = f"SELECT * FROM (\n{union_sql}\n) AS union_result"

            where_clauses: List[str] = []
            where_clauses.extend(build_source_filter_where_clauses(source_db_filters, dialect))
            where_clauses.extend(build_source_filter_where_clauses(source_table_filters, dialect))
            if where_clauses:
                final_sql += f"\nWHERE {' AND '.join(where_clauses)}"

            if query_desc.orderBy:
                order_fragments = []
                for order in query_desc.orderBy:
                    direction = "DESC" if order.direction == "desc" else "ASC"
                    order_fragments.append(f"{quote_identifier(order.field, quote_char)} {direction}")
                final_sql += f"\nORDER BY {', '.join(order_fragments)}"

            if query_desc.limit is not None:
                final_sql += f"\nLIMIT {query_desc.limit}"
                if query_desc.offset:
                    final_sql += f" OFFSET {query_desc.offset}"
        else:
            final_sql = union_sql

        final_sql = apply_result_budget(final_sql, query_desc, dialect=dialect, logger=self._logger)

        self._logger.info("Generated CDF UNION ALL query: %s...", final_sql[:200])
        return final_sql, []

    def _translate_box_plot_union(
        self,
        query_desc: QueryDescription,
        table_refs: List[Tuple[str, str]],
        *,
        db_type: str,
        quote_char: str,
        with_sampling: bool,
        with_optimization: bool,
        optimizer: Optional[object],
    ) -> Tuple[str, List[Dict]]:
        """Handle box-plot summary queries across UNION ALL tables."""
        from backend.dialects import get_dialect
        dialect = get_dialect(db_type)

        union_queries: List[str] = []
        vc_source_map = self._get_vc_source_map(query_desc, table_refs)

        for database, table_name in table_refs:
            if hasattr(query_desc, "model_copy"):
                single_desc = query_desc.model_copy(deep=True)
            else:  # pragma: no cover
                single_desc = query_desc.copy(deep=True)

            single_desc.target_table = table_name
            single_desc.target_database = database
            single_desc.virtual_table = self._branch_virtual_table(query_desc.virtual_table, table_name)
            single_desc.result_budget = None
            single_desc.filters = [
                f for f in single_desc.filters
                if f.field not in ("_source_database", "_source_table")
            ]
            single_desc.orderBy = []
            single_desc.limit = None
            single_desc.offset = None
            single_desc.dimensions = [
                dim for dim in single_desc.dimensions
                if dim.field not in ("_source_database", "_source_table")
            ]
            if single_desc.box_plot_color_field in ("_source_database", "_source_table"):
                single_desc.box_plot_color_field = None

            # Filters can only be evaluated by the tables that have the field; the
            # others keep their rows (see filter_scoping).
            if not self._scope_filters_for_branch(
                single_desc,
                database,
                table_name,
                self._get_branch_columns(database, table_name, query_desc.virtual_table.joined_tables),
                vc_source_map,
            ):
                continue

            single_sql, _ = self._translate_single_table(
                single_desc,
                table_name,
                db_type,
                with_sampling=with_sampling,
                with_optimization=with_optimization,
                optimizer=optimizer,
                connector=self._connector,
            )

            split_sql = split_at_top_level_from(single_sql)
            if split_sql:
                select_part, from_part = split_sql
                select_part = select_part.rstrip()
                if select_part.endswith(","):
                    select_part = select_part[:-1]
                modified_sql = (
                    f"{select_part}, "
                    f"{dialect.string_literal(database)} AS {quote_char}_source_database{quote_char}, "
                    f"{dialect.string_literal(table_name)} AS {quote_char}_source_table{quote_char} "
                    f"FROM{from_part}"
                )
                union_queries.append(f"({modified_sql})")
            else:
                union_queries.append(f"({single_sql})")

        if not union_queries:
            return "SELECT 1 WHERE 1=0", []

        union_sql = "\nUNION ALL\n".join(union_queries)

        source_db_filters = [f for f in query_desc.filters if f.field == "_source_database"]
        source_table_filters = [f for f in query_desc.filters if f.field == "_source_table"]
        needs_outer = (
            bool(query_desc.orderBy)
            or query_desc.limit is not None
            or query_desc.offset is not None
            or bool(source_db_filters)
            or bool(source_table_filters)
        )

        if needs_outer:
            final_sql = f"SELECT * FROM (\n{union_sql}\n) AS union_result"

            where_clauses: List[str] = []
            where_clauses.extend(build_source_filter_where_clauses(source_db_filters, dialect))
            where_clauses.extend(build_source_filter_where_clauses(source_table_filters, dialect))
            if where_clauses:
                final_sql += f"\nWHERE {' AND '.join(where_clauses)}"

            if query_desc.orderBy:
                order_fragments = []
                for order in query_desc.orderBy:
                    direction = "DESC" if order.direction == "desc" else "ASC"
                    order_fragments.append(f"{quote_identifier(order.field, quote_char)} {direction}")
                final_sql += f"\nORDER BY {', '.join(order_fragments)}"

            if query_desc.limit is not None:
                final_sql += f"\nLIMIT {query_desc.limit}"
                if query_desc.offset:
                    final_sql += f" OFFSET {query_desc.offset}"
        else:
            final_sql = union_sql

        final_sql = apply_result_budget(final_sql, query_desc, dialect=dialect, logger=self._logger)

        self._logger.info("Generated box-plot UNION ALL query: %s...", final_sql[:200])
        return final_sql, []

    # ── Main entry point ─────────────────────────────────────────────────────

    def translate(
        self,
        query_desc: QueryDescription,
        *,
        db_type: str,
        quote_char: str,
        with_sampling: bool,
        with_optimization: bool,
        optimizer: Optional[object],
    ) -> Tuple[str, List[Dict]]:
        from backend.dialects import get_dialect
        dialect = get_dialect(db_type)

        virtual_table = query_desc.virtual_table
        if not virtual_table or virtual_table.mode != "union":
            raise ValueError("Query description must have virtual_table in union mode")

        # Only a measure-only query merges per-branch values in the outer
        # wrapper; with any dimension present each row comes from one branch and
        # every aggregation is exact.  Reject only what would actually be merged
        # wrongly (a median of medians is not the median; arg_max would need the
        # ordering column, which branches do not project).
        if needs_outer_aggregation(query_desc):
            unmergeable = [
                (m.aggregation, m.alias) for m in (query_desc.measures or [])
                if union_reaggregation(m.aggregation) is None
            ]
            if unmergeable:
                names = sorted({aggregation for aggregation, _ in unmergeable})
                aliases = [alias for _, alias in unmergeable]
                raise QueryGenerationError(
                    f"Aggregation(s) {', '.join(repr(n) for n in names)} cannot be "
                    "computed as a single value across stacked (union) tables, "
                    "because each table is aggregated separately and the overall "
                    "value cannot be derived from the per-table results: "
                    f"{', '.join(aliases)}. Add a dimension (e.g. Source Database) "
                    "to get one value per table."
                )

        # Parse table references from query
        table_refs = self._parse_table_references(query_desc)
        self._logger.info("Building UNION ALL query for tables: %s", 
                         [f"{db}.{tbl}" if db else tbl for db, tbl in table_refs])

        # Every branch repeats the JOINs in its own database, and their keys name
        # the primary table, so each branch has to be that table.
        if virtual_table.joined_tables:
            primary_name = table_refs[0][1]
            other_tables = sorted({table for _db, table in table_refs if table != primary_name})
            if other_tables:
                raise QueryGenerationError(
                    f"Joins can only be combined with unions of the table {primary_name} "
                    f"from other databases, not with: {', '.join(other_tables)}"
                )

        # CDF queries use their own SELECT construction (quantile breakpoints);
        # the standard dimension/measure alignment does not apply.
        if query_desc.query_mode == "cdf" and query_desc.cdf_fields:
            return self._translate_cdf_union(
                query_desc,
                table_refs,
                db_type=db_type,
                quote_char=quote_char,
                with_sampling=with_sampling,
                with_optimization=with_optimization,
                optimizer=optimizer,
            )

        if query_desc.query_mode == "box_plot" and query_desc.box_plot_fields:
            return self._translate_box_plot_union(
                query_desc,
                table_refs,
                db_type=db_type,
                quote_char=quote_char,
                with_sampling=with_sampling,
                with_optimization=with_optimization,
                optimizer=optimizer,
            )

        # Fetch column information for all tables (name → data_type)
        table_columns_map: Dict[Tuple[str, str], Dict[str, str]] = {
            (db, table): self._get_branch_columns(db, table, virtual_table.joined_tables)
            for db, table in table_refs
        }
        
        # Build a merged column type map across all tables so that NULL placeholders
        # for missing columns use the correct type from sibling tables.
        merged_column_types: Dict[str, str] = {}
        for col_map in table_columns_map.values():
            for col_name, col_type in col_map.items():
                if col_name not in merged_column_types:
                    merged_column_types[col_name] = col_type
        
        # Build map of virtual column source fields for determining availability per-table
        vc_source_map = get_virtual_column_source_fields(
            query_desc.virtual_columns, self._logger, merged_column_types.keys()
        )
        
        # Build ordered field lists
        all_dimension_fields, all_measure_fields = self._build_field_lists(query_desc)

        measure_casts = {
            field_key: clickhouse_measure_casts(
                measure, table_columns_map.values(), query_desc.virtual_columns, query_desc.column_casts
            )
            for field_key, measure in all_measure_fields
        } if dialect.name == 'clickhouse' else {}

        fields_by_table = {
            ref: self._split_fields_for_table(
                all_dimension_fields, all_measure_fields, table_columns_map.get(ref, {}), vc_source_map
            )
            for ref in table_refs
        }
        # Requested fields some tables have and others lack (fields no table has
        # do not count).
        missing_key_sets = [
            set(missing_dims) | {key for key, _m in missing_measures}
            for _dims, missing_dims, _measures, missing_measures in fields_by_table.values()
        ]
        table_specific_keys = (
            set().union(*missing_key_sets) - set.intersection(*missing_key_sets)
            if missing_key_sets else set()
        )

        union_queries: List[str] = []
        for database, table_name in table_refs:
            table_columns = table_columns_map.get((database, table_name), {})
            
            # Check for source tracking dimensions
            has_source_db_dim = any(d.field == "_source_database" for d in query_desc.dimensions)
            has_source_table_dim = any(d.field == "_source_table" for d in query_desc.dimensions)

            # Special case: only source tracking columns requested
            if (has_source_db_dim or has_source_table_dim) and not all_dimension_fields and not all_measure_fields:
                simple_sql = build_source_only_query(
                    database, table_name, has_source_db_dim, has_source_table_dim, dialect
                )
                union_queries.append(f"({simple_sql})")
                continue

            # Build query for this table with consistent column order
            # Create a query descriptor with only fields that exist in this table
            if hasattr(query_desc, "model_copy"):
                single_table_desc = query_desc.model_copy(deep=True)
            else:  # pragma: no cover - fallback for Pydantic < 2.0
                single_table_desc = query_desc.copy(deep=True)
            single_table_desc.target_table = table_name
            single_table_desc.target_database = database
            single_table_desc.virtual_table = self._branch_virtual_table(virtual_table, table_name)
            # Don't apply result_budget to sub-queries - it will be applied to the final UNION SQL
            single_table_desc.result_budget = None

            existing_dimensions, missing_dimension_keys, existing_measures, missing_measure_keys = (
                fields_by_table[(database, table_name)]
            )

            single_table_desc.dimensions = existing_dimensions
            # Window calcs are applied once over the merged union result (at the
            # end of this method), never per sub-table: a per-table diff would be
            # wrong and the windowed SELECT would break the
            # rebuild_select_with_nulls alignment below.  Copies, because the
            # requested measures still need their calcs then.
            single_table_desc.measures = [m.model_copy() for m in existing_measures]
            strip_window_calcs(single_table_desc)
            # Filter out source tracking filters (handled in outer query)
            single_table_desc.filters = [f for f in single_table_desc.filters 
                                        if f.field not in ("_source_database", "_source_table")]
            single_table_desc.orderBy = []
            single_table_desc.limit = None
            single_table_desc.offset = None

            # Filters on fields this table does not have cannot be referenced here
            # (ClickHouse/DuckDB would error with UNKNOWN_IDENTIFIER); they are scoped
            # to the tables that do carry the field instead of dropping this one.
            if not self._scope_filters_for_branch(
                single_table_desc, database, table_name, table_columns, vc_source_map
            ):
                continue

            # A branch missing only some table-specific fields still contributes
            # (a Y field from each table keeps both series).  Missing all of them,
            # its rows carry values only in fields every table shares -- e.g. a
            # discrete color -- and show up as NULL categories of the others.
            missing_keys = set(missing_dimension_keys) | {key for key, _m in missing_measure_keys}
            if table_specific_keys and table_specific_keys <= missing_keys:
                self._logger.info(
                    "Skipping table %s.%s - has none of the table-specific fields %s",
                    database, table_name, sorted(table_specific_keys),
                )
                continue

            # Skip tables that have no measures when measures are requested
            # This prevents tables without the requested fields from polluting results with NULL rows
            if all_measure_fields and not existing_measures:
                self._logger.info(f"Skipping table {table_name} - has dimensions but none of the requested measures")
                continue

            # Check if ALL fields are missing from this table
            if table_columns and not existing_dimensions and not existing_measures:
                single_sql = build_null_only_query(
                    database, table_name, missing_dimension_keys, missing_measure_keys, dialect,
                    virtual_columns=query_desc.virtual_columns,
                    column_types=merged_column_types,
                    measure_casts=measure_casts,
                    logger=self._logger,
                )
            else:
                # Generate SQL for fields that exist in this table
                single_sql, _ = self._translate_single_table(
                    single_table_desc,
                    table_name,
                    db_type,
                    with_sampling=with_sampling,
                    with_optimization=with_optimization,
                    optimizer=optimizer,
                    connector=self._connector,
                )
                
                # Rebuild SELECT clause to include all fields in correct order, with NULLs for missing
                single_sql = rebuild_select_with_nulls(
                    single_sql, all_dimension_fields, all_measure_fields,
                    table_columns, table_name, dialect,
                    virtual_columns=query_desc.virtual_columns,
                    vc_source_map=vc_source_map,
                    can_compute_virtual_column_fn=can_compute_virtual_column,
                    column_types=merged_column_types,
                    measure_casts=measure_casts,
                    logger=self._logger,
                )

            # Add source tracking columns to the query
            split_sql = split_at_top_level_from(single_sql)
            if split_sql:
                select_part, from_part = split_sql
                select_part = select_part.rstrip()
                if select_part.endswith(','):
                    select_part = select_part[:-1]
                
                # Add both _source_database and _source_table
                modified_sql = (
                    f"{select_part}, "
                    f"{dialect.string_literal(database)} AS {quote_char}_source_database{quote_char}, "
                    f"{dialect.string_literal(table_name)} AS {quote_char}_source_table{quote_char} "
                    f"FROM{from_part}"
                )
                union_queries.append(f"({modified_sql})")
            else:
                union_queries.append(f"({single_sql})")

        # If every table was skipped (e.g. schema mismatch), return a safe empty result
        # instead of generating invalid SQL like `FROM (\n\n) AS union_result`.
        if not union_queries:
            if all_measure_fields:
                parts = [f"0 AS {quote_identifier(field_key, quote_char)}" for field_key, _m in all_measure_fields]
                return f"SELECT {', '.join(parts)}", []
            return "SELECT 1 WHERE 1=0", []

        union_sql = "\nUNION ALL\n".join(union_queries)

        # Determine if DISTINCT is needed:
        # 1. Explicitly requested via fetch_filter_values flag
        # 2. For dimension-only queries (no measures) to avoid duplicate combinations in UNION
        has_dimensions = bool(all_dimension_fields)
        has_measures = bool(all_measure_fields)
        is_force_raw = bool(getattr(query_desc, "force_raw_rows", False))
        needs_distinct = (not is_force_raw) and (
            query_desc.fetch_filter_values is True or (has_dimensions and not has_measures)
        )
        
        # Measure-only queries need the overall value across all union results,
        # e.g. the MIN/MAX probes that compute filter ranges.
        do_outer_aggregation = needs_outer_aggregation(query_desc)

        distinct_columns: List[str] = []
        if needs_distinct:
            for dim in query_desc.dimensions:
                # For filter value queries, include source tracking columns when they ARE the dimension
                # For other queries, skip them to avoid affecting DISTINCT on real data columns
                if dim.field in ("_source_database", "_source_table"):
                    if query_desc.fetch_filter_values:
                        # Include source tracking column - we want unique values for the filter dropdown
                        distinct_columns.append(quote_identifier(dim.field, quote_char))
                    continue
                if dim.date_part and dim.date_mode:
                    col_name = f"{dim.field}_{dim.date_part}_{dim.date_mode}"
                else:
                    col_name = dim.field
                distinct_columns.append(quote_identifier(col_name, quote_char))
            
            if query_desc.fetch_filter_values:
                self._logger.info(
                    "Filter value query (fetch_filter_values=True) - will apply DISTINCT on: %s",
                    distinct_columns,
                )
            else:
                self._logger.info(
                    "Dimension-only UNION query - will apply DISTINCT to avoid duplicate combinations on: %s",
                    distinct_columns,
                )

        # Get filters for source tracking columns
        source_db_filters = [f for f in query_desc.filters if f.field == "_source_database"]
        source_table_filters = [f for f in query_desc.filters if f.field == "_source_table"]
        needs_outer_query = (
            bool(query_desc.orderBy)
            or query_desc.limit is not None
            or query_desc.offset is not None
            or bool(source_db_filters)
            or bool(source_table_filters)
            or needs_distinct
            or do_outer_aggregation
        )

        if needs_outer_query:
            final_sql = self._build_outer_query(
                union_sql, all_measure_fields, do_outer_aggregation,
                needs_distinct, distinct_columns, source_db_filters, source_table_filters,
                query_desc, quote_char, dialect
            )
        else:
            final_sql = union_sql

        # Apply window calcs (table calculations) once over the merged union
        # result, before result-budget sampling so sampling sees final values.
        from backend.dialects import get_dialect
        dialect = get_dialect(db_type)
        final_sql = apply_window_calcs(final_sql, query_desc, dialect=dialect, logger=self._logger)

        # Apply result budget to the final UNION SQL (not to individual sub-queries)
        final_sql = apply_result_budget(final_sql, query_desc, dialect=dialect, logger=self._logger)

        self._logger.info("Generated UNION ALL query: %s...", final_sql[:200])
        return final_sql, []
