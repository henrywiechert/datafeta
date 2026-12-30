# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for TableMergeService.get_merged_columns_with_virtual method."""

import pytest
from unittest.mock import Mock, MagicMock
from backend.exceptions import InvalidInputError
from backend.services.table_merge_service import TableMergeService
from backend.models.data_source import (
    Column,
    ForeignKeyRelationship,
    VirtualTableDefinition,
    MergedColumnsResponse,
    TableJoinDefinition,
    UnionTableDefinition
)


class TestTableMergeServiceVirtual:
    """Test suite for TableMergeService.get_merged_columns_with_virtual."""
    
    def setup_method(self):
        """Set up test fixtures."""
        self.mock_connector = Mock()
        self.service = TableMergeService(self.mock_connector)
    
    def test_get_merged_columns_with_virtual_join_mode(self):
        """Should create JOIN virtual table and return merged columns."""
        # Mock the methods that would be called
        mock_virtual_table = VirtualTableDefinition(
            primary_table="orders",
            mode="join",
            joined_tables=[
                TableJoinDefinition(
                    table_name="customers",
                    join_type="LEFT",
                    on_conditions=["orders.customer_id = customers.id"]
                )
            ]
        )
        
        mock_columns = [
            Column(name="orders.id", data_type="INTEGER", is_datetime=False),
            Column(name="orders.total", data_type="DECIMAL", is_datetime=False),
            Column(name="customers.name", data_type="VARCHAR", is_datetime=False)
        ]
        
        mock_response = MergedColumnsResponse(
            columns=mock_columns,
            virtual_table=mock_virtual_table
        )
        
        self.service.create_virtual_table = Mock(return_value=mock_virtual_table)
        self.service.get_merged_columns = Mock(return_value=mock_response)
        
        result = self.service.get_merged_columns_with_virtual(
            database="shop_db",
            primary_table="orders",
            joined_tables=["customers"],
            union_tables=None,
            auto_detect=False
        )
        
        # Verify correct methods called
        self.service.create_virtual_table.assert_called_once_with(
            database="shop_db",
            primary_table="orders",
            joined_tables=["customers"],
            auto_detect=False,
            relationships=None
        )
        
        self.service.get_merged_columns.assert_called_once()
        
        # Should add _source_database and _source_table virtual columns for ALL modes
        assert len(result.columns) == 5
        assert any(col.name == "_source_database" for col in result.columns)
        assert any(col.name == "_source_table" for col in result.columns)
    
    def test_get_merged_columns_with_virtual_union_mode(self):
        """Should create UNION virtual table and add _source_table column."""
        # Mock the methods
        mock_virtual_table = VirtualTableDefinition(
            primary_table="logs_2024_01",
            mode="union",
            union_tables=[
                UnionTableDefinition(table_name="logs_2024_02"),
                UnionTableDefinition(table_name="logs_2024_03")
            ]
        )
        
        mock_columns = [
            Column(name="timestamp", data_type="TIMESTAMP", is_datetime=True),
            Column(name="level", data_type="VARCHAR", is_datetime=False),
            Column(name="message", data_type="TEXT", is_datetime=False)
        ]
        
        mock_response = MergedColumnsResponse(
            columns=mock_columns,
            virtual_table=mock_virtual_table
        )
        
        self.service.create_union_virtual_table = Mock(return_value=mock_virtual_table)
        self.service.get_merged_columns = Mock(return_value=mock_response)
        
        result = self.service.get_merged_columns_with_virtual(
            database="logs_db",
            primary_table="logs_2024_01",
            joined_tables=None,
            union_tables=["logs_2024_02", "logs_2024_03"],
            auto_detect=True
        )
        
        # Verify correct methods called
        self.service.create_union_virtual_table.assert_called_once_with(
            database="logs_db",
            primary_table="logs_2024_01",
            union_tables=["logs_2024_02", "logs_2024_03"]
        )
        
        self.service.get_merged_columns.assert_called_once()
        
        # Should ADD _source_database and _source_table for UNION mode
        assert len(result.columns) == 5
        
        source_db_col = next((col for col in result.columns if col.name == "_source_database"), None)
        assert source_db_col is not None
        assert source_db_col.data_type == "String"
        assert source_db_col.is_datetime is False
        assert source_db_col.table_name is None
        
        source_table_col = next((col for col in result.columns if col.name == "_source_table"), None)
        assert source_table_col is not None
        assert source_table_col.data_type == "String"
        assert source_table_col.is_datetime is False
        assert source_table_col.table_name is None
    
    def test_get_merged_columns_with_virtual_auto_detect_joins(self):
        """Should auto-detect joins when requested."""
        mock_virtual_table = VirtualTableDefinition(
            primary_table="products",
            mode="join",
            joined_tables=[
                TableJoinDefinition(
                    table_name="categories",
                    join_type="LEFT",
                    on_conditions=["products.category_id = categories.id"]
                )
            ]
        )
        
        mock_response = MergedColumnsResponse(
            columns=[],
            virtual_table=mock_virtual_table
        )
        
        self.service.create_virtual_table = Mock(return_value=mock_virtual_table)
        self.service.get_merged_columns = Mock(return_value=mock_response)
        
        result = self.service.get_merged_columns_with_virtual(
            database="shop_db",
            primary_table="products",
            joined_tables=None,
            union_tables=None,
            auto_detect=True
        )
        
        # Should call with auto_detect=True
        self.service.create_virtual_table.assert_called_once_with(
            database="shop_db",
            primary_table="products",
            joined_tables=None,
            auto_detect=True,
            relationships=None
        )
    
    def test_get_merged_columns_with_virtual_default_join_mode(self):
        """Should default to JOIN mode when no union_tables provided."""
        mock_virtual_table = VirtualTableDefinition(
            primary_table="employees",
            mode="join",
            joined_tables=[]
        )
        
        mock_response = MergedColumnsResponse(
            columns=[],
            virtual_table=mock_virtual_table
        )
        
        self.service.create_virtual_table = Mock(return_value=mock_virtual_table)
        self.service.get_merged_columns = Mock(return_value=mock_response)
        
        result = self.service.get_merged_columns_with_virtual(
            database="hr_db",
            primary_table="employees"
        )
        
        # Should use create_virtual_table (JOIN mode)
        self.service.create_virtual_table.assert_called_once()
        assert result.virtual_table.mode == "join"
    
    def test_get_merged_columns_with_virtual_union_priority(self):
        """Should use UNION mode when union_tables provided, even if joined_tables also provided."""
        mock_virtual_table = VirtualTableDefinition(
            primary_table="events",
            mode="union",
            union_tables=[UnionTableDefinition(table_name="events2")]
        )
        
        mock_response = MergedColumnsResponse(
            columns=[Column(name="id", data_type="INT", is_datetime=False)],
            virtual_table=mock_virtual_table
        )
        
        self.service.create_union_virtual_table = Mock(return_value=mock_virtual_table)
        self.service.get_merged_columns = Mock(return_value=mock_response)
        
        result = self.service.get_merged_columns_with_virtual(
            database="analytics_db",
            primary_table="events",
            joined_tables=["some_table"],  # This should be ignored
            union_tables=["events2"]
        )
        
        # Should use create_union_virtual_table
        self.service.create_union_virtual_table.assert_called_once()
        # Should NOT call create_virtual_table
        assert not hasattr(self.service.create_virtual_table, 'called') or \
               not self.service.create_virtual_table.called
        
        # Should add _source_table
        assert any(col.name == "_source_table" for col in result.columns)
    
    def test_get_merged_columns_with_virtual_empty_union_list(self):
        """Should handle empty union tables list."""
        mock_virtual_table = VirtualTableDefinition(
            primary_table="data",
            mode="union",
            union_tables=[]
        )
        
        mock_response = MergedColumnsResponse(
            columns=[],
            virtual_table=mock_virtual_table
        )
        
        self.service.create_union_virtual_table = Mock(return_value=mock_virtual_table)
        self.service.get_merged_columns = Mock(return_value=mock_response)
        
        result = self.service.get_merged_columns_with_virtual(
            database="test_db",
            primary_table="data",
            union_tables=[]
        )
        
        # Should still add _source_table for UNION mode
        assert any(col.name == "_source_table" for col in result.columns)

    def test_get_merged_columns_with_virtual_rejects_oversized_union_list(self):
        """Should reject union requests that exceed the backend safety limit."""
        oversized_union = [f'table_{index}' for index in range(self.service.MAX_UNION_TABLES + 1)]

        with pytest.raises(InvalidInputError, match='safety limit'):
            self.service.get_merged_columns_with_virtual(
                database='test_db',
                primary_table='data',
                union_tables=oversized_union,
            )


