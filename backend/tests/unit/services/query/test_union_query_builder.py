# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
from unittest.mock import MagicMock

import pytest

from backend.exceptions import QueryGenerationError
from backend.models.data_source import (
    TableJoinDefinition,
    UnionTableDefinition,
    VirtualColumnDefinition,
    VirtualTableDefinition,
)
from backend.models.query import BoxPlotField, Dimension, Filter, Measure, QueryDescription
from backend.connectors.base import Column
from backend.services.query_service import QueryService


def test_union_query_injects_source_table_column():
    query_description = QueryDescription(
        target_table="sales_2023",
        target_database="analytics",
        dimensions=[Dimension(field="category", flavour="discrete")],
        virtual_table=VirtualTableDefinition(
            primary_table="sales_2023",
            mode="union",
            union_tables=[UnionTableDefinition(table_name="sales_2024")],
        ),
    )

    query_sql, metadata = QueryService().translate_to_sql(
        query_description,
        table_name="sales_2023",
        db_type="duckdb",
        with_optimization=False,
    )

    assert "UNION ALL" in query_sql
    assert "'sales_2023' AS \"_source_table\"" in query_sql
    assert "'sales_2024' AS \"_source_table\"" in query_sql
    assert metadata == []


def test_union_filter_values_are_deduplicated_across_tables():
    query_description = QueryDescription(
        target_table="sales_2023",
        target_database="analytics",
        dimensions=[Dimension(field="category", flavour="discrete")],
        fetch_filter_values=True,
        virtual_table=VirtualTableDefinition(
            primary_table="sales_2023",
            mode="union",
            union_tables=[UnionTableDefinition(table_name="sales_2024")],
        ),
    )

    query_sql, metadata = QueryService().translate_to_sql(
        query_description,
        table_name="sales_2023",
        db_type="clickhouse",
        with_optimization=False,
    )

    outer_select = query_sql.split("FROM", 1)[0]
    assert outer_select == "SELECT DISTINCT `category` "
    assert "_source_database" not in outer_select
    assert "_source_table" not in outer_select
    assert "UNION ALL" in query_sql
    assert metadata == []


def test_single_table_query_adds_source_table_column():
    """Test that single-table queries properly add _source_table as a literal."""
    query_description = QueryDescription(
        target_table="sales",
        target_database="analytics",
        dimensions=[
            Dimension(field="category", flavour="discrete"),
            Dimension(field="_source_table", flavour="discrete")
        ],
    )

    query_sql, metadata = QueryService().translate_to_sql(
        query_description,
        table_name="sales",
        db_type="duckdb",
        with_optimization=False,
    )

    # Should add _source_table as a literal in the SELECT clause
    assert "'sales' AS \"_source_table\"" in query_sql or "'sales'" in query_sql
    # Should NOT be wrapped (literals added directly in SELECT)
    # Note: May have grouping/ordering that references _source_table


def test_single_table_query_adds_source_database_column():
    """Test that single-table queries properly add _source_database as a literal."""
    query_description = QueryDescription(
        target_table="sales",
        target_database="analytics",
        dimensions=[
            Dimension(field="category", flavour="discrete"),
            Dimension(field="_source_database", flavour="discrete")
        ],
    )

    query_sql, metadata = QueryService().translate_to_sql(
        query_description,
        table_name="sales",
        db_type="duckdb",
        with_optimization=False,
    )

    # Should add _source_database as a literal in the SELECT clause
    assert "'analytics' AS \"_source_database\"" in query_sql or "'analytics'" in query_sql
    # Literals added directly in SELECT, can be used in GROUP BY and ORDER BY


def test_single_table_virtual_column_can_reference_source_database():
    """Virtual columns should be able to use _source_database in single-table queries."""
    query_description = QueryDescription(
        target_table="sales",
        target_database="analytics",
        dimensions=[Dimension(field="source_group", flavour="discrete")],
        virtual_columns=[
            VirtualColumnDefinition(
                name="source_group",
                expression="CASE WHEN _source_database = 'analytics' THEN 'prod' ELSE 'other' END",
                output_type="VARCHAR",
            )
        ],
    )

    query_sql, metadata = QueryService().translate_to_sql(
        query_description,
        table_name="sales",
        db_type="duckdb",
        with_optimization=False,
    )

    assert "'analytics'" in query_sql
    assert "'prod'" in query_sql
    assert metadata == {"optimizations": [], "hints_used": None, "override": None}


