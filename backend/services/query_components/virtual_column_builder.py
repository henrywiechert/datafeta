# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Builder for virtual column expressions using Pypika."""

from typing import Any, Dict, List, Optional, Set
import re
import logging

from pypika.terms import Term, Field, ValueWrapper
from pypika.enums import SqlType
from pypika.functions import (
    Function, Abs, Coalesce, Concat, Upper, Lower, 
    Length, NullIf, Substring, Cast
)

from backend.dialects import get_dialect, quote_identifier, ClickHouseDialect
from backend.exceptions import QueryGenerationError
from backend.models.data_source import VirtualColumnDefinition, validate_sql_type_name
from backend.services.query_components.expression_parser import (
    ExpressionError,
    ExpressionParser,
    FunctionSpec,
    referenced_columns,
)

logger = logging.getLogger(__name__)


# DuckDB integer types narrower than BIGINT that can overflow during arithmetic.
# These are promoted to BIGINT when referenced in virtual column expressions so
# that intermediate arithmetic (e.g. uint16 * 20480) does not silently overflow.
_NARROW_INT_TYPES: frozenset = frozenset({
    'UINT8', 'UTINYINT',
    'UINT16', 'USMALLINT',
    'UINT32', 'UINTEGER',
    'INT8', 'TINYINT',
    'INT16', 'SMALLINT',
    'INT32', 'INTEGER', 'INT',
})

# Frontend virtual-column editor sends logical output-type hints rather than
# concrete SQL types.  In particular, DuckDB's bare NUMERIC cast can coerce the
# result into an unnecessary decimal type, so we avoid casting for the generic
# "numeric" hint and only apply casts for explicit SQL types.
_LOGICAL_OUTPUT_TYPES_NO_CAST: frozenset = frozenset({'numeric'})
_BUILTIN_SOURCE_FIELDS: frozenset = frozenset({'_source_database', '_source_table'})

# Custom function classes for functions not directly available in Pypika
class Round(Function):
    """ROUND function for rounding numeric values."""
    def __init__(self, term, precision=None):
        super(Round, self).__init__('ROUND', term, precision) if precision is not None else super(Round, self).__init__('ROUND', term)


class Floor(Function):
    """FLOOR function for rounding down to nearest integer."""
    def __init__(self, term):
        super(Floor, self).__init__('FLOOR', term)


class Ceil(Function):
    """CEIL function for rounding up to nearest integer."""
    def __init__(self, term):
        super(Ceil, self).__init__('CEIL', term)


class Int(Cast):
    """INT function for converting values to integers (uses BIGINT for large values)."""
    def __init__(self, term):
        # Use pypika's Cast class with BIGINT type
        super(Int, self).__init__(term, 'BIGINT')


def _cast(term: Term, sql_type: Term) -> Term:
    """CAST(value, 'TYPE'). The type is written into the SQL as it is."""
    return Cast(term, validate_sql_type_name(str(getattr(sql_type, 'value', ''))))


_FUNCTIONS: Dict[str, FunctionSpec] = {
    'ROUND': FunctionSpec(Round, 1, 2),
    'FLOOR': FunctionSpec(Floor, 1, 1),
    'CEIL': FunctionSpec(Ceil, 1, 1),
    'ABS': FunctionSpec(Abs, 1, 1),
    'INT': FunctionSpec(Int, 1, 1),
    'COALESCE': FunctionSpec(Coalesce, 1, None),
    'NULLIF': FunctionSpec(NullIf, 2, 2),
    'CONCAT': FunctionSpec(Concat, 1, None),
    'UPPER': FunctionSpec(Upper, 1, 1),
    'LOWER': FunctionSpec(Lower, 1, 1),
    'LENGTH': FunctionSpec(Length, 1, 1),
    'SUBSTRING': FunctionSpec(Substring, 3, 3),
    'CAST': FunctionSpec(_cast, 2, 2),
}


