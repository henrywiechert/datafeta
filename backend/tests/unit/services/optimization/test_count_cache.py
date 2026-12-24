# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""A cached row count belongs to the connector it was counted on."""

import gc
import weakref

from backend.dialects import DuckDbDialect
from backend.models.query import Dimension, QueryDescription
from backend.services.optimization.config import OptimizerConfig
from backend.services.optimization.count_cache import clear_count_cache
from backend.services.optimization.table_size_detector import SmallTableDetector


class CountingConnector:
    """Stands in for a session's connector: answers COUNT(*) and counts the questions."""

    sql_dialect = DuckDbDialect()

    def __init__(self, row_count: int):
        self.row_count = row_count
        self.count_queries = 0

    def fetch_data(self, query: str):
        self.count_queries += 1
        return [{"name": "row_count"}], [{"row_count": self.row_count}]


QUERY = QueryDescription(target_table="data", dimensions=[Dimension(field="a", flavour="continuous")])


def _skips_optimizations(connector) -> bool:
    override = SmallTableDetector(config=OptimizerConfig(), connector=connector).check(QUERY)
    return bool(override and override.skip_all_optimizations)


def test_same_table_name_in_two_sessions_keeps_separate_counts():
    small = CountingConnector(row_count=10)
    large = CountingConnector(row_count=10_000_000)

    assert _skips_optimizations(small) is True
    # Used to read the other session's count of 10 and switch every optimization off.
    assert _skips_optimizations(large) is False


def test_count_is_cached_per_connector():
    connector = CountingConnector(row_count=10)

    _skips_optimizations(connector)
    _skips_optimizations(connector)

    assert connector.count_queries == 1


def test_count_is_taken_again_after_the_data_changed():
    connector = CountingConnector(row_count=10)
    assert _skips_optimizations(connector) is True

    connector.row_count = 10_000_000  # files were added
    clear_count_cache(connector)

    assert _skips_optimizations(connector) is False
    assert connector.count_queries == 2


def test_cache_does_not_keep_its_connector_alive():
    connector = CountingConnector(row_count=10)
    _skips_optimizations(connector)
    alive = weakref.ref(connector)

    del connector
    gc.collect()

    assert alive() is None