def test_single_table_query_adds_both_source_columns():
    """Test that single-table queries can add both _source_database and _source_table."""
    query_description = QueryDescription(
        target_table="sales",
        target_database="analytics",
        dimensions=[
            Dimension(field="_source_database", flavour="discrete"),
            Dimension(field="_source_table", flavour="discrete")
        ],
    )

    query_sql, metadata = QueryService().translate_to_sql(
        query_description,
        table_name="sales",
        db_type="duckdb",
        with_optimization=False,
    )

    # Should add both columns as literals in SELECT
    assert "'analytics'" in query_sql  # _source_database
    assert "'sales'" in query_sql  # _source_table


def test_union_virtual_column_can_reference_source_table():
    """UNION branches should treat _source_table as a computable virtual-column dependency."""
    mock_connector = MagicMock()
    mock_connector.list_columns.return_value = [
        Column(name="category", data_type="String"),
    ]

    query_description = QueryDescription(
        target_table="sales_2023",
        target_database="analytics",
        dimensions=[Dimension(field="source_label", flavour="discrete")],
        virtual_columns=[
            VirtualColumnDefinition(
                name="source_label",
                expression="CONCAT('branch:', _source_table)",
                output_type="VARCHAR",
            )
        ],
        virtual_table=VirtualTableDefinition(
            primary_table="sales_2023",
            mode="union",
            union_tables=[UnionTableDefinition(table_name="sales_2024")],
        ),
    )

    query_sql, metadata = QueryService().translate_to_sql(
        query_description,
        table_name="sales_2023",
        db_type="duckdb",
        with_optimization=False,
        connector=mock_connector,
    )

    assert "UNION ALL" in query_sql
    assert "'branch:'" in query_sql
    assert query_sql.count("'sales_2023'") >= 2
    assert query_sql.count("'sales_2024'") >= 2
    assert metadata == []


def test_union_virtual_column_case_with_string_literals_is_not_null_filled():
    """UNION dependency parsing should ignore CASE string literals like 'High'/'Low'."""
    mock_connector = MagicMock()
    mock_connector.list_columns.return_value = [
        Column(name="dlFdSchedData.cellBwpId", data_type="UInt32"),
    ]
    mock_connector.estimate_table_size.return_value = 100

    query_description = QueryDescription(
        target_table="dlFdSchedData",
        target_database="tti_fvogel_ref_14045_1703_step1",
        dimensions=[Dimension(field="xxx", flavour="discrete")],
        measures=[Measure(field="dlFdSchedData.cellBwpId", aggregation="sum", alias="SUM(dlFdSchedData.cellBwpId)")],
        virtual_columns=[
            VirtualColumnDefinition(
                name="xxx",
                expression=(
                    "CASE WHEN _source_database = 'tti_fvogel_ref_14045_1703_step1' "
                    "THEN 'High' ELSE 'Low' END"
                ),
                output_type="VARCHAR",
            )
        ],
        virtual_table=VirtualTableDefinition(
            primary_table="dlFdSchedData",
            mode="union",
            union_tables=[
                UnionTableDefinition(table_name="tti_fvogel_ref_14045_1703_step2/dlFdSchedData"),
            ],
        ),
    )

    query_sql, metadata = QueryService().translate_to_sql(
        query_description,
        table_name="dlFdSchedData",
        db_type="clickhouse",
        with_optimization=False,
        connector=mock_connector,
    )

    assert "'High'" in query_sql
    assert "'Low'" in query_sql
    assert "CAST(NULL AS Nullable(String)) AS `xxx`" not in query_sql
    assert metadata == []