class TestJoinsInsideUnion:
    """Joined and union tables together: every database repeats the joins."""

    RELATIONSHIPS = [
        ForeignKeyRelationship(
            from_table="orders",
            from_columns=["customer_id"],
            to_table="customers",
            to_columns=["id"],
            relationship_type="many_to_one",
        )
    ]

    def _merged(self, schemas, union_tables=None):
        connector = Mock()
        connector.source_columns.return_value = []

        def list_columns(database, table):
            if (database, table) not in schemas:
                raise RuntimeError("no such table")
            return [Column(name=name, data_type="String") for name in schemas[(database, table)]]

        connector.list_columns.side_effect = list_columns
        return TableMergeService(connector).get_merged_columns_with_virtual(
            database="prod_us",
            primary_table="orders",
            joined_tables=["customers"],
            union_tables=union_tables or [{"database": "prod_eu", "table_name": "orders"}],
            auto_detect=False,
            custom_relationships=self.RELATIONSHIPS,
        )

    def test_columns_are_named_by_table_and_merged_across_databases(self):
        result = self._merged({
            ("prod_us", "orders"): ["id", "customer_id"],
            ("prod_us", "customers"): ["id", "segment"],
            ("prod_eu", "orders"): ["id", "customer_id", "vat"],
            ("prod_eu", "customers"): ["id", "tier"],
        })

        assert [col.name for col in result.columns] == [
            "orders.id", "orders.customer_id", "customers.id", "customers.segment",
            "orders.vat", "customers.tier", "_source_database", "_source_table",
        ]
        assert {col.table_name for col in result.columns[:6]} == {"orders", "customers"}
        virtual_table = result.virtual_table
        assert virtual_table.mode == "union"
        assert [ut.database for ut in virtual_table.union_tables] == ["prod_eu"]
        assert [join.table_name for join in virtual_table.joined_tables] == ["customers"]
        assert virtual_table.joined_tables[0].on_conditions == ["orders.customer_id = customers.id"]

    def test_database_without_the_joined_table_or_a_key_is_named(self):
        with pytest.raises(InvalidInputError) as exc_info:
            self._merged(
                {
                    ("prod_us", "orders"): ["id", "customer_id"],
                    ("prod_us", "customers"): ["id"],
                    ("prod_eu", "orders"): ["id"],
                    ("prod_ap", "orders"): ["id", "customer_id"],
                    ("prod_ap", "customers"): ["id"],
                },
                union_tables=[
                    {"database": "prod_eu", "table_name": "orders"},
                    {"database": "prod_ap", "table_name": "orders"},
                ],
            )

        detail = str(exc_info.value.detail)
        assert "prod_eu.orders has no column customer_id" in detail
        assert "prod_eu has no table customers" in detail
        assert "prod_ap" not in detail

    def test_union_table_with_another_name_ignores_the_joins(self):
        result = self._merged(
            {
                ("prod_us", "orders"): ["id", "customer_id"],
                ("prod_us", "orders_2025"): ["id"],
            },
            union_tables=[{"database": "prod_us", "table_name": "orders_2025"}],
        )

        assert result.virtual_table.joined_tables == []
        assert [col.name for col in result.columns] == [
            "id", "customer_id", "_source_database", "_source_table",
        ]


