# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""
Dialect-aware string literals in SQL rendered by PyPika.

PyPika writes a Python string as a literal by doubling the quote and nothing
else. That is complete for standard SQL, but not for an engine that also reads
a backslash as an escape: on ClickHouse the value ``x\\`` renders as ``'x\\'``,
the closing quote is swallowed and whatever follows runs as SQL.

PyPika has no hook for this. Comparison operators wrap their constants in
``ValueWrapper`` directly, so a custom wrapper class never reaches them. The
formatter of ``ValueWrapper`` is therefore wrapped here, once, and applies
``SqlDialect.escape_string_value`` before PyPika quotes the value.

The dialect is recognised by the identifier quote character, which every render
call passes (``get_sql(quote_char=dialect.quote_char)``). Dialects that share a
quote character must therefore share their string escaping.
"""

from typing import Any, Dict, Iterable

from pypika.terms import ValueWrapper

from backend.dialects.base import SqlDialect

_dialect_by_quote_char: Dict[str, SqlDialect] = {}
_pypika_formatter = ValueWrapper.get_formatted_value.__func__


def _get_formatted_value(cls, value: Any, **kwargs: Any) -> str:
    # Without a secondary quote character PyPika writes the value unquoted
    # (query parameters); only a quoted literal needs escaping.
    if isinstance(value, str) and kwargs.get("secondary_quote_char"):
        dialect = _dialect_by_quote_char.get(kwargs.get("quote_char"))
        if dialect is not None:
            value = dialect.escape_string_value(value)
    return _pypika_formatter(cls, value, **kwargs)


def install_literal_escaping(dialects: Iterable[SqlDialect]) -> None:
    """Make PyPika escape string literals the way each given dialect needs."""
    for dialect in dialects:
        _dialect_by_quote_char[dialect.quote_char] = dialect
    ValueWrapper.get_formatted_value = classmethod(_get_formatted_value)
