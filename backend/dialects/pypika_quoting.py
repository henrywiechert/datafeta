# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""
Dialect-aware string literals and identifiers in SQL rendered by PyPika.

PyPika writes a string literal and a quoted identifier by doubling the quote
character and nothing else. That is complete for standard SQL, but not for an
engine that also reads a backslash as an escape: on ClickHouse the value
``x\\`` renders as ``'x\\'``, and a column of that name the same way between
backticks. The closing quote is swallowed and whatever follows runs as SQL.

PyPika has no hook for this, so its two renderers are wrapped here, once:

- ``ValueWrapper.get_formatted_value`` for string literals. Comparison
  operators wrap their constants in ``ValueWrapper`` directly, so a custom
  wrapper class would never reach them.
- ``format_quotes`` for identifiers: every field, table, schema and alias
  PyPika writes goes through it.

Both apply the escaping the dialect defines (``SqlDialect.escape_string_value``
and ``escape_identifier_value``) before PyPika adds and doubles the quotes.

The dialect is recognised by the identifier quote character, which every render
call passes (``get_sql(quote_char=dialect.quote_char)``). Dialects that share a
quote character must therefore share their escaping.
"""

from typing import Any, Dict, Iterable, Optional

import pypika.dialects
import pypika.queries
import pypika.terms
import pypika.utils
from pypika.terms import ValueWrapper

from backend.dialects.base import SqlDialect

_dialect_by_quote_char: Dict[str, SqlDialect] = {}
_pypika_formatter = ValueWrapper.get_formatted_value.__func__
_pypika_format_quotes = pypika.utils.format_quotes

# Every PyPika module that imported format_quotes holds its own reference.
_MODULES_USING_FORMAT_QUOTES = (pypika.utils, pypika.terms, pypika.queries, pypika.dialects)


def _get_formatted_value(cls, value: Any, **kwargs: Any) -> str:
    # Without a secondary quote character PyPika writes the value unquoted
    # (query parameters); only a quoted literal needs escaping.
    if isinstance(value, str) and kwargs.get("secondary_quote_char"):
        dialect = _dialect_by_quote_char.get(kwargs.get("quote_char"))
        if dialect is not None:
            value = dialect.escape_string_value(value)
    return _pypika_formatter(cls, value, **kwargs)


def _format_quotes(value: Any, quote_char: Optional[str]) -> str:
    # String literals arrive here too, with the literal quote ("'"), which is
    # no dialect's identifier quote character: they pass through unchanged.
    dialect = _dialect_by_quote_char.get(quote_char)
    if dialect is not None:
        value = dialect.escape_identifier_value(str(value))
    return _pypika_format_quotes(value, quote_char)


def install_dialect_quoting(dialects: Iterable[SqlDialect]) -> None:
    """Make PyPika escape literals and identifiers the way each given dialect needs."""
    for dialect in dialects:
        _dialect_by_quote_char[dialect.quote_char] = dialect
    ValueWrapper.get_formatted_value = classmethod(_get_formatted_value)
    for module in _MODULES_USING_FORMAT_QUOTES:
        module.format_quotes = _format_quotes
