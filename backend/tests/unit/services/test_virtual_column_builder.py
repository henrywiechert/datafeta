# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for VirtualColumnExpressionBuilder."""

import pytest
from pypika import Table
from pypika.terms import Term

from backend.services.query_components.virtual_column_builder import VirtualColumnExpressionBuilder
from backend.models.data_source import VirtualColumnDefinition
from backend.exceptions import QueryGenerationError


class TestVirtualColumnExpressionBuilder:
    """Test suite for VirtualColumnExpressionBuilder."""
    
    def setup_method(self):
        """Set up test fixtures."""
        self.table = Table('sales')
        self.table_map = {'sales': self.table}
        self.builder = VirtualColumnExpressionBuilder(self.table_map, self.table)
    
    # ========================================================================
    # Basic Arithmetic Operations
    # ========================================================================
    
    def test_simple_subtraction(self):
        """Test basic subtraction operation."""
        vc = VirtualColumnDefinition(
            name='profit',
            expression='(revenue - cost)',
        )
        
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)
        assert self.builder.is_virtual_column('profit')
    
    def test_simple_multiplication(self):
        """Test basic multiplication operation."""
        vc = VirtualColumnDefinition(
            name='total',
            expression='(price * quantity)',
        )
        
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)
        sql = term.get_sql(quote_char='"')
        assert 'price' in sql
        assert 'quantity' in sql
    
    def test_complex_arithmetic(self):
        """Test complex arithmetic with multiple operations."""
        vc = VirtualColumnDefinition(
            name='margin',
            expression='((revenue - cost) / revenue * 100)',
        )
        
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)
        sql = term.get_sql(quote_char='"')
        assert 'revenue' in sql
        assert 'cost' in sql
    
    def test_modulo_operator(self):
        """Test modulo operator (%)."""
        vc = VirtualColumnDefinition(
            name='remainder',
            expression='(quantity % 10)',
        )
        
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)
        sql = term.get_sql(quote_char='"')
        assert 'quantity' in sql
    
    def test_int_with_modulo(self):
        """Test INT function combined with modulo operator."""
        vc = VirtualColumnDefinition(
            name='int_remainder',
            expression='INT(price % 100)',
        )
        
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)
        sql = term.get_sql(quote_char='"')
        assert 'CAST' in sql
        assert 'BIGINT' in sql
        assert 'price' in sql
    
    def test_arithmetic_with_type_cast(self):
        """Test arithmetic with output type casting."""
        vc = VirtualColumnDefinition(
            name='profit',
            expression='(revenue - cost)',
            output_type='DOUBLE'
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'CAST' in sql
        # The default builder is ClickHouse, where DOUBLE is Float64.
        assert 'Nullable(Float64)' in sql
    
    # ========================================================================
    # Function Calls
    # ========================================================================
    
    def test_round_function(self):
        """Test ROUND function."""
        vc = VirtualColumnDefinition(
            name='rounded_price',
            expression='ROUND(price, 2)',
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'ROUND' in sql
        assert 'price' in sql
    
    def test_abs_function(self):
        """Test ABS function."""
        vc = VirtualColumnDefinition(
            name='abs_value',
            expression='ABS(difference)',
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'ABS' in sql
    
    def test_coalesce_function(self):
        """Test COALESCE function for NULL handling."""
        vc = VirtualColumnDefinition(
            name='safe_discount',
            expression='COALESCE(discount, 0)',
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'COALESCE' in sql
        assert 'discount' in sql
    
    def test_int_function(self):
        """Test INT function for converting to integer."""
        vc = VirtualColumnDefinition(
            name='integer_value',
            expression='INT(price)',
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'CAST' in sql
        assert 'BIGINT' in sql
        assert 'price' in sql
    
    def test_int_with_division(self):
        """Test INT function with division expression."""
        vc = VirtualColumnDefinition(
            name='CL',
            expression='INT(address/64)',
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'CAST' in sql
        assert 'BIGINT' in sql
        assert 'address' in sql
    
    def test_string_functions(self):
        """Test string manipulation functions."""
        vc = VirtualColumnDefinition(
            name='upper_name',
            expression='UPPER(name)',
            output_type='VARCHAR'
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'UPPER' in sql
        assert 'name' in sql

    def test_source_symbols_resolve_to_literals(self):
        """Built-in source symbols should compile as literal terms."""
        builder = VirtualColumnExpressionBuilder(
            self.table_map,
            self.table,
            source_database='analytics',
            source_table='sales_2024',
        )
        vc = VirtualColumnDefinition(
            name='source_label',
            expression="CONCAT(_source_database, ':', _source_table)",
        )

        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'analytics' in sql
        assert 'sales_2024' in sql
        assert 'source_database' not in sql
        assert 'source_table' not in sql

    def test_source_database_defaults_to_empty_string(self):
        """File-style sources should treat missing source_database as empty string."""
        builder = VirtualColumnExpressionBuilder(
            self.table_map,
            self.table,
            source_database=None,
            source_table='uploaded_file',
        )
        vc = VirtualColumnDefinition(
            name='source_db_label',
            expression='COALESCE(_source_database, \'missing\')',
        )

        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert "''" in sql or '""' in sql
        assert 'source_database' not in sql

    def test_floor_with_double_quoted_column_name_with_spaces(self):
        """Quoted identifiers with spaces should parse in arithmetic expressions."""
        vc = VirtualColumnDefinition(
            name='throughput_bin',
            expression='FLOOR("SA Avg nr nonGBR RRC conn UEs" / 50) * 50',
        )

        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'FLOOR' in sql
        assert 'SA Avg nr nonGBR RRC conn UEs' in sql

    def test_floor_with_double_quoted_column_name_with_dots(self):
        """Quoted identifiers containing dots should parse correctly in arithmetic."""
        vc = VirtualColumnDefinition(
            name='slotProcessingTime_bin',
            expression='FLOOR("dlLoadControlData.measurementInfo.slotProcessingTimeAvg" / 50000) * 50000',
        )

        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'FLOOR' in sql
        assert 'dlLoadControlData.measurementInfo.slotProcessingTimeAvg' in sql

    def test_floor_with_backtick_quoted_column_name_with_spaces(self):
        """Backtick-quoted identifiers should also be accepted."""
        vc = VirtualColumnDefinition(
            name='throughput_bin_bt',
            expression='FLOOR(`SA Avg nr nonGBR RRC conn UEs` / 50) * 50',
        )

        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'FLOOR' in sql
        assert 'SA Avg nr nonGBR RRC conn UEs' in sql

    def test_floor_with_double_quoted_simple_identifier_uses_schema(self):
        """A double-quoted simple identifier must resolve to a column, not a literal.

        Regression: without column type metadata a quoted identifier like
        "weight_total_median_kg" was wrapped as a string literal, producing
        FLOOR('weight_total_median_kg' / 5) which ClickHouse rejects (type error).
        Providing schema types lets the builder recognize it as a real column.
        """
        builder = VirtualColumnExpressionBuilder(
            self.table_map,
            self.table,
            db_type='clickhouse',
            column_types={'weight_total_median_kg': 'Float64'},
        )
        vc = VirtualColumnDefinition(
            name='weight_total_median_kg_bin',
            expression='FLOOR("weight_total_median_kg" / 5) * 5',
        )

        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='`')
        assert '`weight_total_median_kg`' in sql
        assert "'weight_total_median_kg'" not in sql

    def test_split_function_clickhouse_positive_index(self):
        """SPLIT should extract the requested part for ClickHouse dialect."""
        builder = VirtualColumnExpressionBuilder(self.table_map, self.table, db_type='clickhouse')
        vc = VirtualColumnDefinition(
            name='process_segment',
            expression='SPLIT(process_name, ":", 2)'
        )

        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='`')
        assert 'splitByString' in sql
        assert 'arraySlice' in sql

    def test_split_function_clickhouse_negative_index(self):
        """Negative SPLIT index should count from the end for ClickHouse."""
        builder = VirtualColumnExpressionBuilder(self.table_map, self.table, db_type='clickhouse')
        vc = VirtualColumnDefinition(
            name='last_segment',
            expression='SPLIT(process_name, ":", -1)'
        )

        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='`')
        assert 'toInt64' in sql  # Ensures safe length casting for negative math
        assert 'arraySlice' in sql

    def test_split_function_duckdb(self):
        """SPLIT should map to split_part on DuckDB-compatible sources."""
        builder = VirtualColumnExpressionBuilder(self.table_map, self.table, db_type='duckdb')
        vc = VirtualColumnDefinition(
            name='file_prefix',
            expression='SPLIT(file_name, "_", -1)'
        )

        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'split_part' in sql
        assert "'_'" in sql

    def test_split_function_join_qualified_field(self):
        """SPLIT with table.column and quoted delimiter in JOIN queries."""
        drivers = Table('drivers')
        races = Table('races')
        builder = VirtualColumnExpressionBuilder(
            {'drivers': drivers, 'races': races},
            drivers,
            db_type='duckdb',
        )
        vc = VirtualColumnDefinition(
            name='RaceNumber',
            expression='SPLIT(races.race_id, "_", -1)',
        )

        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'split_part' in sql
        assert '"race_id"' in sql
        assert "'_'" in sql
        assert '"drivers"."_"' not in sql

    def test_split_function_alias_rendering(self):
        """Custom split term must honor aliases assigned downstream."""
        builder = VirtualColumnExpressionBuilder(self.table_map, self.table, db_type='clickhouse')
        vc = VirtualColumnDefinition(
            name='device_segment',
            expression='SPLIT(device_id, "-", 1)'
        )

        term = builder.register_virtual_column(vc)
        sql = term.as_('device_segment').get_sql(quote_char='`')
        assert 'device_segment' in sql
        assert sql.strip().endswith('`device_segment`')
    
    # ========================================================================
    # Conditional Expressions (CASE WHEN)
    # ========================================================================
    
    def test_simple_case_when(self):
        """Test simple CASE WHEN conditional."""
        vc = VirtualColumnDefinition(
            name='status_label',
            expression='CASE().when(active == 1, "Active").else_("Inactive")',
            output_type='VARCHAR'
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'CASE' in sql
        assert 'active' in sql
    
    def test_multi_condition_case_when(self):
        """Test CASE WHEN with multiple conditions."""
        vc = VirtualColumnDefinition(
            name='price_category',
            expression='CASE().when(price < 10, "Low").when(price < 100, "Medium").else_("High")',
            output_type='VARCHAR'
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'CASE' in sql
        assert 'price' in sql
    
    def test_case_with_arithmetic(self):
        """Test CASE WHEN with arithmetic in conditions."""
        vc = VirtualColumnDefinition(
            name='adjusted_price',
            expression='CASE().when((revenue - cost) > 1000, price * 1.1).else_(price)',
        )
        
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)
    
    # ========================================================================
    # Qualified Column Names (Multi-table)
    # ========================================================================
    
    def test_qualified_column_names(self):
        """Test table.column syntax for multi-table queries."""
        table1 = Table('orders')
        table2 = Table('customers')
        builder = VirtualColumnExpressionBuilder(
            {'orders': table1, 'customers': table2}, 
            table1
        )
        
        vc = VirtualColumnDefinition(
            name='value_per_customer',
            expression='(orders.total / customers.count)',
        )
        
        term = builder.register_virtual_column(vc)
        assert isinstance(term, Term)
    
    def test_mixed_qualified_unqualified(self):
        """Test mix of qualified and unqualified column names."""
        table1 = Table('orders')
        table2 = Table('customers')
        builder = VirtualColumnExpressionBuilder(
            {'orders': table1, 'customers': table2}, 
            table1
        )
        
        vc = VirtualColumnDefinition(
            name='combined',
            expression='(orders.amount + base_fee)',  # base_fee is from default table
        )
        
        term = builder.register_virtual_column(vc)
        assert isinstance(term, Term)

    def test_qualified_primary_table_column_in_join(self):
        """Primary-table table.column refs must split in multi-table JOIN queries."""
        drivers = Table('drivers')
        results = Table('results')
        builder = VirtualColumnExpressionBuilder(
            {'drivers': drivers, 'results': results},
            drivers,
            db_type='duckdb',
        )

        vc = VirtualColumnDefinition(
            name='DriverName',
            expression="CONCAT(drivers.givenName, ' ', drivers.familyName)",
            output_type='string',
        )

        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert '"givenName"' in sql
        assert '"familyName"' in sql
        assert 'drivers.givenName' not in sql
        assert 'drivers.familyName' not in sql
    
    # ========================================================================
    # Security Validation
    # ========================================================================
    
    def test_forbidden_keyword_drop(self):
        """Test that DROP keyword is rejected."""
        vc = VirtualColumnDefinition(
            name='malicious',
            expression='DROP TABLE users'
        )
        
        with pytest.raises(QueryGenerationError, match='Forbidden keyword'):
            self.builder.register_virtual_column(vc)
    
    def test_forbidden_keyword_delete(self):
        """Test that DELETE keyword is rejected."""
        vc = VirtualColumnDefinition(
            name='malicious',
            expression='DELETE FROM sales'
        )
        
        with pytest.raises(QueryGenerationError, match='Forbidden keyword'):
            self.builder.register_virtual_column(vc)
    
    def test_forbidden_keyword_insert(self):
        """Test that INSERT keyword is rejected."""
        vc = VirtualColumnDefinition(
            name='malicious',
            expression='INSERT INTO logs VALUES (1)'
        )
        
        with pytest.raises(QueryGenerationError, match='Forbidden keyword'):
            self.builder.register_virtual_column(vc)
    
    def test_forbidden_sql_comment(self):
        """Test that SQL comments are rejected."""
        vc = VirtualColumnDefinition(
            name='malicious',
            expression='revenue -- comment here'
        )
        
        with pytest.raises(QueryGenerationError, match='Forbidden keyword'):
            self.builder.register_virtual_column(vc)
    
    def test_forbidden_statement_separator(self):
        """Test that statement separator is rejected."""
        vc = VirtualColumnDefinition(
            name='malicious',
            expression='revenue; DROP TABLE users'
        )
        
        with pytest.raises(QueryGenerationError, match='Forbidden keyword'):
            self.builder.register_virtual_column(vc)
    
    def test_forbidden_python_dunder(self):
        """Test that Python dunder methods are rejected."""
        vc = VirtualColumnDefinition(
            name='malicious',
            expression='__import__("os").system("ls")'
        )

        with pytest.raises(QueryGenerationError, match='__import__ is not a supported function'):
            self.builder.register_virtual_column(vc)

    @pytest.mark.parametrize('expression', [
        # Reaches real builtins via a generator frame without a single '__'
        # outside string literals.
        "((((CASE().nodes_()).gi_frame).f_globals).get('__builtins__')).get('__import__')",
        "(revenue).__class__",
        "''.__class__",
        "{'a': 1}['a']",
        "[x for x in (revenue, cost)]",
        "(lambda: revenue)()",
        "(y := revenue)",
        "f'{revenue}'",
    ])
    def test_python_sandbox_escapes_rejected(self, expression):
        """Python constructs are outside the expression grammar."""
        vc = VirtualColumnDefinition(name='malicious', expression=expression)
        with pytest.raises(QueryGenerationError, match='Unsupported|Unexpected'):
            self.builder.register_virtual_column(vc)

    @pytest.mark.parametrize('expression, expected', [
        ('rows__sumNs / rows__count', '"rows__sumNs"/"rows__count"'),
        ('ROUND(rows__sumNs, 2)', 'ROUND("rows__sumNs",2)'),
        ('"rows__avg ns" * 2', '"rows__avg ns"*2'),
        ("CASE WHEN rows__count > 0 THEN rows__sumNs ELSE 0 END",
         'CASE WHEN "rows__count">0 THEN "rows__sumNs" ELSE 0 END'),
    ])
    def test_double_underscore_column_names_allowed(self, expression, expected):
        """Column names containing '__' (e.g. flattened nested fields) are valid."""
        vc = VirtualColumnDefinition(name='avgIns', expression=expression)
        term = self.builder.register_virtual_column(vc)
        assert term.get_sql(quote_char='"') == expected
        assert all('__' in f for f in self.builder.get_source_fields('avgIns'))

    # ========================================================================
    # Virtual Column References (Not Allowed)
    # ========================================================================
    
    def test_no_virtual_column_references(self):
        """Test that virtual columns cannot reference other virtual columns."""
        # Register first virtual column
        vc1 = VirtualColumnDefinition(
            name='profit',
            expression='(revenue - cost)'
        )
        self.builder.register_virtual_column(vc1)
        
        # Try to reference it in second virtual column
        vc2 = VirtualColumnDefinition(
            name='margin',
            expression='(profit / revenue * 100)'
        )
        
        with pytest.raises(QueryGenerationError, match='cannot reference other virtual columns'):
            self.builder.register_virtual_column(vc2)
    
    def test_virtual_column_reference_in_complex_expression(self):
        """Test VC reference detection in complex expressions."""
        vc1 = VirtualColumnDefinition(
            name='adjusted_cost',
            expression='(cost * 1.1)'
        )
        self.builder.register_virtual_column(vc1)
        
        vc2 = VirtualColumnDefinition(
            name='final_profit',
            expression='(revenue - adjusted_cost)'  # References vc1
        )
        
        with pytest.raises(QueryGenerationError, match='cannot reference other virtual columns'):
            self.builder.register_virtual_column(vc2)
    
    # ========================================================================
    # Duplicate Names
    # ========================================================================
    
    def test_duplicate_names_rejected(self):
        """Test that duplicate virtual column names are rejected."""
        vc1 = VirtualColumnDefinition(
            name='profit',
            expression='(revenue - cost)'
        )
        self.builder.register_virtual_column(vc1)
        
        # Try to register another with same name
        vc2 = VirtualColumnDefinition(
            name='profit',
            expression='(price * quantity)'
        )
        
        with pytest.raises(QueryGenerationError, match='Duplicate'):
            self.builder.register_virtual_column(vc2)
    
    # ========================================================================
    # Column Reference Extraction
    # ========================================================================
    
    def test_extract_column_references_simple(self):
        """Test extraction of simple column references."""
        expression = '(revenue - cost)'
        columns = self.builder._extract_column_references(expression)
        
        assert 'revenue' in columns
        assert 'cost' in columns
        assert len(columns) == 2
    
    def test_extract_column_references_with_functions(self):
        """Test that function names are not extracted as columns."""
        expression = 'ROUND(price, 2)'
        columns = self.builder._extract_column_references(expression)
        
        assert 'price' in columns
        assert 'ROUND' not in columns
    
    def test_extract_qualified_columns(self):
        """Test extraction of qualified column names."""
        expression = '(orders.amount + customers.discount)'
        columns = self.builder._extract_column_references(expression)
        
        assert 'orders.amount' in columns
        assert 'customers.discount' in columns
    
    def test_extract_ignores_keywords(self):
        """Test that SQL keywords are not extracted as columns."""
        expression = 'CASE WHEN price > 100 THEN 1 ELSE 0 END'
        columns = self.builder._extract_column_references(expression)
        
        assert 'price' in columns
        assert 'CASE' not in columns
        assert 'WHEN' not in columns
        assert 'THEN' not in columns
        assert 'ELSE' not in columns
        assert 'END' not in columns
    
    # ========================================================================
    # Error Handling
    # ========================================================================
    
    def test_invalid_syntax_error(self):
        """Test that invalid syntax raises appropriate error."""
        vc = VirtualColumnDefinition(
            name='invalid',
            expression='(revenue -)'  # Incomplete expression
        )
        
        with pytest.raises(QueryGenerationError, match='Invalid virtual column expression'):
            self.builder.register_virtual_column(vc)
    
    def test_column_called_as_function_error(self):
        """Test that calling a column as a function gives a helpful error."""
        vc = VirtualColumnDefinition(
            name='invalid',
            expression='price()'  # Trying to call column as function
        )
        
        with pytest.raises(QueryGenerationError, match='price is not a supported function. If it is a column'):
            self.builder.register_virtual_column(vc)
    
    def test_undefined_column_warning(self):
        """Test handling of references to undefined columns."""
        # Note: This doesn't fail at registration time because we can't validate
        # column existence without schema info. It would fail at query execution.
        vc = VirtualColumnDefinition(
            name='test',
            expression='(nonexistent_column + 1)'
        )
        
        # Should register successfully - validation happens at execution
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)
    
    # ========================================================================
    # Retrieval and Lookup
    # ========================================================================
    
    def test_get_virtual_column_term(self):
        """Test retrieving a registered virtual column term."""
        vc = VirtualColumnDefinition(
            name='profit',
            expression='(revenue - cost)'
        )
        registered_term = self.builder.register_virtual_column(vc)
        
        retrieved_term = self.builder.get_virtual_column_term('profit')
        assert retrieved_term is registered_term
    
    def test_get_nonexistent_virtual_column(self):
        """Test retrieving a non-existent virtual column returns None."""
        term = self.builder.get_virtual_column_term('nonexistent')
        assert term is None
    
    def test_is_virtual_column_true(self):
        """Test is_virtual_column for registered column."""
        vc = VirtualColumnDefinition(
            name='profit',
            expression='(revenue - cost)'
        )
        self.builder.register_virtual_column(vc)
        
        assert self.builder.is_virtual_column('profit') is True
    
    def test_is_virtual_column_false(self):
        """Test is_virtual_column for non-registered column."""
        assert self.builder.is_virtual_column('revenue') is False
    
    # ========================================================================
    # Multiple Virtual Columns
    # ========================================================================
    
    def test_register_multiple_virtual_columns(self):
        """Test registering multiple independent virtual columns."""
        vc1 = VirtualColumnDefinition(
            name='profit',
            expression='(revenue - cost)'
        )
        vc2 = VirtualColumnDefinition(
            name='total',
            expression='(price * quantity)'
        )
        vc3 = VirtualColumnDefinition(
            name='discount_amount',
            expression='(price * discount_pct / 100)'
        )
        
        self.builder.register_virtual_column(vc1)
        self.builder.register_virtual_column(vc2)
        self.builder.register_virtual_column(vc3)
        
        assert self.builder.is_virtual_column('profit')
        assert self.builder.is_virtual_column('total')
        assert self.builder.is_virtual_column('discount_amount')
        assert len(self.builder._registered_names) == 3
    
    # ========================================================================
    # Edge Cases
    # ========================================================================
    
    def test_expression_with_numbers(self):
        """Test expressions with numeric literals."""
        vc = VirtualColumnDefinition(
            name='tax',
            expression='(price * 0.08)'
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'price' in sql
    
    def test_expression_with_negative_numbers(self):
        """Test expressions with negative numbers."""
        vc = VirtualColumnDefinition(
            name='adjusted',
            expression='(value + -10)'
        )
        
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)
    
    def test_empty_table_map(self):
        """Test builder with empty table map (edge case)."""
        default_table = Table('default')
        builder = VirtualColumnExpressionBuilder({}, default_table)
        
        vc = VirtualColumnDefinition(
            name='test',
            expression='(a + b)'
        )
        
        term = builder.register_virtual_column(vc)
        assert isinstance(term, Term)
    
    # ========================================================================
    # SQL CASE WHEN Syntax Support
    # ========================================================================
    
    def test_sql_case_when_simple(self):
        """Test SQL CASE WHEN syntax with simple condition."""
        vc = VirtualColumnDefinition(
            name='category',
            expression='CASE WHEN amount > 1000 THEN \'High\' ELSE \'Low\' END',
            output_type='VARCHAR'
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'CASE' in sql
        assert 'amount' in sql
    
    def test_sql_case_when_multiple_conditions(self):
        """Test SQL CASE WHEN with multiple WHEN clauses."""
        vc = VirtualColumnDefinition(
            name='grade',
            expression='CASE WHEN score >= 90 THEN \'A\' WHEN score >= 80 THEN \'B\' WHEN score >= 70 THEN \'C\' ELSE \'F\' END',
            output_type='VARCHAR'
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'CASE' in sql
        assert 'score' in sql
    
    def test_sql_case_when_no_else(self):
        """Test SQL CASE WHEN without ELSE clause."""
        vc = VirtualColumnDefinition(
            name='flag',
            expression='CASE WHEN active = 1 THEN \'Yes\' END',
        )
        
        # Should convert = to ==
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)
    
    def test_sql_case_when_with_arithmetic(self):
        """Test SQL CASE WHEN with arithmetic in result."""
        vc = VirtualColumnDefinition(
            name='adjusted_price',
            expression='CASE WHEN day = 20 THEN rate * 2 ELSE rate END',
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'CASE' in sql
        assert 'day' in sql
        assert 'rate' in sql
    
    def test_sql_case_when_mixed_case_keywords(self):
        """Test SQL CASE WHEN with mixed case keywords."""
        vc = VirtualColumnDefinition(
            name='status',
            expression='case when value > 100 then \'high\' else \'low\' end',
        )
        
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)
    
    def test_pypika_case_still_works(self):
        """Test that Pypika Python syntax still works."""
        vc = VirtualColumnDefinition(
            name='category',
            expression='CASE().when(amount > 1000, "High").else_("Low")',
            output_type='VARCHAR'
        )
        
        term = self.builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'CASE' in sql

    # ========================================================================
    # DuckDB narrow-integer promotion (BIGINT cast)
    # ========================================================================

    def test_duckdb_uint16_column_promoted_to_bigint(self):
        """UINT16 columns must be wrapped in CAST(... AS BIGINT) for DuckDB to prevent overflow."""
        builder = VirtualColumnExpressionBuilder(
            self.table_map,
            self.table,
            db_type='duckdb',
            column_types={'price': 'UINT16', 'quantity': 'UINT16'},
        )
        vc = VirtualColumnDefinition(
            name='cslot',
            expression='price * 20 + quantity * 20 * 1024',
        )
        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        # Both UINT16 columns must be wrapped in CAST(... AS BIGINT)
        assert sql.count('CAST') >= 2
        assert 'BIGINT' in sql

    def test_duckdb_mixed_types_only_narrow_promoted(self):
        """Only narrow integer columns are promoted; BIGINT and VARCHAR columns are not cast."""
        builder = VirtualColumnExpressionBuilder(
            self.table_map,
            self.table,
            db_type='duckdb',
            column_types={'slot': 'UINT16', 'hfn': 'BIGINT'},
        )
        vc = VirtualColumnDefinition(
            name='combined',
            expression='slot + hfn',
        )
        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        # slot (UINT16) is promoted, hfn (BIGINT) is not
        assert 'CAST' in sql
        assert 'BIGINT' in sql
        # BIGINT cast appears exactly once (for the narrow column only)
        assert sql.count('BIGINT') == 1

    def test_duckdb_int32_promoted(self):
        """INT32/INTEGER columns are promoted to avoid overflow when multiplied."""
        builder = VirtualColumnExpressionBuilder(
            self.table_map,
            self.table,
            db_type='duckdb',
            column_types={'value': 'INT32'},
        )
        vc = VirtualColumnDefinition(
            name='large',
            expression='value * 100000',
        )
        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'CAST' in sql
        assert 'BIGINT' in sql

    def test_clickhouse_no_promotion_even_with_column_types(self):
        """column_types has no effect on ClickHouse (type promotion is DB-native)."""
        builder = VirtualColumnExpressionBuilder(
            self.table_map,
            self.table,
            db_type='clickhouse',
            column_types={'price': 'UINT16'},
        )
        vc = VirtualColumnDefinition(
            name='total',
            expression='price * 20',
        )
        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='`')
        # No BIGINT cast inserted for ClickHouse
        assert 'BIGINT' not in sql

    def test_duckdb_no_column_types_no_promotion(self):
        """Without column_types, behaviour is unchanged (no spurious casts)."""
        builder = VirtualColumnExpressionBuilder(
            self.table_map,
            self.table,
            db_type='duckdb',
        )
        vc = VirtualColumnDefinition(
            name='total',
            expression='price * 20',
        )
        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        assert 'BIGINT' not in sql

    def test_duckdb_hive_overflow_expression(self):
        """Reproduces the real-world overflow case: slot + sfn*20 + hfnTickCount*20*1024."""
        table = Table('partition1')
        builder = VirtualColumnExpressionBuilder(
            {'partition1': table},
            table,
            db_type='hive_parquet',
            column_types={
                'slot': 'UINT16',
                'sfn': 'UINT16',
                'hfnTickCount': 'UINT16',
            },
        )
        vc = VirtualColumnDefinition(
            name='cslot',
            expression='slot + sfn * 20 + hfnTickCount * 20 * 1024',
        )
        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')
        # All three UINT16 columns must be cast to BIGINT before arithmetic
        assert sql.count('BIGINT') == 3

    def test_logical_numeric_output_type_does_not_emit_numeric_cast(self):
        """Frontend's generic numeric hint should preserve inferred SQL type."""
        builder = VirtualColumnExpressionBuilder(
            self.table_map,
            self.table,
            db_type='duckdb',
            column_types={'slot': 'UINT16', 'sfn': 'UINT16', 'hfnTickCount': 'UINT16'},
        )
        vc = VirtualColumnDefinition(
            name='cslot',
            expression='slot + sfn * 20 + hfnTickCount * 20 * 1024',
            output_type='numeric',
        )

        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')

        assert 'NUMERIC' not in sql
        assert 'BIGINT' in sql

    def test_explicit_sql_output_type_still_emits_cast(self):
        """Explicit SQL output types should continue to be honored."""
        builder = VirtualColumnExpressionBuilder(
            self.table_map,
            self.table,
            db_type='duckdb',
        )
        vc = VirtualColumnDefinition(
            name='margin',
            expression='(revenue - cost)',
            output_type='DOUBLE',
        )

        term = builder.register_virtual_column(vc)
        sql = term.get_sql(quote_char='"')

        assert 'CAST' in sql
        assert 'DOUBLE' in sql

    def test_output_type_cast_keeps_null_on_clickhouse(self):
        """ClickHouse fails a cast to a plain type on the first NULL row
        ("Cannot convert NULL value to non-Nullable type"), so the target is
        Nullable. Seen with CONCAT over a nullable column and output type text."""
        builder = VirtualColumnExpressionBuilder(self.table_map, self.table, db_type='clickhouse')
        vc = VirtualColumnDefinition(name='label', expression="CONCAT(region, '_x')", output_type='text')

        sql = builder.register_virtual_column(vc).get_sql(quote_char='`')

        assert sql == "CAST(CONCAT(`region`,'_x') AS Nullable(String))"

    def test_output_type_cast_is_plain_on_duckdb(self):
        """DuckDB keeps NULL through a cast; its SQL is as before."""
        builder = VirtualColumnExpressionBuilder(self.table_map, self.table, db_type='duckdb')
        vc = VirtualColumnDefinition(name='label', expression="CONCAT(region, '_x')", output_type='text')

        sql = builder.register_virtual_column(vc).get_sql(quote_char='"')

        assert sql == """CAST(CONCAT("region",'_x') AS TEXT)"""



class TestLinkColumnExpressions:
    """URL-building expressions for link columns.

    String literals are masked before the safety scan, so URL content that
    merely contains a DDL/DML keyword substring (``?sort=created_at``,
    ``/updates``) is accepted while real injection attempts still fail.
    """

    def setup_method(self):
        self.table = Table('cells')
        self.table_map = {'cells': self.table}
        self.builder = VirtualColumnExpressionBuilder(self.table_map, self.table)

    @pytest.mark.parametrize('expression', [
        "CONCAT('https://jira.corp/browse/', ticket_id)",
        "CONCAT('https://tool/api/v2/report?sort=created_at&id=', cell_id)",
        "CONCAT('https://ncm/cells/', cell_id, '/updates')",
        "CONCAT('https://kb/articles/rf--tuning/', cell_id)",
        "CONCAT('https://host/x/', cell_id, '__', site_id)",
        "CONCAT('https://g/d/x?q=a;b=c&t=', cell_id)",
    ])
    def test_url_expressions_are_accepted(self, expression):
        """URLs whose literal content contains keywords/comment tokens are allowed."""
        vc = VirtualColumnDefinition(name='cell_link', expression=expression, output_type='text')
        term = self.builder.register_virtual_column(vc)
        assert isinstance(term, Term)

    @pytest.mark.parametrize('expression', [
        "1; DROP TABLE users",
        "cell_id -- comment",
        "cell_id /* comment */ + 1",
        "DELETE FROM t",
        "(cell_id).__class__",
        "CREATE TABLE x",
        "CONCAT('a','b'); DROP TABLE t",
        "CONCAT('ok') -- trailing",
    ])
    def test_injection_attempts_still_rejected(self, expression):
        """Keywords and comment tokens outside string literals remain forbidden."""
        vc = VirtualColumnDefinition(name='bad', expression=expression)
        with pytest.raises(QueryGenerationError):
            self.builder.register_virtual_column(vc)

    def test_url_literal_is_not_mangled_and_source_fields_exclude_it(self):
        """Dots/slashes inside the URL are neither treated as column refs nor rewritten."""
        vc = VirtualColumnDefinition(
            name='cell_link',
            expression="CONCAT('https://ncm.corp.example.com/cell/', cell_id)",
            output_type='text',
        )
        term = self.builder.register_virtual_column(vc)

        sql = term.get_sql(quote_char='"')
        assert 'https://ncm.corp.example.com/cell/' in sql
        assert self.builder.get_source_fields('cell_link') == ['cell_id']

    def test_link_flag_does_not_affect_generated_sql(self):
        """`link` is presentation-only and must not change the emitted expression."""
        plain = VirtualColumnExpressionBuilder(self.table_map, self.table)
        linked = VirtualColumnExpressionBuilder(self.table_map, self.table)
        expression = "CONCAT('https://ncm/cell/', cell_id)"

        a = plain.register_virtual_column(
            VirtualColumnDefinition(name='u', expression=expression, output_type='text')
        )
        b = linked.register_virtual_column(
            VirtualColumnDefinition(name='u', expression=expression, output_type='text', link=True)
        )

        assert a.get_sql(quote_char='"') == b.get_sql(quote_char='"')
