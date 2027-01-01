# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Checks of virtual columns before they are saved, on real files."""

import pytest

from backend.connectors.file_connector import FileConnector
from backend.models.data_source import (
    ConnectionDetails,
    TableJoinDefinition,
    UnionTableDefinition,
    VirtualColumnDefinition,
    VirtualTableDefinition,
)
from backend.models.query import Dimension, QueryDescription, VirtualColumnCheckRequest
from backend.services.query_execution_service import QueryExecutionService
from backend.services.virtual_column_check_service import VirtualColumnCheckService, _readable

DETAILS = ConnectionDetails(type='csv')
JOIN = VirtualTableDefinition(
    primary_table='a',
    joined_tables=[TableJoinDefinition(table_name='c', on_conditions=['a.id = c.id'])],
)
UNION = VirtualTableDefinition(
    primary_table='a', mode='union', union_tables=[UnionTableDefinition(table_name='b')],
)


@pytest.fixture(scope='module')
def connector(tmp_path_factory):
    folder = tmp_path_factory.mktemp('files')
    contents = {
        'a': 'id,Bill length (mm),my-col,name,day\n1,40.5,1,Ann_Lee,2024-01-02\n2,50.5,3,Bob_Ray,2024-02-02\n',
        'b': 'id,name\n3,Cat_Kim\n',
        'c': 'id,City name\n1,Bonn\n2,Kiel\n',
    }
    files = []
    for name, text in contents.items():
        (folder / f'{name}.csv').write_text(text)
        files.append({'file_path': str(folder / f'{name}.csv'), 'original_filename': f'{name}.csv'})
    connector = FileConnector()
    connector.connect({'file_paths': files})
    yield connector
    connector.disconnect()


def _check(connector, expression, virtual_table=None, **column):
    return VirtualColumnCheckService(connector, DETAILS).check(VirtualColumnCheckRequest(
        virtualColumn=VirtualColumnDefinition(name='v', expression=expression, **column),
        table='a',
        virtualTable=virtual_table,
    ))


@pytest.mark.parametrize('expression, virtual_table, expected', [
    ('"Bill length (mm)" * 2', None, 'DOUBLE'),
    ('"my-col" + 1', None, 'BIGINT'),
    ("name || '!'", None, 'VARCHAR'),
    ('day', None, 'DATE'),
    ('"c.City name"', JOIN, 'VARCHAR'),
    ('a.id * c.id', JOIN, 'BIGINT'),
    ('"Bill length (mm)" * 2', UNION, 'DOUBLE'),
])
def test_type(connector, expression, virtual_table, expected):
    result = _check(connector, expression, virtual_table)
    assert (result.type, result.error) == (expected, None)


def test_chosen_type_is_cast(connector):
    assert _check(connector, 'id', output_type='text').type == 'VARCHAR'


@pytest.mark.parametrize('expression, virtual_table, message', [
    ('id +', None, 'The expression ends too early.'),
    ('nope * 2', None, 'There is no column named nope.'),
    ('nope * 2', UNION, 'There is no column named nope.'),
    ('c.nope', JOIN, 'There is no column named c.nope.'),
    ('"Bil length (mm)" * 2', None, 'There is no column named Bil length (mm).'),
    ('ROUND(name, 2)', None, 'No function matches'),
])
def test_error(connector, expression, virtual_table, message):
    result = _check(connector, expression, virtual_table)
    assert result.type is None
    assert result.error.startswith(message)
    assert '\n' not in result.error


@pytest.mark.parametrize('expression, expected', [
    # Table b has no such column, so only the rows of table a have a value.
    ('"Bill length (mm)" * 2', [81.0, 101.0]),
    ('"my-col" + 1', [2, 4]),
    ('SPLIT(name, "_", 1)', ['Ann', 'Bob', 'Cat']),
])
def test_quoted_names_in_a_union(connector, expression, expected):
    result = QueryExecutionService(connector, DETAILS).execute_json(QueryDescription(
        target_table='a',
        dimensions=[Dimension(field='v', flavour='discrete')],
        virtual_columns=[VirtualColumnDefinition(name='v', expression=expression)],
        virtual_table=UNION,
    ))
    assert sorted(row['v'] for row in result.rows) == expected


@pytest.mark.parametrize('message, expected', [
    ('Query execution error: HTTPDriver returned code 400\n Code: 43. DB::Exception: Illegal types Int32 and String '
     'of arguments of function plus: In scope SELECT id + name FROM t. (ILLEGAL) (version 26.1)',
     'Illegal types Int32 and String of arguments of function plus'),
    ('Query execution error: connection reset', 'Query execution error: connection reset'),
])
def test_readable(message, expected):
    assert _readable(message) == expected
