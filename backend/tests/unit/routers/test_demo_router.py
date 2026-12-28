# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for the sample datasets: catalog, connecting, and the shipped files."""

import asyncio
import json
from types import SimpleNamespace

import pytest

from backend.demo_datasets import BUNDLED_IDS, bundled_configuration, bundled_files
from backend.exceptions import AppException
from backend.models.data_source import VirtualColumnDefinition, VirtualTableDefinition
from backend.models.query import Dimension, QueryDescription
from backend.routers.demo import connect_demo_dataset, list_demo_datasets
from backend.services.connection_service import ConnectionService
from backend.services.query_execution_service import QueryExecutionService
from backend.session_state import ConnectionStateManager


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ("APP_MODE", "DEMO_DATASETS_ENABLED", "DEMO_DATASETS_JSON", "DEMO_CLICKHOUSE_HOST"):
        monkeypatch.delenv(name, raising=False)


def _request(tmp_path):
    state = SimpleNamespace(upload_root_dir=str(tmp_path))
    return SimpleNamespace(app=SimpleNamespace(state=state))


def _connect(dataset_id, tmp_path, manager=None):
    manager = manager or ConnectionStateManager()
    result = asyncio.run(connect_demo_dataset(dataset_id, manager, "session", _request(tmp_path)))
    return result, manager


def test_bundled_samples_are_listed_by_default():
    assert [item["id"] for item in list_demo_datasets()["datasets"]] == list(BUNDLED_IDS)


def test_samples_can_be_turned_off(monkeypatch, tmp_path):
    monkeypatch.setenv("DEMO_DATASETS_ENABLED", "false")

    assert list_demo_datasets() == {"datasets": []}
    with pytest.raises(AppException) as error:
        _connect("penguins", tmp_path)
    assert error.value.status_code == 403


def test_a_bundled_sample_replaces_a_clickhouse_one_with_the_same_id(monkeypatch):
    monkeypatch.setenv("DEMO_DATASETS_JSON", json.dumps([
        {"id": "penguins", "database": "demo_penguins", "table": "penguins"},
        {"id": "large", "database": "db", "table": "events"},
    ]))

    datasets = {item["id"]: item for item in list_demo_datasets()["datasets"]}

    assert datasets["penguins"]["database"] == ""
    assert datasets["large"]["database"] == "db"
    assert len(datasets) == len(BUNDLED_IDS) + 1


def test_unknown_sample_is_not_found(tmp_path):
    with pytest.raises(AppException) as error:
        _connect("../penguins", tmp_path)
    assert error.value.status_code == 404


@pytest.mark.parametrize("dataset_id", BUNDLED_IDS)
def test_connecting_opens_the_shipped_files_and_disconnecting_keeps_them(dataset_id, tmp_path):
    result, manager = _connect(dataset_id, tmp_path)

    tables = [table.name for table in manager.current_connector.list_tables("")]
    assert result["dataset"]["type"] == "csv"
    assert result["dataset"]["table"] in tables

    asyncio.run(ConnectionService(manager, _request(tmp_path)).disconnect("session"))

    assert manager.current_connector is None
    files = bundled_files(dataset_id)
    assert files and all(path.exists() for path in files)


@pytest.mark.parametrize("dataset_id", BUNDLED_IDS)
def test_configuration_fits_the_data(dataset_id, tmp_path):
    """Every field of the sheets is a column, a calculated one, or a synthetic one."""
    result, manager = _connect(dataset_id, tmp_path)
    configuration = bundled_configuration(dataset_id)
    source = configuration["dataSource"]

    assert configuration["connection"] == {"type": "csv", "demo_dataset": dataset_id}
    assert source["selectedTable"] == result["dataset"]["table"]

    connector = manager.current_connector
    known = {column["name"] for column in source.get("virtualColumns", [])}
    for table in connector.list_tables(""):
        for column in connector.list_columns("", table.name):
            known |= {column.name, f"{table.name}.{column.name}"}

    def fields(node):
        if isinstance(node, dict):
            if "columnName" in node and not node.get("isSynthetic"):
                yield node["columnName"]
            for value in node.values():
                yield from fields(value)
        elif isinstance(node, list):
            for value in node:
                yield from fields(value)

    for sheet in configuration["sheets"]:
        used = set(fields(sheet["visualizationState"]))
        assert used, f"{sheet['name']} is empty"
        assert used <= known, f"{sheet['name']}: {used - known}"


@pytest.mark.parametrize("dataset_id", BUNDLED_IDS)
def test_joins_and_calculated_columns_run(dataset_id, tmp_path):
    """One broken expression fails every query of the sample, so run them all."""
    result, manager = _connect(dataset_id, tmp_path)
    source = bundled_configuration(dataset_id)["dataSource"]
    columns = [VirtualColumnDefinition(**column) for column in source.get("virtualColumns", [])]
    joins = source.get("joinedTables", [])
    query = QueryDescription(
        target_table=source["selectedTable"],
        virtual_table=VirtualTableDefinition(
            primary_table=source["selectedTable"], mode="join", joined_tables=joins, union_tables=[]
        ) if joins else None,
        virtual_columns=columns,
        dimensions=[Dimension(field=column.name, flavour="discrete") for column in columns],
    )

    service = QueryExecutionService(manager.current_connector, manager.current_connection_details)
    assert service.execute_json(query).rows
