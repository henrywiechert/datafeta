# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Sample datasets shipped with the app: one folder each (see README.md)."""

import json
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT = Path(__file__).parent

# Display order on the start page.
BUNDLED_IDS = ("penguins", "flights", "earthquakes")


def bundled_datasets() -> List[Dict[str, Any]]:
    """The catalog entries of the bundled samples."""
    return [
        {"id": dataset_id, "database": "", **_read_json(dataset_id, "dataset.json")}
        for dataset_id in BUNDLED_IDS
    ]


def bundled_files(dataset_id: str) -> Optional[List[Path]]:
    """The data files of a bundled sample; None when the id is not one."""
    if dataset_id not in BUNDLED_IDS:
        return None
    return sorted((ROOT / dataset_id).glob("*.parquet"))


def bundled_configuration(dataset_id: str) -> Dict[str, Any]:
    """The saved configuration (sheets) a bundled sample opens with."""
    return _read_json(dataset_id, "config.json")


def _read_json(dataset_id: str, name: str) -> Dict[str, Any]:
    return json.loads((ROOT / dataset_id / name).read_text(encoding="utf-8"))
