# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Checks a virtual column before it is saved: can it be used, and which type does it have?"""

import logging
import re
from typing import List, Optional, Set, Tuple

from backend.connectors.base import BaseConnector
from backend.exceptions import QueryExecutionError, QueryGenerationError
from backend.models.data_source import ConnectionDetails
from backend.models.query import (
    Dimension,
    QueryDescription,
    VirtualColumnCheckRequest,
    VirtualColumnCheckResponse,
)
from backend.services.query_components.schema_type_provider import SchemaTypeProvider
from backend.services.query_components.union.virtual_column_checker import (
    BUILTIN_SOURCE_FIELDS,
    get_virtual_column_source_fields,
)
from backend.services.query_execution_service import QueryExecutionService

logger = logging.getLogger(__name__)

# What the databases and drivers write around the sentence that helps the user.
_ERROR_START = re.compile(r'.*?(?:\b\w+ Error: |DB::Exception: )', re.DOTALL)
_ERROR_END = re.compile(r'\n\s*(?:LINE \d+|Candidate functions):.*|\s*\(version .*|:? [Ii]n scope SELECT.*|: While processing.*', re.DOTALL)


class VirtualColumnCheckService:
    """Describes the query that reads the column, which costs no scan of the data."""

    def __init__(self, connector: BaseConnector, conn_details: ConnectionDetails) -> None:
        self._connector = connector
        self._queries = QueryExecutionService(connector, conn_details)
        self._types = SchemaTypeProvider(connector)

    def check(self, request: VirtualColumnCheckRequest) -> VirtualColumnCheckResponse:
        column = request.virtualColumn
        query_desc = QueryDescription(
            target_table=request.table,
            target_database=request.database,
            dimensions=[Dimension(field=column.name, flavour='discrete')],
            virtual_columns=[column],
            virtual_table=request.virtualTable,
        )
        self._queries.validate_query(query_desc)
        try:
            sql, _ = self._queries.translate_query(query_desc, force_raw=True)
            missing = self._missing_columns(request)
            if missing:
                return VirtualColumnCheckResponse(error=(
                    f"There is no column named {', '.join(missing)}. "
                    "A virtual column cannot use other virtual columns."
                ))
            _, rows = self._connector.fetch_data(f"DESCRIBE ({sql})")
        except QueryGenerationError as e:
            return VirtualColumnCheckResponse(error=str(e.__cause__ or e))
        except QueryExecutionError as e:
            return VirtualColumnCheckResponse(error=_readable(str(e)))
        for row in rows:
            # DuckDB: column_name, column_type, ...; ClickHouse: name, type, ...
            name, column_type = list(row.values())[:2]
            if name == column.name:
                return VirtualColumnCheckResponse(type=column_type)
        return VirtualColumnCheckResponse()

    def _missing_columns(self, request: VirtualColumnCheckRequest) -> List[str]:
        """Names no table has. A union would fill them with NULL instead of failing."""
        known: Set[str] = set()
        for database, table in self._tables(request):
            types = self._types.get_types(database, table)
            if not types:
                return []
            for name in types:
                known.update((name, f'{table}.{name}'))
        sources = get_virtual_column_source_fields([request.virtualColumn], logger, known)
        # DuckDB ignores case; ClickHouse reports a wrong case by itself.
        known_lower = {name.lower() for name in known}
        return [
            name for name in sources[request.virtualColumn.name]
            if name not in BUILTIN_SOURCE_FIELDS and name.lower() not in known_lower
        ]

    @staticmethod
    def _tables(request: VirtualColumnCheckRequest) -> List[Tuple[Optional[str], str]]:
        tables = [(request.database, request.table)]
        if request.virtualTable:
            tables += [(request.database, join.table_name) for join in request.virtualTable.joined_tables]
            tables += [
                (union.database or request.database, union.table_name)
                for union in request.virtualTable.union_tables
            ]
        return tables


def _readable(message: str) -> str:
    """The database's own sentence, without driver details and the generated SQL."""
    return _ERROR_END.sub('', _ERROR_START.sub('', message, count=1)).strip() or message