class SplitFunctionTerm(Term):
    """Custom term for SPLIT(value, delimiter, index) handling DB-specific syntax."""

    def __init__(self, value: Term, delimiter: Term, index: Term, db_type: str):
        super().__init__()
        self.value = value
        self.delimiter = delimiter
        self.index = index
        self.db_type = db_type

    def get_sql(self, **kwargs) -> str:
        raw_db_type = (kwargs.get('db_type') or self.db_type or 'clickhouse').lower()
        use_clickhouse = isinstance(get_dialect(raw_db_type), ClickHouseDialect)
        value_sql = self.value.get_sql(**kwargs)
        delimiter_sql = self.delimiter.get_sql(**kwargs)
        index_sql = self.index.get_sql(**kwargs)

        if use_clickhouse:
            safe_value_sql = f"coalesce({value_sql}, '')"
            parts_sql = f"splitByString({delimiter_sql}, {safe_value_sql})"
            length_sql = f"toInt64(length({parts_sql}))"
            base_index_sql = (
                f"if(({index_sql}) > 0, ({index_sql}), {length_sql} + ({index_sql}) + 1)"
            )
            safe_length_sql = f"greatest({length_sql}, 1)"
            clamped_index_sql = f"greatest(1, least({base_index_sql}, {safe_length_sql}))"
            element_sql = f"arrayStringConcat(arraySlice({parts_sql}, {clamped_index_sql}, 1), '')"
            out_of_range_sql = f"(({base_index_sql}) < 1 OR ({base_index_sql}) > {length_sql} OR {length_sql} = 0)"
            sql = f"if({out_of_range_sql}, '', {element_sql})"
        else:
            # Default to split_part syntax (DuckDB/Postgres style)
            sql = f"split_part({value_sql}, {delimiter_sql}, {index_sql})"

        if getattr(self, 'alias', None):
            quote_char = kwargs.get('quote_char', '"')
            sql = f"{sql} {quote_identifier(self.alias, quote_char)}"

        return sql


