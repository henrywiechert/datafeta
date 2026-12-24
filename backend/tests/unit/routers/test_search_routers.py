# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Kaggle and HuggingFace discovery calls blocking HTTP clients.

FastAPI runs a plain ``def`` endpoint in its thread pool and an ``async def``
endpoint on the event loop. A blocking client inside ``async def`` stalls every
other request for as long as the search takes, so these endpoints and the
service methods behind them must stay synchronous.
"""

import inspect
import threading

import pytest

from backend.routers import huggingface, kaggle
from backend.services.huggingface_search_service import HuggingFaceSearchService
from backend.services.kaggle_search_service import KaggleSearchService


@pytest.mark.parametrize("function", [
    kaggle.search_kaggle_datasets,
    kaggle.list_kaggle_dataset_files,
    huggingface.search_huggingface_datasets,
    huggingface.list_huggingface_dataset_splits,
    KaggleSearchService.search_datasets,
    KaggleSearchService.list_dataset_files,
    HuggingFaceSearchService.search_datasets,
    HuggingFaceSearchService.list_dataset_splits,
])
def test_discovery_is_synchronous(function):
    assert not inspect.iscoroutinefunction(function)


def test_search_endpoint_runs_off_the_event_loop(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    seen = {}

    def fake_search(self, **_kwargs):
        seen["thread"] = threading.current_thread()
        return {"datasets": []}

    monkeypatch.setattr(KaggleSearchService, "search_datasets", fake_search)
    app = FastAPI()
    app.include_router(kaggle.router)

    with TestClient(app) as client:
        # TestClient runs the application's event loop in a thread of its own;
        # the endpoint must run in yet another one (the worker pool).
        loop_thread = client.portal.call(threading.current_thread)
        response = client.post("/search", json={"username": "u", "api_key": "k", "search_query": "x"})

    assert response.status_code == 200
    assert seen["thread"] is not loop_thread
