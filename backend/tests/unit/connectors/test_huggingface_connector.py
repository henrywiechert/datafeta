# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Queries of one HuggingFace connection arrive from several threads at once."""

import threading
from concurrent.futures import ThreadPoolExecutor

import duckdb
import pytest

from backend.connectors.huggingface_connector import HuggingFaceConnector, HuggingFaceTable


@pytest.fixture
def connector(monkeypatch):
    """A connected connector whose DuckDB holds a local table instead of a download."""
    hf = HuggingFaceConnector()
    hf._tables = {"train": object.__new__(HuggingFaceTable)}
    builds = []

    def build_local_con():
        builds.append(threading.get_ident())
        con = duckdb.connect()
        con.execute("CREATE TABLE train AS SELECT range AS n FROM range(20000)")
        return con

    monkeypatch.setattr(hf, "_build_duckdb_con", build_local_con)
    hf.builds = builds
    yield hf
    hf.disconnect()


def test_concurrent_queries_each_get_their_own_result(connector):
    # On one shared connection object a query could return another query's
    # rows, or fail, because DuckDB connections are not thread-safe.
    def run(i: int):
        table = connector.fetch_data_arrow(f"SELECT {i} AS tag, count(*) AS rows FROM train WHERE n >= {i}")
        return i, table.column("tag")[0].as_py(), table.column("rows")[0].as_py()

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(run, range(320)))

    assert [(i, tag, rows) for i, tag, rows in results if tag != i or rows != 20000 - i] == []


def test_concurrent_first_queries_build_the_connection_once(connector):
    barrier = threading.Barrier(8)

    def run(_):
        barrier.wait()
        return connector.fetch_data("SELECT count(*) AS rows FROM train")[1][0]["rows"]

    with ThreadPoolExecutor(max_workers=8) as pool:
        counts = list(pool.map(run, range(8)))

    assert counts == [20000] * 8
    assert len(connector.builds) == 1
