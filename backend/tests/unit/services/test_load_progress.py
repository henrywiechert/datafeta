# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Tests for the file-loading progress that GET /connect/progress serves while a request runs."""

import asyncio
import io
import json
from types import SimpleNamespace

from fastapi import UploadFile

from backend.connectors.file_handlers import CsvFileHandler
from backend.routers.connection import get_load_progress
from backend.services.connection_service import ConnectionService
from backend.session_state import ConnectionStateManager
from backend.utils.load_progress import LoadProgress

CSV_DETAILS = json.dumps({"type": "csv"})


def _make_service(tmp_path):
    request = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(upload_root_dir=str(tmp_path / "uploads")))
    )
    return ConnectionService(state_manager=ConnectionStateManager(), request=request)


def _csv_upload(filename, payload=b"id\n1\n"):
    return UploadFile(filename=filename, file=io.BytesIO(payload), headers={"content-type": "text/csv"})


def _record_progress_during_open(monkeypatch, service):
    """Snapshot what a poller would see each time a CSV handler opens a file."""
    seen = []
    original_open = CsvFileHandler.open

    def open_and_record(handler, path, parts=None, display_name=None, report=None):
        opened = original_open(handler, path, parts, display_name, report)
        seen.append(service.state_manager.load_progress.snapshot())
        return opened

    monkeypatch.setattr(CsvFileHandler, "open", open_and_record)
    return seen


class TestLoadProgress:
    def test_start_file_resets_step(self):
        progress = LoadProgress()
        progress.report("Saving upload", 50)
        progress.start_file("b.csv", 2, 3)

        assert progress.snapshot() == {
            "file": "b.csv", "file_index": 2, "file_count": 3, "message": "Reading file", "percent": None,
        }

    def test_report_keeps_file_and_rounds_percent(self):
        progress = LoadProgress()
        progress.start_file("a.csv")
        progress.report("Converting for fast queries", 12.345)

        snapshot = progress.snapshot()
        assert (snapshot["file"], snapshot["message"], snapshot["percent"]) == ("a.csv", "Converting for fast queries", 12.3)


class TestProgressEndpoint:
    def test_idle_session_has_no_progress(self):
        assert asyncio.run(get_load_progress(ConnectionStateManager())) == {"progress": None}

    def test_returns_snapshot_while_loading(self):
        state_manager = ConnectionStateManager()
        state_manager.load_progress = LoadProgress()
        state_manager.load_progress.report("Unpacking")

        assert asyncio.run(get_load_progress(state_manager))["progress"]["message"] == "Unpacking"


class TestServiceReportsProgress:
    def test_connect_reports_each_file_and_clears_afterwards(self, tmp_path, monkeypatch):
        service = _make_service(tmp_path)
        seen = _record_progress_during_open(monkeypatch, service)

        with service.tracking_load_progress():
            asyncio.run(service.connect_multipart(
                CSV_DETAILS, [_csv_upload("a.csv"), _csv_upload("b.csv")], "s1"
            ))

        assert [(s["file"], s["file_index"], s["file_count"]) for s in seen] == [("a.csv", 1, 2), ("b.csv", 2, 2)]
        assert seen[0]["message"] == "Converting for fast queries"
        assert service.state_manager.load_progress is None
        assert service.state_manager.current_connector.load_progress is None

    def test_add_files_reports_each_file(self, tmp_path, monkeypatch):
        service = _make_service(tmp_path)
        asyncio.run(service.connect_multipart(CSV_DETAILS, [_csv_upload("base.csv")], "s1"))
        seen = _record_progress_during_open(monkeypatch, service)

        with service.tracking_load_progress():
            asyncio.run(service.add_files([_csv_upload("c.csv"), _csv_upload("d.csv")], "s1"))

        assert [(s["file"], s["file_index"], s["file_count"]) for s in seen] == [("c.csv", 1, 2), ("d.csv", 2, 2)]
        assert service.state_manager.load_progress is None
