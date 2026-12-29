import os

import duckdb
import pytest

from backend.connectors.file_handlers.json_source import max_object_bytes, objects_sql

_MB = 1024 * 1024


def _file_of_size(tmp_path, size):
    path = tmp_path / "data.json"
    path.touch()
    os.truncate(path, size)  # sparse: nothing is written to disk
    return str(path)


def test_max_object_bytes_follows_file_size_within_bounds(tmp_path):
    assert max_object_bytes(_file_of_size(tmp_path, 10)) == 16 * _MB
    assert max_object_bytes(_file_of_size(tmp_path, 100 * _MB)) == 101 * _MB
    assert max_object_bytes(_file_of_size(tmp_path, 2048 * _MB)) == 1024 * _MB


@pytest.mark.parametrize("ending", ["", "\n"])
def test_reads_large_newline_delimited_file_with_or_without_final_newline(tmp_path, ending):
    row = '{"a":"' + "x" * 1000 + '"}'
    rows = 17 * _MB // len(row)  # above the 16 MB minimum, so the file size sets the limit
    path = tmp_path / "data.ndjson"
    path.write_text("\n".join([row] * rows) + ending)

    sql = f"SELECT count(*) FROM {objects_sql(str(path), 'newline_delimited')}"
    assert duckdb.connect().execute(sql).fetchone() == (rows,)
