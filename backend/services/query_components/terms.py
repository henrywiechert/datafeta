# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Custom PyPika term helpers used by QueryService and related builders."""

from typing import Any, List, Optional

from pypika.terms import Field, Term, ValueWrapper

from backend.dialects import quote_identifier


class ExtractTerm(Term):
    """Custom pypika term for EXTRACT(part FROM field) syntax."""

    def __init__(self, part: str, field: Term):
        super().__init__()
        self.part = part
        self.field = field

    def get_sql(self, **kwargs) -> str:
        """Render as EXTRACT(part FROM field) with optional alias."""
        field_sql = self.field.get_sql(**kwargs)
        sql = f"EXTRACT({self.part} FROM {field_sql})"

        if hasattr(self, "alias") and self.alias:
            quote_char = kwargs.get("quote_char", '"')
            sql = f"{sql} AS {quote_identifier(self.alias, quote_char)}"

        return sql


class UnquotedField(Term):
    """Custom pypika term for referencing aliases without quotes in ORDER BY."""

    def __init__(self, name: str):
        super().__init__()
        self.name = name

    def get_sql(self, **kwargs) -> str:
        """Return the field name without quotes."""
        return self.name


class QuotedField(Term):
    """Custom pypika term for referencing aliases with quotes in ORDER BY."""

    def __init__(self, name: str):
        super().__init__()
        self.name = name

    def get_sql(self, **kwargs) -> str:
        """Return the field name with quotes (handles spaces and special characters)."""
        quote_char = kwargs.get("quote_char", '"')
        return quote_identifier(self.name, quote_char)


class TableQualifiedField(Field):
    """Column reference that always renders with its table prefix (`t`.`col`).

    Plain fields render unqualified in single-table queries. On engines where a
    bare name binds to a same-named SELECT alias first (see
    ``SqlDialect.select_aliases_shadow_columns``), the column inside an
    expression aliased back to its own name must be qualified to keep reading
    the physical column.
    """

    def get_sql(self, **kwargs) -> str:
        kwargs["with_namespace"] = True
        return super().get_sql(**kwargs)


class CastField(Term):
    """Custom pypika term for CAST(field AS type) with optional string replacement."""

    def __init__(self, field: Term, cast_type: str, replacement_pattern: Optional[str] = None):
        super().__init__()
        self.field = field
        self.cast_type = cast_type
        self.replacement_pattern = replacement_pattern

    def get_sql(self, **kwargs) -> str:
        """Render as CAST(REPLACE(field, pattern, '') AS type) or CAST(field AS type)."""
        field_sql = self.field.get_sql(**kwargs)

        if self.replacement_pattern:
            pattern_sql = ValueWrapper(self.replacement_pattern).get_sql(**kwargs)
            sql = f"CAST(REPLACE({field_sql}, {pattern_sql}, '') AS {self.cast_type})"
        else:
            sql = f"CAST({field_sql} AS {self.cast_type})"

        if hasattr(self, "alias") and self.alias:
            quote_char = kwargs.get("quote_char", '"')
            sql = f"{sql} AS {quote_identifier(self.alias, quote_char)}"

        return sql


class DuckDBFlexibleTimestamp(Term):
    """Parse a text column into TIMESTAMP in DuckDB, tolerating non-ISO layouts.

    Renders ``COALESCE(TRY_CAST(field AS TIMESTAMP), try_strptime(field, [fmts]))``.

    ``TRY_CAST`` handles every ISO8601 input (the common case). ``try_strptime`` is
    a fallback for non-standard layouts that ``CAST`` rejects (e.g. dashes in the
    time component like ``2026-01-26T07-00-44``). Both return NULL on failure, so an
    unparseable value yields NULL instead of aborting the whole query.
    """

    def __init__(self, field: Term, formats: List[str]):
        super().__init__()
        self.field = field
        self.formats = formats

    def get_sql(self, **kwargs) -> str:
        field_sql = self.field.get_sql(**kwargs)
        fmt_list = ", ".join(
            "'" + fmt.replace("'", "''") + "'" for fmt in self.formats
        )
        sql = (
            f"COALESCE(TRY_CAST({field_sql} AS TIMESTAMP), "
            f"try_strptime({field_sql}, [{fmt_list}]))"
        )

        if hasattr(self, "alias") and self.alias:
            quote_char = kwargs.get("quote_char", '"')
            sql = f"{sql} AS {quote_identifier(self.alias, quote_char)}"

        return sql


class CustomFunction(Term):
    """Custom pypika term for arbitrary SQL functions with arguments."""

    def __init__(self, function_name: str, args: List[Any]):
        super().__init__()
        self.function_name = function_name
        self.args = args

    def get_sql(self, **kwargs) -> str:
        """Render as FUNCTION_NAME(arg1, arg2, ...) with optional alias."""
        # Convert arguments to SQL representation
        arg_sql_parts = []
        for arg in self.args:
            if isinstance(arg, Term):
                arg_sql_parts.append(arg.get_sql(**kwargs))
            elif isinstance(arg, str):
                arg_sql_parts.append(ValueWrapper(arg).get_sql(**kwargs))
            else:
                arg_sql_parts.append(str(arg))
        
        args_str = ", ".join(arg_sql_parts)
        sql = f"{self.function_name}({args_str})"

        if hasattr(self, "alias") and self.alias:
            quote_char = kwargs.get("quote_char", '"')
            sql = f"{sql} AS {quote_identifier(self.alias, quote_char)}"

        return sql
