# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Hints about the values of columns, which the UI turns into a field's default role.

A numeric column is offered as a measure. Some integer columns are categories
instead (a year, a rating, a status code): they hold few distinct values, each
many times. Listing columns marks them (``Column.few_distinct_values``), and
the frontend starts such a field as a discrete dimension.
"""

from __future__ import annotations

import logging
import threading
import time
import weakref
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from backend.connectors.base import BaseConnector
from backend.dialects import engine_name, get_dialect
from backend.models.data_source import Column, ConnectionDetails

logger = logging.getLogger(__name__)

# An integer column counts as a category with at most this many distinct values...
MAX_DISTINCT_VALUES = 20
# ...each of which occurs this often on average. Without it every integer
# column of a small table would qualify: twelve rows hold at most twelve values.
MIN_ROWS_PER_VALUE = 3
# The check reads this many rows, whatever the size of the table, so listing
# the columns of a large table stays fast. A column that only shows more values
# further down is marked all the same; the user can turn the field into a measure.
SAMPLE_ROWS = 100_000
# A view may have to do its joins before it can return any row.
CLICKHOUSE_TIME_LIMIT_SECONDS = 2
# Columns checked per table; a wider table keeps the defaults for the rest.
MAX_COLUMNS = 250
_CACHE_TTL_SECONDS = 300

_TEXT_TYPE_MARKERS = ("string", "varchar", "text", "char")

# Per connector, like the row counts: (database, table) -> (time, marked columns).
_caches: "weakref.WeakKeyDictionary[object, Dict[Tuple[Optional[str], str], Tuple[float, Set[str]]]]" = (
    weakref.WeakKeyDictionary()
)
_caches_lock = threading.Lock()


def clear_column_hints(connector: object) -> None:
    """Forget the hints of a connector whose data changed (e.g. files added)."""
    try:
        with _caches_lock:
            _caches.pop(connector, None)
    except TypeError:
        # A connector that cannot be referenced weakly has no hints kept (see _store).
        pass


def is_integer_type(data_type: str) -> bool:
    """Whether the frontend reads the type as an integer (``mapBackendDataType`` in fieldUtils.ts)."""
    lowered = (data_type or "").lower()
    if any(marker in lowered for marker in _TEXT_TYPE_MARKERS):
        return False
    return "int" in lowered


class ColumnHintService:
    """Marks the integer columns of a table that hold few distinct values."""

    def __init__(self, connector: BaseConnector, conn_details: Optional[ConnectionDetails] = None):
        self.connector = connector
        connector_dialect = getattr(connector, "sql_dialect", None) if connector else None
        if connector_dialect and isinstance(getattr(connector_dialect, "quote_char", None), str):
            self._dialect = connector_dialect
        elif conn_details is not None:
            self._dialect = get_dialect(conn_details.type)
        else:
            self._dialect = None

    def annotate(self, database: Optional[str], table: str, columns: Sequence[Column]) -> List[Column]:
        """The columns of ``table``, those it holds for marked ``few_distinct_values``. Never raises.

        Marked columns are copies: a connector may hand out the columns it keeps.
        """
        marked = self.few_distinct_value_columns(database, table, columns)
        return [
            column.model_copy(update={"few_distinct_values": True}) if column.name in marked else column
            for column in columns
        ]

    def few_distinct_value_columns(
        self, database: Optional[str], table: str, columns: Sequence[Column]
    ) -> Set[str]:
        """Names of the integer columns with few distinct values. Empty when the check fails."""
        candidates = [
            column for column in columns
            if not column.is_datetime and not column.is_virtual and is_integer_type(column.data_type)
        ][:MAX_COLUMNS]
        if not candidates or self._dialect is None:
            return set()

        key = (database, table)
        cached = self._cached(key)
        if cached is not None:
            return cached

        try:
            marked = self._probe(database, table, candidates)
        except Exception as error:  # a hint is never worth failing the column list
            logger.info("Column hints skipped for %s: %s", table, error)
            marked = set()
        self._store(key, marked)
        return marked

    def _probe(self, database: Optional[str], table: str, candidates: List[Column]) -> Set[str]:
        d = self._dialect
        quoted = [d.quote_identifier(column.name) for column in candidates]
        selects = []
        for index, column_sql in enumerate(quoted):
            selects.append(f"{d.distinct_count_sql(column_sql)} AS {d.quote_identifier(f'd{index}')}")
            selects.append(f"COUNT({column_sql}) AS {d.quote_identifier(f'n{index}')}")
        sql = (
            f"SELECT {', '.join(selects)} FROM ("
            f"SELECT {', '.join(quoted)} FROM {d.table_ref(table, database)} LIMIT {SAMPLE_ROWS}"
            f") AS {d.quote_identifier('_hint_sample')}"
        )
        if engine_name(d) == "clickhouse":
            sql += f" SETTINGS max_execution_time = {CLICKHOUSE_TIME_LIMIT_SECONDS}"

        _, rows = self.connector.fetch_data(sql)
        if not rows:
            return set()
        row = rows[0]
        marked: Set[str] = set()
        for index, column in enumerate(candidates):
            distinct = _as_int(_value(row, f"d{index}", 2 * index))
            present = _as_int(_value(row, f"n{index}", 2 * index + 1))
            if distinct is None or present is None:
                continue
            if 1 <= distinct <= MAX_DISTINCT_VALUES and present >= distinct * MIN_ROWS_PER_VALUE:
                marked.add(column.name)
        return marked

    def _cached(self, key: Tuple[Optional[str], str]) -> Optional[Set[str]]:
        try:
            with _caches_lock:
                entry = _caches.get(self.connector, {}).get(key)
        except TypeError:
            # A connector that cannot be referenced weakly has no hints kept (see _store).
            return None
        if entry is None or time.time() - entry[0] > _CACHE_TTL_SECONDS:
            return None
        return set(entry[1])

    def _store(self, key: Tuple[Optional[str], str], marked: Set[str]) -> None:
        try:
            with _caches_lock:
                _caches.setdefault(self.connector, {})[key] = (time.time(), set(marked))
        except TypeError:
            # A connector that cannot be referenced weakly: the check runs each time.
            pass


def _value(row: Any, alias: str, index: int) -> Any:
    """A result value by alias, else by position.

    ClickHouse sometimes names a result column after its expression instead of
    its alias, and some connectors return rows as lists.
    """
    if isinstance(row, dict):
        if alias in row:
            return row[alias]
        row = list(row.values())
    try:
        return row[index]
    except (IndexError, TypeError):
        return None


def _as_int(value: Any) -> Optional[int]:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None