def test_file_connector_empty_database():
    """Test that file connectors (no database) use empty string for _source_database."""
    query_description = QueryDescription(
        target_table="uploaded_file",
        target_database=None,  # File connectors have no database
        dimensions=[
            Dimension(field="_source_database", flavour="discrete"),
            Dimension(field="_source_table", flavour="discrete")
        ],
    )

    query_sql, metadata = QueryService().translate_to_sql(
        query_description,
        table_name="uploaded_file",
        db_type="duckdb",
        with_optimization=False,
    )

    # Should use empty string for database (added as literal in SELECT)
    # PyPika may format empty string as '' or ""
    assert ("''" in query_sql or '""' in query_sql)  # Empty database
    assert "'uploaded_file'" in query_sql  # Table name


def test_union_query_with_qualified_table_names():
    """Test that union queries correctly handle qualified database/table names with '/' separator."""
    query_description = QueryDescription(
        target_table="sales_2023",
        target_database="analytics",
        dimensions=[
            Dimension(field="_source_database", flavour="discrete"),
            Dimension(field="_source_table", flavour="discrete")
        ],
        virtual_table=VirtualTableDefinition(
            primary_table="sales_2023",
            mode="union",
            # Simulating frontend sending qualified names like "other_db/sales_2024"
            # Using '/' separator to avoid conflicts with column names that contain dots
            union_tables=[UnionTableDefinition(table_name="other_db/sales_2024")],
        ),
    )

    query_sql, metadata = QueryService().translate_to_sql(
        query_description,
        table_name="sales_2023",
        db_type="clickhouse",
        with_optimization=False,
    )

    # Should properly parse and quote the qualified table name
    assert "`other_db`.`sales_2024`" in query_sql
    # Should show correct source values
    assert "'other_db'" in query_sql  # _source_database for union table
    assert "'sales_2024'" in query_sql  # _source_table for union table
    assert "'analytics'" in query_sql  # _source_database for primary table
    assert "'sales_2023'" in query_sql  # _source_table for primary table


def test_virtual_column_filter_does_not_cause_where_1_eq_0():
    """A filter on a computable virtual column must not skip the table with WHERE 1=0."""
    mock_connector = MagicMock()

    def list_columns_side_effect(database, table):
        return [
            Column(name="slot", data_type="Int32"),
            Column(name="sfn", data_type="Int32"),
            Column(name="hfnTickCount", data_type="Int64"),
            Column(name="value", data_type="Float64"),
        ]

    mock_connector.list_columns.side_effect = list_columns_side_effect
    mock_connector.estimate_table_size.return_value = 100

    query_description = QueryDescription(
        target_table="ulLaPhr",
        target_database="mydb",
        measures=[Measure(field="cslot", aggregation="min", alias="min_value"),
                  Measure(field="cslot", aggregation="max", alias="max_value")],
        filters=[Filter(field="cslot", operator=">=", value=0)],
        virtual_columns=[
            VirtualColumnDefinition(
                name="cslot",
                expression="slot+sfn*20+hfnTickCount*1024*20",
                output_type="DOUBLE",
            )
        ],
        virtual_table=VirtualTableDefinition(
            primary_table="ulLaPhr",
            mode="union",
            union_tables=[UnionTableDefinition(table_name="dlFdSchedData")],
        ),
    )

    query_sql, _ = QueryService().translate_to_sql(
        query_description,
        table_name="ulLaPhr",
        db_type="clickhouse",
        with_optimization=False,
        connector=mock_connector,
    )

    assert "WHERE 1=0" not in query_sql
    assert "UNION ALL" in query_sql


