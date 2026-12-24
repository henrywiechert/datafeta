# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Error responses carry a stable code next to the detail text.

The relationships router used to turn every error into a 503 data source
error, so bad input and a missing table looked like an unreachable source.
"""

from unittest.mock import Mock

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from backend.dependencies import get_active_connector, get_connection_details
from backend.exceptions import (
    AppException,
    AuthenticationError,
    DataSourceConnectionError,
    FileProcessingError,
    InvalidInputError,
    QueryExecutionError,
    QueryGenerationError,
    ResourceNotFoundError,
    error_payload,
)
from backend.models.data_source import ConnectionDetails
from backend.routers import relationships


@pytest.mark.parametrize("exc, status_code, code", [
    (AppException("boom"), 500, "internal_error"),
    (InvalidInputError("bad"), 400, "invalid_input"),
    (AuthenticationError(), 401, "authentication_required"),
    (ResourceNotFoundError("Table", "orders"), 404, "not_found"),
    (DataSourceConnectionError("down"), 503, "data_source_error"),
    (QueryGenerationError("bad field"), 400, "query_generation_error"),
    (QueryExecutionError("failed"), 500, "query_execution_error"),
    (FileProcessingError("unreadable"), 500, "file_processing_error"),
])
def test_every_error_kind_has_a_stable_code(exc, status_code, code):
    assert exc.status_code == status_code
    assert error_payload(exc) == {"detail": exc.detail, "code": code}


def make_client(connector) -> TestClient:
    """The relationships router with the application's AppException handler."""
    app = FastAPI()
    app.include_router(relationships.router)

    @app.exception_handler(AppException)
    async def app_exception_handler(request: Request, exc: AppException):
        return JSONResponse(status_code=exc.status_code, content=error_payload(exc))

    app.dependency_overrides[get_active_connector] = lambda: connector
    app.dependency_overrides[get_connection_details] = lambda: ConnectionDetails(type='csv')
    return TestClient(app)


class TestRelationshipsRouterErrors:
    def test_application_error_keeps_its_status_and_code(self):
        connector = Mock()
        connector.detect_foreign_keys.side_effect = ResourceNotFoundError("Database", "sales")

        response = make_client(connector).get("/table-relationships", params={"database": "sales"})

        assert response.status_code == 404
        assert response.json() == {"detail": "Database 'sales' not found.", "code": "not_found"}

    def test_unexpected_error_is_still_a_data_source_error(self):
        connector = Mock()
        connector.detect_foreign_keys.side_effect = RuntimeError("socket closed")

        response = make_client(connector).get("/table-relationships", params={"database": "sales"})

        assert response.status_code == 503
        body = response.json()
        assert body["code"] == "data_source_error"
        assert "Failed to detect table relationships" in body["detail"]