class TestColumnHintsInMergedColumns:
    """Integer columns with few distinct values stay marked when tables are joined or stacked."""

    class _Connector:
        """Two tables whose `year` holds 3 values in 300 rows and whose `amount` holds 300."""

        def __init__(self):
            from backend.dialects import get_dialect
            self.sql_dialect = get_dialect("duckdb")
            self.probed = []

        def list_columns(self, database, table):
            return [Column(name="year", data_type="INTEGER"), Column(name="amount", data_type="INTEGER")]

        def fetch_data(self, sql):
            self.probed.append(sql)
            return ["c"], [{"d0": 3, "n0": 300, "d1": 300, "n1": 300}]

    def _marked(self, virtual_table):
        connector = self._Connector()
        response = TableMergeService(connector).get_merged_columns("db", virtual_table)
        return {c.name for c in response.columns if c.few_distinct_values}, connector

    def test_join_marks_the_columns_of_each_table(self):
        marked, _ = self._marked(VirtualTableDefinition(
            primary_table="orders",
            mode="join",
            joined_tables=[TableJoinDefinition(
                table_name="customers", join_type="LEFT", on_conditions=["orders.year = customers.year"],
            )],
        ))
        assert marked == {"orders.year", "customers.year"}

    def test_union_checks_the_first_table_only(self):
        marked, connector = self._marked(VirtualTableDefinition(
            primary_table="orders_2024",
            mode="union",
            union_tables=[UnionTableDefinition(table_name="orders_2025")],
        ))
        assert marked == {"year"}
        assert len(connector.probed) == 1
        assert '"orders_2024"' in connector.probed[0]