def test_union_branches_promote_narrow_int_columns_in_virtual_columns():
    """Each UNION branch must see column types so narrow ints are promoted to BIGINT.

    Hive Parquet partitions store hfnTickCount as USMALLINT; without promotion
    DuckDB evaluates hfnTickCount*20*1024 in UINT16 and raises
    "Overflow in multiplication of UINT16 (20480 * 11808)".
    """
    mock_connector = MagicMock()
    mock_connector.list_columns.return_value = [
        Column(name="slot", data_type="UTINYINT"),
        Column(name="sfn", data_type="USMALLINT"),
        Column(name="hfnTickCount", data_type="USMALLINT"),
        Column(name="lcrId", data_type="USMALLINT"),
    ]
    mock_connector.estimate_table_size.return_value = 100

    query_description = QueryDescription(
        target_table="dlFdSchedData",
        dimensions=[
            Dimension(field="cslot_tdd", flavour="continuous"),
            Dimension(field="lcrId", flavour="discrete"),
        ],
        virtual_columns=[
            VirtualColumnDefinition(
                name="cslot_tdd",
                expression="slot + sfn * 20 + hfnTickCount * 20 * 1024",
                output_type="numeric",
            )
        ],
        virtual_table=VirtualTableDefinition(
            primary_table="dlFdSchedData",
            mode="union",
            union_tables=[UnionTableDefinition(table_name="dlLoadControlData")],
        ),
    )

    query_sql, _ = QueryService().translate_to_sql(
        query_description,
        table_name="dlFdSchedData",
        db_type="hive_parquet",
        with_optimization=False,
        connector=mock_connector,
    )

    assert query_sql.count('CAST("hfnTickCount" AS BIGINT)') >= 2
    assert 'CAST("sfn" AS BIGINT)' in query_sql


def test_null_filter_on_field_missing_from_primary_table_skips_primary():
    """Filtering non-null on a field absent from the primary table must skip that table entirely.

    Scenario mirrors the real-world bug: union of ulPuschReceiveRespPsData (primary,
    has no dtx column and no matching measures) + ulPucchReceiveRespPsData (secondary,
    has dtx + rxPower).  A "not null" filter on dtx causes missing_filter_fields on
    the primary table.  Before the fix the builder emitted a WHERE 1=0 placeholder that
    referenced a datetime-part alias (utc_second_timeline) which ClickHouse cannot
    resolve inside a view, raising UNKNOWN_IDENTIFIER.  After the fix the primary table
    is skipped entirely so only one branch appears in the output.
    """
    mock_connector = MagicMock()

    def list_columns_side_effect(database, table):
        if table == "ulPuschReceiveRespPsData":
            # Primary table - has utc and lcrId but NOT dtx, NOT rxPower
            return [
                Column(name="utc", data_type="DateTime64(6)"),
                Column(name="lcrId", data_type="Int32"),
            ]
        else:
            # Secondary table - has all requested columns
            return [
                Column(name="ulPucchReceiveRespPsData.dtx", data_type="String"),
                Column(name="utc", data_type="DateTime64(6)"),
                Column(name="lcrId", data_type="Int32"),
                Column(name="ulPucchReceiveRespPsData.rxPower", data_type="Float64"),
            ]

    mock_connector.list_columns.side_effect = list_columns_side_effect
    mock_connector.estimate_table_size.return_value = 100

    query_description = QueryDescription(
        target_table="ulPuschReceiveRespPsData",
        target_database="mydb",
        dimensions=[
            Dimension(field="ulPucchReceiveRespPsData.dtx", flavour="discrete"),
            Dimension(field="utc", flavour="continuous", date_part="second", date_mode="timeline"),
            Dimension(field="lcrId", flavour="discrete"),
        ],
        measures=[
            Measure(
                field="ulPucchReceiveRespPsData.rxPower",
                aggregation="sum",
                alias="SUM(ulPucchReceiveRespPsData.rxPower)",
            )
        ],
        filters=[
            Filter(field="ulPucchReceiveRespPsData.dtx", operator="is not null", value=None),
        ],
        virtual_table=VirtualTableDefinition(
            primary_table="ulPuschReceiveRespPsData",
            mode="union",
            union_tables=[UnionTableDefinition(table_name="ulPucchReceiveRespPsData")],
        ),
    )

    query_sql, _ = QueryService().translate_to_sql(
        query_description,
        table_name="ulPuschReceiveRespPsData",
        db_type="clickhouse",
        with_optimization=False,
        connector=mock_connector,
    )

    # Primary table contributes nothing (missing measure + filter field absent) - no WHERE 1=0
    assert "WHERE 1=0" not in query_sql
    # Only the secondary table branch appears - primary table name not in FROM clause
    assert "ulPuschReceiveRespPsData" not in query_sql.split("FROM")[1]
    # Datetime-part alias must not appear as a bare column reference inside a WHERE 1=0 branch
    assert "utc_second_timeline AS `utc_second_timeline`" in query_sql or \
           "utc_second_timeline" in query_sql


