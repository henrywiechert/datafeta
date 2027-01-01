# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Helpers for builders that rework a compiled SELECT statement as text."""

import re
from typing import Optional, Tuple

_QUOTES = ("'", '"', '`')

_QUOTED_TEXT = re.compile(r"""'(?:[^'\\]|\\.)*'|"[^"]*"|`(?:[^`\\]|\\.)*`""", re.DOTALL)
_MORE_THAN_A_SCAN = re.compile(
    r"\b(DISTINCT|GROUP\s+BY|ORDER\s+BY|LIMIT|JOIN|OVER|WITH)\b", re.IGNORECASE
)


def split_at_top_level_from(sql: str) -> Optional[Tuple[str, str]]:
    """
    Split a SELECT statement at its own FROM keyword.

    Returns ``(text before FROM, text after FROM)``, or None when the statement
    has no FROM of its own. A FROM inside parentheses (``EXTRACT(HOUR FROM ts)``,
    a subquery), inside a string literal or inside a quoted identifier
    (``"FROM_CITY"``) is not the statement's FROM and is skipped.
    """
    depth = 0
    quote: Optional[str] = None
    for index, char in enumerate(sql):
        if quote:
            # A doubled quote closes and reopens here, which is equivalent.
            if char == quote:
                quote = None
        elif char in _QUOTES:
            quote = char
        elif char == '(':
            depth += 1
        elif char == ')':
            depth -= 1
        elif depth == 0 and char in 'Ff' and sql[index:index + 4].upper() == 'FROM':
            before = sql[index - 1] if index > 0 else ' '
            after = sql[index + 4] if index + 4 < len(sql) else ' '
            if not _is_word_char(before) and not _is_word_char(after):
                return sql[:index], sql[index + 4:]
    return None


def as_plain_scan(sql: str) -> Optional[str]:
    """
    The SELECT without its final ORDER BY if it only reads, filters and computes
    rows one by one, else None.

    Such a query is cheap to run several times. One that also groups, joins or
    limits is not. Keywords inside quotes are names or values and do not count.
    """
    text = _QUOTED_TEXT.sub(lambda quoted: "_" * len(quoted[0]), sql)
    start, _, order = text.rpartition("ORDER BY")
    if start and order.count("(") == order.count(")"):  # not the one of a subquery
        if _MORE_THAN_A_SCAN.search(order):
            return None
        text, sql = start, sql[:len(start)].rstrip()
    return None if _MORE_THAN_A_SCAN.search(text) else sql


def _is_word_char(char: str) -> bool:
    return char.isalnum() or char == '_'
