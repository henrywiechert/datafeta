import os

from backend.connectors.file_handlers.json_source import max_object_bytes

_MB = 1024 * 1024


def _file_of_size(tmp_path, size):
    path = tmp_path / "data.json"
    path.touch()
    os.truncate(path, size)  # sparse: nothing is written to disk
    return str(path)


def test_max_object_bytes_follows_file_size_within_bounds(tmp_path):
    assert max_object_bytes(_file_of_size(tmp_path, 10)) == 16 * _MB
    assert max_object_bytes(_file_of_size(tmp_path, 100 * _MB)) == 100 * _MB
    assert max_object_bytes(_file_of_size(tmp_path, 2048 * _MB)) == 1024 * _MB
