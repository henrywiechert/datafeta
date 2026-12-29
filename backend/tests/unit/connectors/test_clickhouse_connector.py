# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for ClickHouse connector metadata preview helpers."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock, call, patch

import pyarrow as pa
import pytest
from clickhouse_connect.driver.exceptions import DatabaseError

from backend.connectors.clickhouse_connector import ClickHouseConnector
from backend.exceptions import InvalidInputError, QueryExecutionError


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

class TestClickHouseConnectorJoinSettings:
    """Unmatched JOIN rows must be NULL, but views with a JOIN of their own must keep working."""

    JOIN_SETTINGS = {'join_use_nulls': 1, 'cast_keep_nullable': 1}
    JOIN_QUERY = 'SELECT CAST(`b`.`x` AS Float64) FROM `a` LEFT JOIN `b` ON `a`.`id`=`b`.`id`'
    VIEW_ERROR = DatabaseError(
        'Code: 80. DB::Exception: Query from view d.v returned Nullable column having '
        'not Nullable type in structure. (INCORRECT_QUERY)'
    )

    @staticmethod
    def _connect(details=None, listed=('join_use_nulls', 'cast_keep_nullable'), readonly=0):
        client = Mock()
        client.server_settings = {
            name: SimpleNamespace(value='0', readonly=readonly) for name in listed
        }
        client.query.return_value = SimpleNamespace(column_names=['x'], result_rows=[(1,)])
        client.query_arrow.return_value = pa.table({'x': [1]})
        connector = ClickHouseConnector()
        with patch(
            'backend.connectors.clickhouse_connector.clickhouse_connect.get_client',
            return_value=client,
        ):
            connector.connect(details or {'host': 'localhost'})
        client.query.reset_mock()
        return connector, client

    @pytest.mark.parametrize('details', [
        {'host': 'localhost'},
        {'connection_string': 'clickhouse://localhost:8123/default'},
    ])
    def test_outer_joins_get_the_settings(self, details):
        connector, client = self._connect(details)

        connector.fetch_data(self.JOIN_QUERY)
        connector.fetch_data_arrow(self.JOIN_QUERY)

        client.query.assert_called_once_with(self.JOIN_QUERY, settings=self.JOIN_SETTINGS)
        client.query_arrow.assert_called_once_with(self.JOIN_QUERY, settings=self.JOIN_SETTINGS)

    @pytest.mark.parametrize('query', [
        'SELECT DISTINCT `utc` FROM `d`.`view_with_join`',
        'SELECT * FROM `a` INNER JOIN `b` ON `a`.`id`=`b`.`id`',
        'SELECT * FROM (SELECT 1) AS s CROSS JOIN (SELECT 2) AS t',
    ])
    def test_other_queries_do_not(self, query):
        connector, client = self._connect()

        connector.fetch_data(query)
        connector.fetch_data_arrow(query)

        client.query.assert_called_once_with(query)
        client.query_arrow.assert_called_once_with(query)
        client.set_client_setting.assert_not_called()

    @pytest.mark.parametrize('column', [
        '`b`.`x`',
        # As written for the measures of a UNION.
        'CAST(CAST(`b`.`x` AS Nullable(Date)) AS Nullable(Float64))',
    ])
    def test_the_cast_setting_is_sent_only_if_a_cast_needs_it(self, column):
        """It breaks views that cast a Nullable column."""
        connector, client = self._connect()
        query = f'SELECT {column} FROM `a` LEFT JOIN `b` ON `a`.`id`=`b`.`id`'

        connector.fetch_data_arrow(query)

        client.query_arrow.assert_called_once_with(query, settings={'join_use_nulls': 1})

    def test_a_view_that_fails_with_the_settings_is_read_with_fewer(self):
        connector, client = self._connect()
        client.query_arrow.side_effect = [
            self.VIEW_ERROR,
            DatabaseError('Code: 349. (CANNOT_INSERT_NULL_IN_ORDINARY_COLUMN)'),
            pa.table({'x': [1]}),
        ]

        table = connector.fetch_data_arrow(self.JOIN_QUERY)

        assert table.num_rows == 1
        assert client.query_arrow.call_args_list == [
            call(self.JOIN_QUERY, settings=self.JOIN_SETTINGS),
            call(self.JOIN_QUERY, settings={'join_use_nulls': 1}),
            call(self.JOIN_QUERY),
        ]

    def test_other_errors_are_not_retried(self):
        connector, client = self._connect()
        client.query_arrow.side_effect = DatabaseError('Code: 47. (UNKNOWN_IDENTIFIER)')

        with pytest.raises(QueryExecutionError):
            connector.fetch_data_arrow(self.JOIN_QUERY)

        client.query_arrow.assert_called_once()

    @pytest.mark.parametrize('limits', [{'readonly': 1}, {'listed': ()}])
    def test_settings_the_user_cannot_change_are_not_sent(self, limits):
        connector, client = self._connect(**limits)

        connector.fetch_data(self.JOIN_QUERY)

        client.query.assert_called_once_with(self.JOIN_QUERY)
