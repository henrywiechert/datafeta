# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for ClickHouse connector metadata preview helpers."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch

import pytest
from clickhouse_connect.driver.exceptions import ProgrammingError

from backend.connectors.clickhouse_connector import ClickHouseConnector
from backend.exceptions import InvalidInputError


class TestClickHouseConnectorPatternPreview:
    def test_preview_table_references_supports_regex_mode(self):
        connector = ClickHouseConnector()
        connector.client = Mock()
        connector.client.query.return_value.result_rows = [
            ('db_a', 'orders'),
            ('db_a', 'orders_daily'),
            ('db_b', 'orders'),
        ]

        matches, truncated = connector.preview_table_references(
            database_pattern='db_[ab]',
            table_pattern='orders.*',
            pattern_mode='regex',
            max_databases=10,
            max_total_matches=10,
            max_tables_per_database=10,
        )

        assert matches == [
            {'database': 'db_a', 'tables': ['orders', 'orders_daily']},
            {'database': 'db_b', 'tables': ['orders']},
        ]
        assert truncated is False

    def test_preview_table_references_supports_wildcard_mode(self):
        connector = ClickHouseConnector()

        regex = connector._normalize_pattern('sales_*', 'wildcard', 'database')

        assert regex == '^sales_.*$'

    def test_preview_table_references_wraps_plain_wildcard_input_as_substring(self):
        connector = ClickHouseConnector()

        regex = connector._normalize_pattern('sales', 'wildcard', 'database')

        assert regex == '^.*sales.*$'

    def test_preview_table_references_wraps_plain_regex_input_as_substring(self):
        connector = ClickHouseConnector()

        regex = connector._normalize_pattern('sales', 'regex', 'database')

        assert regex == '.*sales.*'

    def test_preview_table_references_rejects_invalid_regex(self):
        connector = ClickHouseConnector()

        with pytest.raises(InvalidInputError, match='Invalid database pattern'):
            connector.preview_table_references(
                database_pattern='[',
                table_pattern='orders',
                pattern_mode='regex',
                max_databases=10,
                max_total_matches=10,
                max_tables_per_database=10,
            )

    def test_preview_table_references_truncates_per_database_and_total_matches(self):
        connector = ClickHouseConnector()
        connector.client = Mock()
        connector.client.query.return_value.result_rows = [
            ('db_a', 'orders_1'),
            ('db_a', 'orders_2'),
            ('db_a', 'orders_3'),
            ('db_b', 'orders_4'),
            ('db_c', 'orders_5'),
        ]

        matches, truncated = connector.preview_table_references(
            database_pattern='db_.*',
            table_pattern='orders_.*',
            pattern_mode='regex',
            max_databases=2,
            max_total_matches=3,
            max_tables_per_database=2,
        )

        assert matches == [
            {'database': 'db_a', 'tables': ['orders_1', 'orders_2']},
            {'database': 'db_b', 'tables': ['orders_4']},
        ]
        assert truncated is True


class TestClickHouseConnectorFetchDataDatetimes:
    def test_fetch_data_normalizes_timezone_aware_datetimes_to_utc(self):
        cet = timezone(timedelta(hours=1))
        connector = ClickHouseConnector()
        connector.client = Mock()
        result = connector.client.query.return_value
        result.columns = None
        result.column_names = ['min_date', 'naive']
        result.result_rows = [
            (
                datetime(2025, 11, 12, 15, 53, 49, 227000, tzinfo=cet),
                datetime(2025, 11, 12, 14, 53, 49, 227000),
            )
        ]

        _, rows = connector.fetch_data('SELECT 1')

        assert rows[0]['min_date'] == '2025-11-12T14:53:49.227000+00:00'
        assert rows[0]['naive'] == '2025-11-12T14:53:49.227000'

class TestClickHouseConnectorSessionSettings:
    """Unmatched JOIN rows must be NULL, also when the user may not change settings."""

    @staticmethod
    def _connect(client, details):
        connector = ClickHouseConnector()
        with patch(
            'backend.connectors.clickhouse_connector.clickhouse_connect.get_client',
            return_value=client,
        ):
            connector.connect(details)
        return connector

    @staticmethod
    def _client(listed=('join_use_nulls', 'cast_keep_nullable')):
        client = Mock()
        client.server_settings = {name: SimpleNamespace(value='0', readonly=0) for name in listed}
        return client

    @pytest.mark.parametrize('details', [
        {'host': 'localhost'},
        {'connection_string': 'clickhouse://localhost:8123/default'},
    ])
    def test_connect_applies_the_settings(self, details):
        client = self._client()

        self._connect(client, details)

        applied = dict(call.args for call in client.set_client_setting.call_args_list)
        assert applied == {'join_use_nulls': 1, 'cast_keep_nullable': 1}

    def test_connect_works_for_a_read_only_user(self):
        client = self._client()
        client.set_client_setting.side_effect = ProgrammingError('Setting is readonly')

        connector = self._connect(client, {'host': 'localhost'})

        assert connector.client is client

    def test_connect_skips_settings_the_server_does_not_list(self):
        client = self._client(listed=())

        self._connect(client, {'host': 'localhost'})

        client.set_client_setting.assert_not_called()