def test_null_filter_on_field_missing_from_primary_table_dimension_only():
    """Same scenario but dimension-only (continuous Y, no measures) — must not produce NO_COMMON_TYPE.

    When filtering IS NOT NULL on a field absent from the primary table and there are
    no measures (e.g. continuous dimension on Y axis), the old code generated:
        CAST(NULL AS Nullable(String)) AS `utc_second_timeline`
    for the WHERE 1=0 placeholder.  ClickHouse then tried to unify String with
    DateTime64 from the secondary branch and raised NO_COMMON_TYPE.
    The fix: skip the primary table entirely – it contributes no rows anyway.
    """
    mock_connector = MagicMock()

    def list_columns_side_effect(database, table):
        if table == "ulPuschReceiveRespPsData":
            # Primary table - has utc and lcrId but NOT crc, NOT rxPower
            return [
                Column(name="utc", data_type="DateTime64(6)"),
                Column(name="lcrId", data_type="Int32"),
            ]
        else:
            # Secondary table - has all requested columns
            return [
                Column(name="ulPucchReceiveRespPsData.crc", data_type="String"),
                Column(name="utc", data_type="DateTime64(6)"),
                Column(name="ulPucchReceiveRespPsData.rxPower", data_type="Float32"),
                Column(name="lcrId", data_type="Int32"),
            ]

    mock_connector.list_columns.side_effect = list_columns_side_effect
    mock_connector.estimate_table_size.return_value = 100

    # Dimension-only query (continuous rxPower on Y, no measure aggregation)
    query_description = QueryDescription(
        target_table="ulPuschReceiveRespPsData",
        target_database="mydb",
        dimensions=[
            Dimension(field="ulPucchReceiveRespPsData.crc", flavour="discrete"),
            Dimension(field="utc", flavour="continuous", date_part="second", date_mode="timeline"),
            Dimension(field="ulPucchReceiveRespPsData.rxPower", flavour="continuous"),
            Dimension(field="lcrId", flavour="discrete"),
        ],
        measures=[],
        filters=[
            Filter(field="ulPucchReceiveRespPsData.crc", operator="is not null", value=None),
        ],
        virtual_table=VirtualTableDefinition(
            primary_table="ulPuschReceiveRespPsData",
            mode="union",
            union_tables=[UnionTableDefinition(table_name="ulPucchReceiveRespPsData")],
        ),
    )

    query_sql, _ = QueryService().translate_to_sql(
        query_description,
        table_name="ulPuschReceiveRespPsData",
        db_type="clickhouse",
        with_optimization=False,
        connector=mock_connector,
    )

    # Primary table skipped entirely - no WHERE 1=0 placeholder, no type mismatch
    assert "WHERE 1=0" not in query_sql
    # No CAST(NULL AS Nullable(String)) for utc_second_timeline (the DateTime column)
    assert "Nullable(String)) AS `utc_second_timeline`" not in query_sql
    # Only the secondary table contributes
    assert "`ulPuschReceiveRespPsData`" not in query_sql
    # Secondary table's datetime expression is present
    assert "utc_second_timeline" in query_sql


# ── JOINs inside a UNION: every database joins its own tables ────────────────

_TENANT_COLUMNS = {
    "orders": {"id": "Int64", "customer_id": "Int64", "amount": "Float64"},
    "customers": {"id": "Int64", "segment": "String", "tier": "String"},
}


def _tenant_connector(overrides=None):
    """Two databases with the same tables; `overrides` replaces single tables."""
    schemas = {
        (database, table): columns
        for database in ("prod_us", "prod_eu")
        for table, columns in _TENANT_COLUMNS.items()
    }
    schemas.update(overrides or {})
    connector = MagicMock()
    connector.list_columns.side_effect = lambda database, table: [
        Column(name=name, data_type=data_type) for name, data_type in schemas[(database, table)].items()
    ]
    return connector