class VirtualColumnExpressionBuilder:
    """
    Converts virtual column string expressions to Pypika Terms.
    
    The syntax is defined by ``ExpressionParser``. This class supplies what
    depends on the query: the columns (also as ``table.column``), the functions
    and the cast to the output type. Expressions cannot reference other virtual
    columns.
    """
    
    def __init__(
        self,
        table_map: Dict[str, Any],
        default_table: Any,
        db_type: str = 'clickhouse',
        column_types: Optional[Dict[str, str]] = None,
        source_database: Optional[str] = None,
        source_table: Optional[str] = None,
    ):
        """
        Initialize the builder.
        
        Args:
            table_map: Dictionary mapping table names to Pypika Table objects
            default_table: Default Pypika Table object for unqualified column names
            db_type: Database type ('clickhouse', 'duckdb', etc.)
            column_types: Optional mapping of column name -> DB data type.  When
                provided for DuckDB sources, narrow integer columns (UINT16, INT32,
                etc.) are automatically promoted to BIGINT to prevent arithmetic
                overflow in virtual column expressions.
            source_database: Synthetic database name exposed via
                ``_source_database`` inside expressions.
            source_table: Synthetic table name exposed via ``_source_table``
                inside expressions.
        """
        self.table_map = table_map
        self.default_table = default_table
        self.virtual_column_map: Dict[str, Term] = {}
        self._registered_names: Set[str] = set()
        self._source_fields_map: Dict[str, List[str]] = {}  # Maps vc name -> source field names
        self.db_type = self._normalize_db_type(db_type)
        self.source_database = source_database or ''
        self.source_table = source_table or getattr(default_table, '_table_name', '')
        # Normalise to upper-case for reliable look-ups
        self.column_types: Dict[str, str] = {
            k: v.upper() for k, v in (column_types or {}).items()
        }
    
    def register_virtual_column(
        self, 
        virtual_column: VirtualColumnDefinition
    ) -> Term:
        """
        Parse and register a virtual column definition.
        
        Args:
            virtual_column: VirtualColumnDefinition to register
            
        Returns:
            Pypika Term representing the expression
            
        Raises:
            QueryGenerationError: If expression is invalid or contains references to other virtual columns
        """
        name = virtual_column.name
        expression = virtual_column.expression
        output_type = virtual_column.output_type
        
        # Check for duplicate names
        if name in self._registered_names:
            raise QueryGenerationError(f"Duplicate virtual column name: {name}")
        
        logger.info(f"Registering virtual column '{name}' with expression: '{expression}' (repr: {repr(expression)})")
        logger.debug(f"Registering virtual column '{name}' with expression: {expression}")
        
        try:
            # Extract source field names before parsing (for UNION queries to check availability)
            source_fields = self._extract_column_references(expression)
            
            # Parse expression into Pypika Term
            pypika_term = self._parse_expression(expression)
            
            # Apply type cast if specified
            resolved_output_type = self._resolve_output_type(output_type)
            if resolved_output_type:
                # The expression can be NULL; SqlType keeps pypika from
                # upper-casing the dialect's type (ClickHouse: Nullable(...)).
                cast_type = get_dialect(self.db_type).nullable_cast_type(resolved_output_type)
                pypika_term = Cast(pypika_term, SqlType(cast_type))
            
            # Store in maps
            self.virtual_column_map[name] = pypika_term
            self._registered_names.add(name)
            self._source_fields_map[name] = source_fields
            
            logger.debug(f"Successfully registered virtual column '{name}' with source fields: {source_fields}")
            return pypika_term
            
        except Exception as e:
            logger.error(f"Failed to parse virtual column '{name}': {e}")
            raise QueryGenerationError(f"Invalid virtual column expression for '{name}': {e}") from e
    
    def get_virtual_column_term(self, name: str) -> Optional[Term]:
        """
        Retrieve a previously registered virtual column term.
        
        Args:
            name: Name of the virtual column
            
        Returns:
            Pypika Term if found, None otherwise
        """
        return self.virtual_column_map.get(name)
    
    def is_virtual_column(self, name: str) -> bool:
        """Check if a column name is a registered virtual column."""
        return name in self._registered_names
    
    def get_source_fields(self, name: str) -> List[str]:
        """
        Get the list of source field names that a virtual column depends on.
        
        This is used by UNION query builder to determine if a virtual column
        can be computed from the columns available in a specific table.
        
        Args:
            name: Name of the virtual column
            
        Returns:
            List of source field names, or empty list if not a virtual column
        """
        return self._source_fields_map.get(name, [])
    
    def _parse_expression(self, expression: str) -> Term:
        """
        Parse a SQL expression string into a Pypika Term.
        
        Args:
            expression: SQL expression string
            
        Returns:
            Pypika Term object
            
        Raises:
            ExpressionError: If expression is invalid
        """
        virtual_refs = [
            col for col in self._extract_column_references(expression) if col in self._registered_names
        ]
        if virtual_refs:
            raise ExpressionError(
                f"Virtual column expressions cannot reference other virtual columns. "
                f"Found references to: {', '.join(virtual_refs)}"
            )

        return ExpressionParser(
            expression,
            functions={**_FUNCTIONS, 'SPLIT': FunctionSpec(self._split_function, 3, 3)},
            column=self._get_field_reference,
            is_column=self._is_known_column_name,
        ).parse()

    def _extract_column_references(self, expression: str) -> List[str]:
        """Column names (including qualified/dotted names) an expression reads."""
        return referenced_columns(expression, self._is_known_column_name)

    def _is_known_column_name(self, name: str) -> bool:
        """Decide whether a double/backtick-quoted token is a column identifier.

        Quoted tokens are required for column names containing spaces or special
        characters. Short punctuation tokens (e.g. ``"_"``, ``":"``) are treated
        as string literals — commonly used as SPLIT delimiters in virtual columns.
        """
        if not name:
            return False

        if ' ' in name:
            return True

        if '.' in name:
            table_name, _ = name.split('.', 1)
            if table_name in self.table_map:
                return True

        if name in self.column_types:
            return True

        for col_name in self.column_types:
            if col_name.endswith(f'.{name}'):
                return True

        # Without schema metadata, treat only non-identifier tokens as literals.
        if not self.column_types:
            if len(name) == 1:
                return False
            if name in {'-', ':', '/', '|', '.', ',', ';'}:
                return False
            if re.fullmatch(r'[a-zA-Z_][a-zA-Z0-9_]*', name):
                return False

        return False
    
    def _get_field_reference(self, field_name: str) -> Term:
        """
        Get Pypika term reference for a column name.
        
        Supports qualified names: table.column
        
        IMPORTANT: Only treats as qualified (table.column) if the prefix is a known table name
        AND it's NOT the default table. If the prefix matches the default table, we treat the
        entire field_name as a column name because:
        1. Columns in the default table don't need qualification
        2. The dot is likely part of the column name itself (e.g., 'table.column_name' as a column)
        
        Args:
            field_name: Column name, optionally qualified
            
        Returns:
            Pypika Term object
        """
        if field_name in _BUILTIN_SOURCE_FIELDS:
            if field_name == '_source_database':
                return ValueWrapper(self.source_database)
            return ValueWrapper(self.source_table)

        if '.' in field_name:
            # Check if this is actually a table-qualified reference
            table_name, column_name = field_name.split('.', 1)
            
            # Get the default table name for comparison
            default_table_name = getattr(self.default_table, '_table_name', None)
            is_multi_table = len(self.table_map) > 1
            
            # Split when prefix is a known table. In multi-table JOIN queries, always
            # treat table.column as qualified even for the primary/default table.
            # In single-table queries, a prefix matching the only table means the dot
            # is part of the literal column name (e.g. 'tableName.colName').
            if table_name in self.table_map and (is_multi_table or table_name != default_table_name):
                # Qualified name: table.column
                logger.debug(f"Field '{field_name}' recognized as qualified: table '{table_name}', column '{column_name}'")
                table = self.table_map[table_name]
                field_term = table[column_name]
                bare_name = column_name
            else:
                # Either not a table prefix, or prefix matches default table in single-table query
                # Treat entire name as column name (dot is part of column name)
                logger.debug(f"Field '{field_name}' treated as full column name (prefix '{table_name}' is default table or unknown)")
                field_term = self.default_table[field_name]
                bare_name = field_name
        else:
            # Unqualified name: column
            field_term = self.default_table[field_name]
            bare_name = field_name

        # For DuckDB, promote narrow integer columns to BIGINT to prevent arithmetic
        # overflow in virtual column expressions (e.g. UINT16 * 20480 overflows).
        if not isinstance(get_dialect(self.db_type), ClickHouseDialect) and self.column_types:
            col_type = self.column_types.get(bare_name) or self.column_types.get(field_name, '')
            if col_type in _NARROW_INT_TYPES:
                logger.debug(
                    f"Promoting column '{field_name}' from {col_type} to BIGINT "
                    f"for DuckDB virtual column arithmetic"
                )
                return Cast(field_term, 'BIGINT')

        return field_term
    
    @staticmethod
    def _resolve_output_type(output_type: Optional[str]) -> Optional[str]:
        """Normalize frontend logical output-type hints to SQL cast types.

        The frontend currently sends logical hints such as ``numeric``. These
        should not always translate to a literal SQL CAST target. For numeric
        expressions we preserve the engine's inferred type, which avoids
        DuckDB-specific coercion to DECIMAL/NUMERIC for integer arithmetic.

        Explicit SQL types such as DOUBLE, INTEGER, or VARCHAR are passed
        through unchanged.
        """
        if not output_type:
            return None

        normalized = output_type.strip()
        if normalized.lower() in _LOGICAL_OUTPUT_TYPES_NO_CAST:
            return None

        return normalized

    @staticmethod
    def _normalize_db_type(db_type: Optional[str]) -> str:
        # Return the dialect's canonical name so internal comparisons use the
        # dialect hierarchy instead of ad-hoc string sets.
        return get_dialect(db_type or 'clickhouse').name

    def _split_function(self, value: Term, delimiter: Term, index: Term) -> Term:
        """Build SPLIT(value, delimiter, index) term with DB-specific SQL."""
        return SplitFunctionTerm(value, delimiter, index, self.db_type)
