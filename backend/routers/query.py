# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""API router for query execution operations."""

import logging

import pyarrow as pa
from fastapi import APIRouter, Body, Depends
from fastapi.responses import Response

from backend.connectors.base import BaseConnector
from backend.dependencies import (
    get_active_connector,
    get_connection_details,
)
from backend.models.data_source import ConnectionDetails
from backend.models.query import (
    CountResponse,
    DistinctCountRequest,
    FieldProfileRequest,
    FieldProfileResponse,
    QueryDescription,
    QueryResult,
    RowCountRequest,
    VirtualColumnCheckRequest,
    VirtualColumnCheckResponse,
)
from backend.services.cardinality_service import CardinalityService
from backend.services.field_profile_service import FieldProfileService
from backend.services.query_execution_service import QueryExecutionService
from backend.services.virtual_column_check_service import VirtualColumnCheckService

logger = logging.getLogger(__name__)

router = APIRouter()

# Arrow schema metadata key carrying the executed SQL on /query-arrow responses.
QUERY_SQL_METADATA_KEY = b"query_sql"


@router.post("/row-count", response_model=CountResponse)
def get_row_count(
    request: RowCountRequest = Body(...),
    connector: BaseConnector = Depends(get_active_connector),
    conn_details: ConnectionDetails = Depends(get_connection_details)
):
    """
    Get the total row count for a table with optional filters applied.
    
    Used for the row counts in the table list and for paging the table view.
    """
    service = QueryExecutionService(connector, conn_details)
    return CountResponse(count=service.count_rows(request))


@router.post("/distinct-count", response_model=CountResponse)
def get_distinct_count(
    request: DistinctCountRequest = Body(...),
    connector: BaseConnector = Depends(get_active_connector),
    conn_details: ConnectionDetails = Depends(get_connection_details)
):
    """Get count of distinct values for a field, optionally filtered by a LIKE pattern."""
    logger.info(
        "distinct-count: field=%r, table=%r, sourceTable=%r, virtualTable present=%s",
        request.field, request.table, request.sourceTable, request.virtualTable is not None,
    )
    if request.virtualTable:
        logger.info(
            "distinct-count: virtual_table: primary=%s, joined_tables=%s, mode=%s",
            request.virtualTable.primary_table,
            [jt.table_name for jt in request.virtualTable.joined_tables],
            request.virtualTable.mode,
        )
    
    service = CardinalityService(connector, conn_details)
    count = service.get_distinct_count(
        field=request.field,
        table=request.table,
        database=request.database,
        regex_pattern=request.regexPattern,
        datetime_part=request.dateTimePart,
        datetime_mode=request.dateTimeMode,
        union_tables=request.unionTables,
        virtual_columns=request.virtualColumns or None,
        virtual_table=request.virtualTable,
        source_table=request.sourceTable,
        filters=request.filters or None,
    )
    
    return CountResponse(count=count)


@router.post("/field-profile", response_model=FieldProfileResponse)
def get_field_profile(
    request: FieldProfileRequest = Body(...),
    connector: BaseConnector = Depends(get_active_connector),
    conn_details: ConnectionDetails = Depends(get_connection_details)
):
    """Statistical profile of a single raw column, for the Quick View panel."""
    service = FieldProfileService(connector, conn_details)
    return service.profile(request)


@router.post("/virtual-column-check", response_model=VirtualColumnCheckResponse)
def check_virtual_column(
    request: VirtualColumnCheckRequest = Body(...),
    connector: BaseConnector = Depends(get_active_connector),
    conn_details: ConnectionDetails = Depends(get_connection_details)
):
    """Tell whether a virtual column can be used and which type it has, without reading any rows."""
    return VirtualColumnCheckService(connector, conn_details).check(request)


@router.post("/query", response_model=QueryResult, response_model_exclude_none=True)
def execute_query(
    query_desc: QueryDescription = Body(...),
    connector: BaseConnector = Depends(get_active_connector),
    conn_details: ConnectionDetails = Depends(get_connection_details)
):
    """Translates a query description, executes it via the current connector, and returns results."""
    service = QueryExecutionService(connector, conn_details)
    return service.execute_json(query_desc)


@router.post("/query-arrow")
def execute_query_arrow(
    query_desc: QueryDescription = Body(...),
    connector: BaseConnector = Depends(get_active_connector),
    conn_details: ConnectionDetails = Depends(get_connection_details)
):
    """
    Translates a query description, executes it via the current connector, 
    and returns results in Apache Arrow IPC streaming format.
    
    This is more efficient for large datasets compared to JSON:
    - ~60-70% smaller payload (binary vs text)
    - Zero-copy parsing possible on client
    - Type fidelity preserved (int64, float64, etc.)
    
    Returns:
        Binary Arrow IPC stream with media type application/vnd.apache.arrow.stream
    """
    service = QueryExecutionService(connector, conn_details)
    
    arrow_table, sql_query, extended_metadata = service.execute_arrow(query_desc)

    # Carry the SQL (for debugging) in the Arrow schema metadata rather than a
    # response header: it travels in the body, so it has no size limit (the
    # Node.js CRA dev-proxy caps total headers at 16 KB).
    arrow_table = arrow_table.replace_schema_metadata({
        **(arrow_table.schema.metadata or {}),
        QUERY_SQL_METADATA_KEY: sql_query.encode('utf-8'),
    })

    # Serialize Arrow table to IPC streaming format
    sink = pa.BufferOutputStream()
    with pa.ipc.new_stream(sink, arrow_table.schema) as writer:
        writer.write_table(arrow_table)
    
    arrow_bytes = sink.getvalue().to_pybytes()
    
    logger.info(f"Returning Arrow IPC response: {len(arrow_bytes)} bytes, {arrow_table.num_rows} rows, {arrow_table.num_columns} columns")
    
    headers = {
        "X-Arrow-Row-Count": str(arrow_table.num_rows),
        "X-Arrow-Column-Count": str(arrow_table.num_columns),
    }

    return Response(
        content=arrow_bytes,
        media_type="application/vnd.apache.arrow.stream",
        headers=headers,
    )