def _join_union_sql(connector=None, union_table="orders", **query) -> str:
    query_description = QueryDescription(
        target_table="orders",
        target_database="prod_us",
        virtual_table=VirtualTableDefinition(
            primary_table="orders",
            mode="union",
            joined_tables=[
                TableJoinDefinition(
                    table_name="customers",
                    join_type="LEFT",
                    on_conditions=["orders.customer_id = customers.id"],
                )
            ],
            union_tables=[UnionTableDefinition(table_name=union_table, database="prod_eu")],
        ),
        **query,
    )
    sql, _ = QueryService().translate_to_sql(
        query_description,
        table_name="orders",
        db_type="clickhouse",
        with_optimization=False,
        connector=connector or _tenant_connector(),
    )
    return sql


def _branches(sql: str) -> list:
    return sql.split("UNION ALL")


_JOIN = "FROM `{db}`.`orders` LEFT JOIN `{db}`.`customers` ON `orders`.`customer_id`=`customers`.`id`"


def test_union_with_joins_repeats_the_joins_in_each_database():
    sql = _join_union_sql(
        dimensions=[Dimension(field="customers.segment", flavour="discrete")],
        measures=[Measure(field="orders.amount", aggregation="sum", alias="total")],
    )

    us, eu = _branches(sql)
    assert _JOIN.format(db="prod_us") in us
    assert _JOIN.format(db="prod_eu") in eu
    assert "prod_us" not in eu
    for branch in (us, eu):
        assert "`customers`.`segment` AS `customers.segment`" in branch
        assert "GROUP BY `customers`.`segment`" in branch
    assert "'prod_eu' AS `_source_database`" in eu


def test_union_with_joins_fills_a_column_one_database_lacks_with_null():
    connector = _tenant_connector({
        ("prod_us", "customers"): {"id": "Int64", "segment": "String"},
        ("prod_eu", "customers"): {"id": "Int64", "tier": "String"},
    })

    sql = _join_union_sql(
        connector,
        dimensions=[
            Dimension(field="customers.segment", flavour="discrete"),
            Dimension(field="customers.tier", flavour="discrete"),
        ],
        measures=[Measure(field="*", aggregation="count", alias="n")],
    )

    us, eu = _branches(sql)
    assert "`customers`.`segment` AS `customers.segment`" in us
    assert "CAST(NULL AS Nullable(String)) AS `customers.tier`" in us
    assert "CAST(NULL AS Nullable(String)) AS `customers.segment`" in eu
    assert "`customers`.`tier` AS `customers.tier`" in eu
    assert _JOIN.format(db="prod_eu") in eu


def test_union_with_joins_filters_a_joined_field_in_each_database():
    sql = _join_union_sql(
        measures=[Measure(field="*", aggregation="count", alias="n")],
        dimensions=[Dimension(field="_source_database", flavour="discrete")],
        filters=[Filter(field="customers.segment", operator="=", value="retail")],
    )

    for branch in _branches(sql):
        assert "WHERE `customers`.`segment`='retail'" in branch


def test_union_with_joins_reads_filter_values_from_the_table_of_each_database():
    sql = _join_union_sql(
        dimensions=[Dimension(field="customers.segment", flavour="discrete")],
        fetch_filter_values=True,
    )

    us, eu = _branches(sql)
    assert sql.startswith("SELECT DISTINCT `customers.segment` FROM")
    assert "FROM `prod_us`.`customers`" in us
    assert "FROM `prod_eu`.`customers`" in eu
    assert "JOIN" not in sql


def test_union_with_joins_box_plot_keeps_the_joins():
    sql = _join_union_sql(
        query_mode="box_plot",
        box_plot_fields=[BoxPlotField(field="orders.amount", alias="orders.amount")],
        dimensions=[Dimension(field="customers.segment", flavour="discrete")],
    )

    us, eu = _branches(sql)
    assert _JOIN.format(db="prod_us") in us
    assert _JOIN.format(db="prod_eu") in eu
    assert "GROUP BY `customers`.`segment`" in eu


def test_union_with_joins_rejects_a_union_table_with_another_name():
    with pytest.raises(QueryGenerationError, match="orders_2025"):
        _join_union_sql(
            connector=MagicMock(),
            union_table="orders_2025",
            measures=[Measure(field="*", aggregation="count", alias="n")],
        )
