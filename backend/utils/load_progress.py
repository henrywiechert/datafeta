# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Progress of a file-loading request (stage, connect, add files) for the UI to poll."""
from typing import Any, Dict, Optional


class LoadProgress:
    """What a file-loading request is doing right now, read by GET /connect/progress.

    Updated from the request's worker threads while another request reads it:
    every update swaps in a new snapshot dict, so a reader never sees half of one.
    """

    def __init__(self) -> None:
        self._snapshot: Dict[str, Any] = {
            "file": None,
            "file_index": None,
            "file_count": None,
            "message": "Starting",
            "percent": None,
        }

    def start_file(self, name: str, index: Optional[int] = None, count: Optional[int] = None) -> None:
        """Switch to the next file; ``index`` counts from 1 among ``count`` files."""
        self._snapshot = {
            "file": name,
            "file_index": index,
            "file_count": count,
            "message": "Reading file",
            "percent": None,
        }

    def report(self, message: str, percent: Optional[float] = None) -> None:
        """Set the current step; ``percent`` (0-100) when it is measurable, else None."""
        self._snapshot = {
            **self._snapshot,
            "message": message,
            "percent": None if percent is None else round(percent, 1),
        }

    def snapshot(self) -> Dict[str, Any]:
        return self._snapshot
