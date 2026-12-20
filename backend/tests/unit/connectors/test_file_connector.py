# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for FileConnector with multi-file and parquet support."""

import os
import pytest
import tempfile
import pyarrow as pa
import pyarrow.parquet as pq

from backend.connectors.file_connector import FileConnector, FileInfo
from backend.connectors.file_handlers import ParquetFileHandler
from backend.exceptions import DataSourceConnectionError, InvalidInputError


class TestFileConnectorInit:
    """Tests for FileConnector initialization."""

    def test_init_creates_empty_file_list(self):
        """Test that FileConnector initializes with empty file list."""
        connector = FileConnector()
        assert connector._files == []


class TestSanitizeTableName:
    """Tests for table name sanitization."""

    def test_sanitize_removes_extension(self):
        """Test that file extension is removed."""
        connector = FileConnector()
        assert connector._sanitize_table_name("data.csv") == "data"
        assert connector._sanitize_table_name("data.parquet") == "data"

    def test_sanitize_handles_spaces(self):
        """Test that spaces are replaced with underscores."""
        connector = FileConnector()
        assert connector._sanitize_table_name("my data file.csv") == "my_data_file"

    def test_sanitize_handles_special_chars(self):
        """Test that special characters are replaced."""
        connector = FileConnector()
        assert connector._sanitize_table_name("data-2024@v1.csv") == "data_2024_v1"

    def test_sanitize_handles_leading_numbers(self):
        """Test that leading numbers get prefix."""
        connector = FileConnector()
        assert connector._sanitize_table_name("2024_data.csv") == "table_2024_data"

    def test_sanitize_empty_name(self):
        """Test that names that sanitize to empty get default value."""
        connector = FileConnector()
        # A name made of only special characters reduces to empty after sanitization
        assert connector._sanitize_table_name("---.csv") == "uploaded_file"


class TestCsvConnect:
    """Tests for CSV file connection."""

    def test_connect_single_csv_file(self, tmp_path):
        """Test connecting to a single CSV file."""
        # Create a temp CSV file
        csv_path = tmp_path / "test.csv"
        csv_path.write_text("col1,col2\n1,2\n3,4")

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(csv_path),
            "original_filename": "test.csv",
        })

        assert len(connector._files) == 1
        # Converted once to Parquet next to the upload; queries read that
        assert connector._files[0].file_path == str(tmp_path / "test__csv.parquet")
        assert connector._files[0].generated
        assert connector._files[0].table_name == "test"
        assert connector.fetch_data('SELECT * FROM "test"')[1] == [{"col1": 1, "col2": 2}, {"col1": 3, "col2": 4}]

    def test_connect_with_csv_config(self, tmp_path):
        """Test that CSV config is applied."""
        csv_path = tmp_path / "test.csv"
        csv_path.write_text("col1;col2\n1,5;2,5")

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(csv_path),
            "original_filename": "test.csv",
            "csv_delimiter": ";",
            "csv_decimal_separator": ",",
        })

        assert connector.fetch_data('SELECT * FROM "test"')[1] == [{"col1": 1.5, "col2": 2.5}]

    @pytest.mark.parametrize("trim_numeric_whitespace", [False, True])
    def test_header_containing_double_quote(self, tmp_path, trim_numeric_whitespace):
        """Header names are data; a literal double quote must not break the view SQL."""
        csv_path = tmp_path / "test.csv"
        csv_path.write_text('id,"say ""hi""",n\n1,a,2 \n')

        connector = FileConnector()
        connector.connect({
            "file_path": str(csv_path),
            "original_filename": "test.csv",
            "csv_trim_numeric_whitespace": trim_numeric_whitespace,
        })

        _, rows = connector.fetch_data('SELECT * FROM "test"')
        assert rows[0]['say "hi"'] == "a"


class TestParquetConnect:
    """Tests for Parquet file connection."""

    def test_connect_single_parquet_file(self, tmp_path):
        """Test connecting to a single Parquet file."""
        # Create a temp Parquet file
        parquet_path = tmp_path / "test.parquet"
        table = pa.table({"col1": [1, 2, 3], "col2": ["a", "b", "c"]})
        pq.write_table(table, parquet_path)

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(parquet_path),
            "original_filename": "test.parquet",
        })

        assert len(connector._files) == 1
        assert connector._files[0].handler.file_type == "parquet"
        assert connector._files[0].table_name == "test"

    def test_parquet_uses_parquet_handler(self, tmp_path):
        """Test that Parquet files use ParquetFileHandler."""
        parquet_path = tmp_path / "test.parquet"
        table = pa.table({"col1": [1, 2]})
        pq.write_table(table, parquet_path)

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(parquet_path),
            "original_filename": "test.parquet",
        })

        assert isinstance(connector._files[0].handler, ParquetFileHandler)


class TestMultiFileConnect:
    """Tests for multi-file connection."""

    def test_connect_multiple_csv_files(self, tmp_path):
        """Test connecting to multiple CSV files."""
        # Create temp CSV files
        csv1 = tmp_path / "data1.csv"
        csv2 = tmp_path / "data2.csv"
        csv1.write_text("col1,col2\n1,2")
        csv2.write_text("col1,col2\n3,4")

        connector = FileConnector()
        
        connector.connect({
            "file_paths": [
                {"file_path": str(csv1), "original_filename": "data1.csv"},
                {"file_path": str(csv2), "original_filename": "data2.csv"},
            ]
        })

        assert len(connector._files) == 2
        table_names = [f.table_name for f in connector._files]
        assert "data1" in table_names
        assert "data2" in table_names

    def test_connect_mixed_csv_parquet(self, tmp_path):
        """Test connecting to mixed CSV and Parquet files."""
        csv_path = tmp_path / "data.csv"
        csv_path.write_text("col1,col2\n1,2")
        
        parquet_path = tmp_path / "data.parquet"
        table = pa.table({"col1": [1, 2]})
        pq.write_table(table, parquet_path)

        connector = FileConnector()
        
        connector.connect({
            "file_paths": [
                {"file_path": str(csv_path), "original_filename": "data.csv"},
                {"file_path": str(parquet_path), "original_filename": "data.parquet"},
            ]
        })

        assert len(connector._files) == 2
        # The CSV is read from its derived Parquet, the Parquet upload directly
        assert [f.generated for f in connector._files] == [True, False]

    def test_connect_unique_table_names(self, tmp_path):
        """Test that duplicate filenames get unique table names."""
        csv1 = tmp_path / "subdir1" / "data.csv"
        csv2 = tmp_path / "subdir2" / "data.csv"
        csv1.parent.mkdir()
        csv2.parent.mkdir()
        csv1.write_text("col1,col2\n1,2")
        csv2.write_text("col1,col2\n3,4")

        connector = FileConnector()
        
        connector.connect({
            "file_paths": [
                {"file_path": str(csv1), "original_filename": "data.csv"},
                {"file_path": str(csv2), "original_filename": "data.csv"},
            ]
        })

        assert len(connector._files) == 2
        table_names = [f.table_name for f in connector._files]
        # Second file should have suffix
        assert "data" in table_names
        assert "data_2" in table_names


class TestListTables:
    """Tests for listing tables."""

    def test_list_tables_returns_all_files(self, tmp_path):
        """Test that list_tables returns all uploaded files."""
        csv1 = tmp_path / "table1.csv"
        csv2 = tmp_path / "table2.csv"
        csv1.write_text("col1\n1")
        csv2.write_text("col1\n2")

        connector = FileConnector()
        
        connector.connect({
            "file_paths": [
                {"file_path": str(csv1), "original_filename": "table1.csv"},
                {"file_path": str(csv2), "original_filename": "table2.csv"},
            ]
        })

        tables = connector.list_tables()
        assert len(tables) == 2
        table_names = [t.name for t in tables]
        assert "table1" in table_names
        assert "table2" in table_names


class TestListColumns:
    """Tests for listing columns."""

    def test_list_columns_csv(self, tmp_path):
        """Test listing columns from CSV file."""
        csv_path = tmp_path / "test.csv"
        csv_path.write_text("name,age,active\nAlice,30,true")

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(csv_path),
            "original_filename": "test.csv",
        })

        columns = connector.list_columns(table="test")
        col_names = [c.name for c in columns]
        assert "name" in col_names
        assert "age" in col_names
        assert "active" in col_names

    def test_list_columns_parquet(self, tmp_path):
        """Test listing columns from Parquet file."""
        parquet_path = tmp_path / "test.parquet"
        table = pa.table({
            "name": ["Alice", "Bob"],
            "score": [95.5, 87.3],
            "active": [True, False],
        })
        pq.write_table(table, parquet_path)

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(parquet_path),
            "original_filename": "test.parquet",
        })

        columns = connector.list_columns(table="test")
        col_names = [c.name for c in columns]
        assert "name" in col_names
        assert "score" in col_names
        assert "active" in col_names

    def test_list_columns_keeps_trailing_whitespace_float_as_varchar_by_default(self, tmp_path):
        """Trailing-whitespace numeric repair is opt-in because it scans VARCHAR
        columns and can change numeric-looking identifiers."""
        csv_path = tmp_path / "test.csv"
        csv_path.write_text("value\n123.5 \n124.5 \n125.0 \n")

        connector = FileConnector()

        connector.connect({
            "file_path": str(csv_path),
            "original_filename": "test.csv",
        })

        columns = connector.list_columns(table="test")
        assert columns[0].data_type == "VARCHAR"

    def test_list_columns_infers_float_with_trailing_whitespace_when_enabled(self, tmp_path):
        """DuckDB's CSV sniffer misses DOUBLE when values have trailing whitespace
        (e.g. "123.5 "); when enabled, the connector should infer DOUBLE."""
        csv_path = tmp_path / "test.csv"
        csv_path.write_text("value\n123.5 \n124.5 \n125.0 \n")

        connector = FileConnector()

        connector.connect({
            "file_path": str(csv_path),
            "original_filename": "test.csv",
            "csv_trim_numeric_whitespace": True,
        })

        columns = connector.list_columns(table="test")
        assert columns[0].data_type == "DOUBLE"

        _, rows = connector.fetch_data('SELECT * FROM "test"')
        assert [row["value"] for row in rows] == [123.5, 124.5, 125.0]

    def test_list_columns_keeps_genuinely_mixed_column_as_varchar(self, tmp_path):
        """A column with real non-numeric values must stay VARCHAR, not be
        force-cast just because some rows also have trailing whitespace."""
        csv_path = tmp_path / "test.csv"
        csv_path.write_text("value\n123.5 \nnotanumber \n")

        connector = FileConnector()

        connector.connect({
            "file_path": str(csv_path),
            "original_filename": "test.csv",
            "csv_trim_numeric_whitespace": True,
        })

        columns = connector.list_columns(table="test")
        assert columns[0].data_type == "VARCHAR"

        _, rows = connector.fetch_data('SELECT * FROM "test"')
        assert [row["value"] for row in rows] == [123.5, "notanumber "]

    def test_list_columns_unknown_table_raises(self, tmp_path):
        """Test that listing columns for unknown table raises error."""
        csv_path = tmp_path / "test.csv"
        csv_path.write_text("col1\n1")

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(csv_path),
            "original_filename": "test.csv",
        })

        with pytest.raises(InvalidInputError):
            connector.list_columns(table="nonexistent")


class TestFetchData:
    """Tests for fetching data."""

    def test_fetch_data_csv(self, tmp_path):
        """Test fetching data from CSV file."""
        csv_path = tmp_path / "test.csv"
        csv_path.write_text("id,value\n1,100\n2,200")

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(csv_path),
            "original_filename": "test.csv",
        })

        columns, rows = connector.fetch_data('SELECT * FROM "test"')
        assert len(rows) == 2
        assert rows[0]["id"] == 1
        assert rows[0]["value"] == 100

    def test_fetch_data_parquet(self, tmp_path):
        """Test fetching data from Parquet file."""
        parquet_path = tmp_path / "test.parquet"
        table = pa.table({"id": [1, 2], "value": [100, 200]})
        pq.write_table(table, parquet_path)

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(parquet_path),
            "original_filename": "test.parquet",
        })

        columns, rows = connector.fetch_data('SELECT * FROM "test"')
        assert len(rows) == 2
        assert rows[0]["id"] == 1
        assert rows[0]["value"] == 100

    def test_fetch_data_with_filter(self, tmp_path):
        """Test fetching data with WHERE clause."""
        parquet_path = tmp_path / "test.parquet"
        table = pa.table({"id": [1, 2, 3], "value": [100, 200, 300]})
        pq.write_table(table, parquet_path)

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(parquet_path),
            "original_filename": "test.parquet",
        })

        columns, rows = connector.fetch_data('SELECT * FROM "test" WHERE value > 150')
        assert len(rows) == 2
        assert all(row["value"] > 150 for row in rows)

    def test_fetch_data_cross_table_query(self, tmp_path):
        """Test that queries can reference multiple tables."""
        csv1 = tmp_path / "users.csv"
        csv2 = tmp_path / "orders.csv"
        csv1.write_text("user_id,name\n1,Alice\n2,Bob")
        csv2.write_text("order_id,user_id,amount\n100,1,50\n101,2,75")

        connector = FileConnector()
        
        connector.connect({
            "file_paths": [
                {"file_path": str(csv1), "original_filename": "users.csv"},
                {"file_path": str(csv2), "original_filename": "orders.csv"},
            ]
        })

        # Query joining both tables
        query = '''
            SELECT u.name, o.amount 
            FROM "users" u 
            JOIN "orders" o ON u.user_id = o.user_id
        '''
        columns, rows = connector.fetch_data(query)
        assert len(rows) == 2


class TestFetchDataArrow:
    """Tests for Arrow table fetching."""

    def test_fetch_data_arrow_returns_arrow_table(self, tmp_path):
        """Test that fetch_data_arrow returns PyArrow Table."""
        parquet_path = tmp_path / "test.parquet"
        table = pa.table({"id": [1, 2], "value": [100, 200]})
        pq.write_table(table, parquet_path)

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(parquet_path),
            "original_filename": "test.parquet",
        })

        result = connector.fetch_data_arrow('SELECT * FROM "test"')
        assert isinstance(result, pa.Table)
        assert result.num_rows == 2
        assert result.num_columns == 2


class TestDisconnect:
    """Tests for disconnect behavior."""

    def test_disconnect_clears_files(self, tmp_path):
        """Test that disconnect clears the file list."""
        csv_path = tmp_path / "test.csv"
        csv_path.write_text("col1\n1")

        connector = FileConnector()
        
        connector.connect({
            "file_path": str(csv_path),
            "original_filename": "test.csv",
        })
        
        assert len(connector._files) == 1
        
        connector.disconnect()
        
        assert len(connector._files) == 0


class TestErrorHandling:
    """Tests for error handling."""

    def test_connect_missing_file_raises(self):
        """Test that connecting to non-existent file raises error."""
        connector = FileConnector()
        
        with pytest.raises(DataSourceConnectionError):
            connector.connect({
                "file_path": "/nonexistent/path/data.csv",
                "original_filename": "data.csv",
            })

    def test_connect_unsupported_extension_raises(self, tmp_path):
        """Test that unsupported file extensions raise error."""
        txt_path = tmp_path / "data.txt"
        txt_path.write_text("plain text content")

        connector = FileConnector()

        with pytest.raises(InvalidInputError, match="Unsupported file type"):
            connector.connect({
                "file_path": str(txt_path),
                "original_filename": "data.txt",
            })

    def test_fetch_data_no_files_raises(self):
        """Test that fetching data without files raises error."""
        connector = FileConnector()

        with pytest.raises(DataSourceConnectionError):
            connector.fetch_data('SELECT * FROM "test"')


class TestJsonFlattenPreservesRows:
    """JSON/JSONL flattening must not drop rows whose list columns are empty.

    Regression: ``UNNEST([])`` produces zero rows, so putting UNNEST() of a list
    column in the SELECT list silently deleted every record whose lists were all
    empty (and duplicated multi-element records). Empty lists must instead be
    preserved as a single NULL-valued row.
    """

    def _connect(self, tmp_path, lines):
        jsonl_path = tmp_path / "cores.jsonl"
        jsonl_path.write_text("\n".join(lines) + "\n")
        connector = FileConnector()
        connector.connect({
            "file_path": str(jsonl_path),
            "original_filename": "cores.jsonl",
        })
        return connector

    def test_empty_scalar_list_rows_are_preserved(self, tmp_path):
        """Rows with an empty scalar list survive; multi-element rows still expand."""
        lines = [
            '{"id": 1, "tags": ["x"]}',
            '{"id": 2, "tags": []}',
            '{"id": 3, "tags": ["y", "z"]}',
        ]
        connector = self._connect(tmp_path, lines)

        _, rows = connector.fetch_data('SELECT * FROM "cores"')
        # id=1 → 1 row, id=2 (empty list) → 1 preserved row, id=3 → 2 rows.
        assert len(rows) == 4
        ids = sorted(r["id"] for r in rows)
        assert ids == [1, 2, 2, 3] or ids == [1, 2, 3, 3]  # id=2 present, no drop
        assert 2 in ids

        # Every distinct id is preserved (no data loss).
        _, count_rows = connector.fetch_data(
            'SELECT count(DISTINCT "id") AS n FROM "cores"'
        )
        assert int(count_rows[0]["n"]) == 3

    def test_all_empty_lists_row_survives_with_null_index(self, tmp_path):
        """A record whose list columns are all empty must not vanish, and its
        __index must be NULL (not a spurious 1)."""
        lines = [
            '{"id": 1, "frames": [{"fn": "a", "ln": 10}, {"fn": "b", "ln": 20}], "tags": ["t"]}',
            '{"id": 2, "frames": [], "tags": []}',
            '{"id": 3, "frames": [{"fn": "c", "ln": 30}], "tags": ["u", "v"]}',
        ]
        connector = self._connect(tmp_path, lines)

        # id=2 (all lists empty) must be present exactly once with NULL fields.
        _, rows = connector.fetch_data(
            'SELECT "id", "frames__index", "frames__fn", "tags" '
            'FROM "cores" WHERE "id" = 2'
        )
        assert len(rows) == 1
        assert rows[0]["frames__index"] is None
        assert rows[0]["frames__fn"] is None
        assert rows[0]["tags"] is None

        # No records lost overall.
        _, count_rows = connector.fetch_data(
            'SELECT count(DISTINCT "id") AS n FROM "cores"'
        )
        assert int(count_rows[0]["n"]) == 3

    def test_list_of_struct_fields_expand(self, tmp_path):
        """LIST-of-STRUCT still expands into col__field columns (long + wide)."""
        lines = [
            '{"id": 1, "frames": [{"fn": "a", "ln": 10}, {"fn": "b", "ln": 20}]}',
            '{"id": 2, "frames": []}',
        ]
        connector = self._connect(tmp_path, lines)

        columns = connector.list_columns(table="cores")
        col_names = {c.name for c in columns}
        assert {"frames__index", "frames__fn", "frames__ln"} <= col_names

        _, rows = connector.fetch_data(
            'SELECT "frames__fn", "frames__ln" FROM "cores" '
            'WHERE "id" = 1 ORDER BY "frames__index"'
        )
        assert [(r["frames__fn"], r["frames__ln"]) for r in rows] == [("a", 10), ("b", 20)]


class TestJsonUnusualKeys:
    """JSON keys are data (file paths, names) and may be anything a JSON string can be.

    Regression: a gitstats report failed to load because DuckDB struct field names
    are case-insensitive ("onlineConfig/x.hpp" vs "onlineconfig/x.hpp"), a key
    contained a double quote ('nokia.com"'), and a key was empty (files without
    an extension).
    """

    def _connect(self, tmp_path, records):
        import json

        path = tmp_path / "keys.jsonl"
        path.write_text("\n".join(json.dumps(r) for r in records) + "\n")
        connector = FileConnector()
        connector.connect({"file_path": str(path), "original_filename": "keys.jsonl"})
        return connector

    def test_case_colliding_keys_load_as_map(self, tmp_path):
        """Keys differing only in case become a MAP keeping both values; other
        small structs stay expanded into columns."""
        connector = self._connect(tmp_path, [
            {"id": 1, "files": {"Foo.h": 1, "foo.h": 2, "bar.h": 3}, "pt": {"x": 1.5, "y": 2.5}},
            {"id": 2, "files": {"bar.h": 5}, "pt": {"x": 1.0, "y": 2.0}},
        ])

        types = {c.name: c.data_type for c in connector.list_columns(table="keys")}
        assert types["files"].startswith("MAP(")
        assert {"pt__x", "pt__y"} <= types.keys()

        _, rows = connector.fetch_data(
            '''SELECT "files"['Foo.h'] AS upper, "files"['foo.h'] AS lower FROM "keys" WHERE "id" = 1'''
        )
        assert rows == [{"upper": 1, "lower": 2}]

    def test_case_colliding_keys_with_mixed_value_types_are_rejected(self, tmp_path):
        """No MAP can hold BIGINT and VARCHAR values: fail with a clear 4xx error."""
        with pytest.raises(InvalidInputError, match="differ only in letter case"):
            self._connect(tmp_path, [{"id": 1, "x": {"Foo": 1, "foo": "text"}}])

    def test_keys_containing_double_quotes_expand(self, tmp_path):
        connector = self._connect(tmp_path, [{"id": 1, "domains": {"nokia.com": 1, 'nokia.com"': 2}}])

        _, rows = connector.fetch_data('SELECT * FROM "keys"')
        assert rows[0]["domains__nokia.com"] == 1
        assert rows[0]['domains__nokia.com"'] == 2

    def test_struct_with_empty_key_is_kept_whole(self, tmp_path):
        """DuckDB cannot extract an empty-named field, so the struct stays one
        column instead of failing the whole upload; its data is preserved."""
        connector = self._connect(tmp_path, [
            {"id": 1, "ext": {"md": 1, "": 2}, "frames": [{"fn": "a", "": 3}]},
        ])

        _, rows = connector.fetch_data('SELECT "ext", "frames" FROM "keys"')
        assert rows == [{"ext": {"md": 1, "": 2}, "frames": {"fn": "a", "": 3}}]


class TestJsonDocuments:
    """A single JSON object with several collections loads one table per section.

    Regression: a git statistics report (two top-level arrays plus large maps)
    was flattened as one record, zipping the arrays and repeating every map on
    each row - 3.5 billion values, 32 GB of memory, then a crash.
    """

    def _write(self, tmp_path, doc, name="doc.json"):
        import json

        path = tmp_path / name
        path.write_text(json.dumps(doc))
        return str(path)

    def _connect(self, path, parts=None):
        connector = FileConnector()
        connector.connect({"file_paths": [{
            "file_path": path, "original_filename": os.path.basename(path), "parts": parts,
        }]})
        return connector

    def _parts(self, path):
        from backend.connectors.file_handlers import handler_for

        parts = handler_for(path).list_parts(path)
        return None if parts is None else [(p.name, p.selectable) for p in parts]

    def test_wrapper_with_one_array_stays_one_table(self, tmp_path):
        """Chrome Trace Format: small metadata repeats on every event row (documented)."""
        path = self._write(tmp_path, {
            "traceEvents": [{"name": "a", "ts": 1}, {"name": "b", "ts": 2}],
            "displayTimeUnit": "ns",
            "otherData": {"version": "v8"},
        }, "trace.json")
        assert self._parts(path) is None

        _, rows = self._connect(path).fetch_data(
            'SELECT "traceEvents__name", "displayTimeUnit", "otherData__version" FROM "trace" '
            'ORDER BY "traceEvents__index"'
        )
        assert rows == [
            {"traceEvents__name": "a", "displayTimeUnit": "ns", "otherData__version": "v8"},
            {"traceEvents__name": "b", "displayTimeUnit": "ns", "otherData__version": "v8"},
        ]

    def test_sections_become_tables(self, tmp_path):
        path = self._write(tmp_path, {
            "project": "rt",
            "total": 2,
            "authors": ["ada", "bob"],
            "tags": [{"name": "v1", "commits": 3}, {"name": "v2", "commits": 5}],
            "churn": {"a.h": 1, "A.h": 2},
            "extensions": {"md": {"files": 1, "lines": 9}, "": {"files": 2, "lines": 4}},
        })
        assert self._parts(path) == [
            ("summary", True), ("authors", True), ("tags", True), ("churn", True), ("extensions", True),
        ]

        connector = self._connect(path)
        assert [t.name for t in connector.list_tables()] == ["summary", "authors", "tags", "churn", "extensions"]

        def rows(table):
            return connector.fetch_data(f'SELECT * EXCLUDE ("_source_file") FROM "{table}"')[1]

        assert rows("summary") == [{"project": "rt", "total": 2}]
        assert rows("authors") == [{"index": 1, "value": "ada"}, {"index": 2, "value": "bob"}]
        assert rows("tags") == [{"index": 1, "name": "v1", "commits": 3}, {"index": 2, "name": "v2", "commits": 5}]
        # Keys are data: case-different and empty keys are separate rows.
        assert rows("churn") == [{"key": "a.h", "value": 1}, {"key": "A.h", "value": 2}]
        assert rows("extensions") == [{"key": "md", "files": 1, "lines": 9}, {"key": "", "files": 2, "lines": 4}]

    def test_map_values_explode_into_long_format(self, tmp_path):
        """author -> file -> count becomes (key, key_2, value) rows; an author
        without files keeps a row."""
        files = {f"src/f{i}.cpp": i for i in range(250)}  # enough keys to be a MAP
        path = self._write(tmp_path, {
            "author_files": {"ada": files, "bob": {"src/f1.cpp": 7}, "eve": {}},
            "head_files": ["src/f1.cpp"],
            "authors": ["ada"],
        })

        connector = self._connect(path, parts=["author_files"])
        _, rows = connector.fetch_data(
            '''SELECT "key", "key_2", "value" FROM "author_files"
               WHERE "key" <> 'ada' OR "key_2" = 'src/f3.cpp' ORDER BY "key"'''
        )
        assert rows == [
            {"key": "ada", "key_2": "src/f3.cpp", "value": 3},
            {"key": "bob", "key_2": "src/f1.cpp", "value": 7},
            {"key": "eve", "key_2": None, "value": None},
        ]

    def test_large_object_beside_one_array_is_a_document(self, tmp_path):
        """Big non-array content would repeat on every array row: split instead."""
        path = self._write(tmp_path, {
            "items": [1, 2, 3],
            "index": {f"key{i:05d}": i for i in range(10000)},
        })
        assert self._parts(path) == [("items", True), ("index", True)]

    def test_empty_sections_are_listed_but_not_selectable(self, tmp_path):
        path = self._write(tmp_path, {"a": [1, 2], "b": [], "c": {}})
        assert self._parts(path) == [("a", True), ("b", False), ("c", False)]

        # The only loadable section: the table is named after the file.
        connector = self._connect(path)
        assert [t.name for t in connector.list_tables()] == ["doc"]
        with pytest.raises(InvalidInputError, match="not found or not loadable"):
            self._connect(path, parts=["b"])

    def test_summary_name_avoids_a_section_called_summary(self, tmp_path):
        path = self._write(tmp_path, {"version": 1, "summary": [1], "rows": [2]})
        assert self._parts(path) == [("summary_1", True), ("summary", True), ("rows", True)]

    def test_records_files_have_no_sections(self, tmp_path):
        assert self._parts(self._write(tmp_path, [{"a": [1]}, {"a": [2]}])) is None
        ndjson = tmp_path / "rows.json"
        ndjson.write_text('{"a": [1], "b": [2]}\n{"a": [3], "b": [4]}\n')
        assert self._parts(str(ndjson)) is None


def _write_workbook(path, sheets, hidden=()):
    """Write an .xlsx with {sheet_name: [rows]}; names in hidden are hidden sheets."""
    import openpyxl

    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for sheet_name, rows in sheets.items():
        ws = wb.create_sheet(sheet_name)
        for row in rows:
            ws.append(row)
        if sheet_name in hidden:
            ws.sheet_state = "hidden"
    wb.save(path)
    return str(path)


class TestFileConnectorWorkbooks:
    """Workbooks become one Parquet-backed table per selected sheet."""

    SHEETS = {
        "Alpha": [["id", "name"], [1, "ada"], [2, "bob"]],
        "Beta Sheet": [["code"], [10], ["X"]],
    }

    def _connect(self, tmp_path, sheets=None, details=None, filename="Sales Book.xlsx"):
        path = _write_workbook(tmp_path / "upload1234.xlsx", sheets or self.SHEETS)
        connector = FileConnector()
        file_entry = {"file_path": path, "original_filename": filename}
        connector.connect({"file_paths": [file_entry], **(details or {})})
        return connector, path

    def test_one_table_per_sheet(self, tmp_path):
        connector, _ = self._connect(tmp_path)

        assert [t.name for t in connector.list_tables()] == ["alpha", "beta_sheet"]
        _, rows = connector.fetch_data('SELECT * FROM "alpha" ORDER BY id')
        assert rows == [
            {"id": 1, "name": "ada", "_source_file": "Sales Book.xlsx"},
            {"id": 2, "name": "bob", "_source_file": "Sales Book.xlsx"},
        ]
        columns = connector.list_columns(None, "beta_sheet")
        assert [(c.name, c.data_type) for c in columns] == [("code", "VARCHAR"), ("_source_file", "VARCHAR")]

    def test_csv_timestamp_format_parses_text_dates(self, tmp_path):
        sheets = {"Data": [["start"], ["10/04/2026 22:00"], ["10/06/2026 20:45"]]}
        connector, _ = self._connect(
            tmp_path, sheets=sheets, details={"csv_timestamp_format": "%m/%d/%Y %H:%M"}
        )

        [column] = connector.list_columns(None, "sales_book")
        assert (column.data_type, column.is_datetime) == ("TIMESTAMP", True)

    def test_single_loadable_sheet_named_after_file(self, tmp_path):
        path = _write_workbook(
            tmp_path / "upload.xlsx",
            {"Data": [["a"], [1]], "Lookup": [["b"], [2]]},
            hidden={"Lookup"},
        )
        connector = FileConnector()
        connector.connect({"file_paths": [{"file_path": path, "original_filename": "report.xlsx"}]})

        assert [t.name for t in connector.list_tables()] == ["report"]

    def test_saved_file_parts_applied_by_filename(self, tmp_path):
        connector, _ = self._connect(tmp_path, details={"file_parts": {"Sales Book.xlsx": ["Beta Sheet"]}})
        assert [t.name for t in connector.list_tables()] == ["beta_sheet"]

    def test_per_file_sheets_override_saved_selection(self, tmp_path):
        path = _write_workbook(tmp_path / "upload.xlsx", self.SHEETS)
        connector = FileConnector()
        connector.connect({
            "file_paths": [{"file_path": path, "original_filename": "b.xlsx", "parts": ["Alpha"]}],
            "file_parts": {"b.xlsx": ["Beta Sheet"]},
        })
        assert [t.name for t in connector.list_tables()] == ["alpha"]

    def test_missing_saved_sheet_raises_and_cleans_up(self, tmp_path):
        with pytest.raises(InvalidInputError, match="'Gone'.*Available sheets: Alpha, Beta Sheet"):
            self._connect(tmp_path, details={"file_parts": {"Sales Book.xlsx": ["Alpha", "Gone"]}})
        assert not list(tmp_path.glob("*.parquet"))

    def test_empty_sheet_skipped(self, tmp_path):
        connector, _ = self._connect(tmp_path, sheets={"Data": [["a"], [1]], "Blank": []})

        assert [t.name for t in connector.list_tables()] == ["data"]
        assert connector.take_skipped_parts() == ["Sales Book.xlsx: Blank"]

    def test_workbook_without_visible_sheets_raises(self, tmp_path):
        import openpyxl

        wb = openpyxl.Workbook()
        wb.active.append(["a"])
        wb.active.sheet_state = "hidden"
        wb.create_chartsheet("Chart")  # openpyxl refuses to hide the only visible sheet
        path = str(tmp_path / "upload.xlsx")
        wb.save(path)
        connector = FileConnector()
        with pytest.raises(InvalidInputError, match="no visible worksheets"):
            connector.connect({"file_paths": [{"file_path": path, "original_filename": "h.xlsx"}]})

    def test_all_selected_sheets_empty_raises(self, tmp_path):
        with pytest.raises(InvalidInputError, match="contain no data"):
            self._connect(tmp_path, sheets={"Blank": [], "Other": []})

    def test_disconnect_deletes_derived_sheet_parquet(self, tmp_path):
        connector, path = self._connect(tmp_path)
        assert len(list(tmp_path.glob("*.parquet"))) == 2

        connector.disconnect()

        assert not list(tmp_path.glob("*.parquet"))
        assert os.path.exists(path)  # the upload itself belongs to the session

    def test_disconnect_deletes_flattened_json_parquet(self, tmp_path):
        json_path = tmp_path / "events.json"
        json_path.write_text('[{"id": 1}, {"id": 2}]')
        connector = FileConnector()
        connector.connect({"file_path": str(json_path), "original_filename": "events.json"})
        assert [p.name for p in tmp_path.glob("*.parquet")] == ["events__flat.parquet"]

        connector.disconnect()

        assert not list(tmp_path.glob("*.parquet"))
        assert json_path.exists()

    def test_add_workbook_returns_all_table_names(self, tmp_path):
        csv_path = tmp_path / "base.csv"
        csv_path.write_text("id\n1\n")
        connector = FileConnector()
        connector.connect({"file_path": str(csv_path), "original_filename": "base.csv"})
        path = _write_workbook(tmp_path / "upload.xlsx", self.SHEETS)

        added = connector.add_file(path, "extra.xlsx", {}, ["Alpha", "Beta Sheet"])

        assert added == ["alpha", "beta_sheet"]
        assert [t.name for t in connector.list_tables()] == ["base", "alpha", "beta_sheet"]

    def test_failed_add_leaves_no_tables_or_files(self, tmp_path):
        csv_path = tmp_path / "base.csv"
        csv_path.write_text("id\n1\n")
        connector = FileConnector()
        connector.connect({"file_path": str(csv_path), "original_filename": "base.csv"})
        path = _write_workbook(tmp_path / "upload.xlsx", self.SHEETS)

        with pytest.raises(InvalidInputError):
            connector.add_file(path, "extra.xlsx", {}, ["Alpha", "Missing"])

        assert [t.name for t in connector.list_tables()] == ["base"]
        assert [p.name for p in tmp_path.glob("*.parquet")] == ["base__csv.parquet"]

    def test_remove_uploads_keeps_data_of_other_uploads(self, tmp_path):
        connector, _ = self._connect(tmp_path)
        other = _write_workbook(tmp_path / "upload5678.xlsx", self.SHEETS)
        connector.add_file(other, "Other Book.xlsx", {}, ["Alpha"])
        assert len(list(tmp_path.glob("*.parquet"))) == 3

        connector.remove_uploads([other])

        assert [t.name for t in connector.list_tables()] == ["alpha", "beta_sheet"]
        assert connector.fetch_data('SELECT DISTINCT "_source_file" FROM "alpha"')[1] == [
            {"_source_file": "Sales Book.xlsx"},
        ]
        assert len(list(tmp_path.glob("*.parquet"))) == 2

    def test_sheet_name_with_dot_keeps_full_name(self, tmp_path):
        connector, _ = self._connect(tmp_path, sheets={"v1.2": [["a"], [1]], "Other": [["b"], [2]]})
        assert [t.name for t in connector.list_tables()] == ["v1_2", "other"]


class TestStackedParts:
    """Tables of multi-part files are named after the part; the same part of
    several files stacks into one table, its rows tagged with _source_file."""

    @staticmethod
    def _jsonl(tmp_path, name, records):
        import json

        path = tmp_path / f"upload_{name}"
        path.write_text("\n".join(json.dumps(r) for r in records) + "\n")
        return {"file_path": str(path), "original_filename": name}

    @staticmethod
    def _trace(run):
        records = [{"record": "session", "region": run, "pid": 1}]
        records += [{"record": "interval", "interval": i, "lost": i * 10 + len(run)} for i in range(1, 6)]
        records += [{"record": "mark", "interval": 2, "name": f"{run}-m"}]
        return records

    def _connect(self, tmp_path, *files):
        connector = FileConnector()
        connector.connect({"file_paths": [
            {**self._jsonl(tmp_path, name, records), "parts": ["session", "interval", "mark"]}
            for name, records in files
        ]})
        return connector

    def test_same_parts_of_several_files_stack(self, tmp_path):
        connector = self._connect(tmp_path, ("run1.jsonl", self._trace("a")), ("run2.jsonl", self._trace("bb")))

        assert [t.name for t in connector.list_tables()] == ["session", "interval", "mark"]
        assert connector.fetch_data(
            'SELECT "_source_file", count(*) AS n FROM "interval" GROUP BY 1 ORDER BY 1'
        )[1] == [{"_source_file": "run1.jsonl", "n": 5}, {"_source_file": "run2.jsonl", "n": 5}]
        assert connector.source_columns("interval") == ["_source_file"]

    def test_single_table_files_keep_their_name_and_columns(self, tmp_path):
        csv_path = tmp_path / "upload.csv"
        csv_path.write_text("id\n1\n")
        connector = FileConnector()
        connector.connect({"file_path": str(csv_path), "original_filename": "data.csv"})

        assert [t.name for t in connector.list_tables()] == ["data"]
        assert [c.name for c in connector.list_columns(table="data")] == ["id"]
        assert connector.source_columns("data") == []

    def test_joins_stay_within_one_file(self, tmp_path):
        from backend.models.data_source import ForeignKeyRelationship
        from backend.models.query import Dimension, Measure, QueryDescription
        from backend.services.query_service import QueryService
        from backend.services.table_merge_service import TableMergeService

        connector = self._connect(tmp_path, ("run1.jsonl", self._trace("a")), ("run2.jsonl", self._trace("bb")))
        relationship = ForeignKeyRelationship(
            from_table="mark", from_columns=["interval"], to_table="interval", to_columns=["interval"],
            relationship_type="many_to_one",
        )
        merged = TableMergeService(connector).get_merged_columns_with_virtual(
            "csv", "mark", joined_tables=["interval"], custom_relationships=[relationship]
        )
        [join] = merged.virtual_table.joined_tables
        assert join.on_conditions == [
            "mark.interval = interval.interval", "mark._source_file = interval._source_file",
        ]
        assert join.dedup_key_columns == ["interval", "_source_file"]

        sql, _ = QueryService().translate_to_sql(
            QueryDescription(
                target_table="mark",
                dimensions=[Dimension(field="mark.name", flavour="discrete")],
                measures=[Measure(field="interval.lost", aggregation="sum", alias="lost")],
                virtual_table=merged.virtual_table,
            ),
            "mark", "duckdb", with_sampling=False, with_optimization=False,
        )
        _, rows = connector.fetch_data(f"SELECT * FROM ({sql}) ORDER BY 1")
        assert rows == [{"mark.name": "a-m", "lost": 21}, {"mark.name": "bb-m", "lost": 22}]

    def test_key_uniqueness_is_checked_per_file(self, tmp_path):
        from backend.services.cardinality_service import CardinalityService
        from backend.models.data_source import ConnectionDetails

        connector = self._connect(tmp_path, ("run1.jsonl", self._trace("a")), ("run2.jsonl", self._trace("bb")))
        result = CardinalityService(connector, ConnectionDetails(type="csv")).check_composite_key_uniqueness(
            "interval", ["interval"]
        )
        assert result["is_unique"] is True

    def test_saved_parts_apply_to_files_under_other_names(self, tmp_path):
        """A saved view reused with other files: same tables, whatever the file names."""
        connector = FileConnector()
        connector.connect({
            "file_paths": [
                self._jsonl(tmp_path, "new1.jsonl", self._trace("a")),
                self._jsonl(tmp_path, "new2.jsonl", self._trace("bb")),
            ],
            "file_parts": {"old.jsonl": ["interval", "mark", "gone"]},
        })
        assert [t.name for t in connector.list_tables()] == ["interval", "mark"]
        assert connector.fetch_data('SELECT DISTINCT "_source_file" FROM "mark" ORDER BY 1')[1] == [
            {"_source_file": "new1.jsonl"}, {"_source_file": "new2.jsonl"},
        ]

    def test_same_filename_twice_is_numbered(self, tmp_path):
        connector = FileConnector()
        connector.connect({"file_paths": [
            {**self._jsonl(tmp_path, "run.jsonl", self._trace("a")), "parts": ["interval", "mark"]},
            {
                "file_path": self._jsonl(tmp_path, "copy.jsonl", self._trace("a"))["file_path"],
                "original_filename": "run.jsonl", "parts": ["interval", "mark"],
            },
        ]})
        assert connector.fetch_data('SELECT DISTINCT "_source_file" FROM "mark" ORDER BY 1')[1] == [
            {"_source_file": "run.jsonl"}, {"_source_file": "run.jsonl (2)"},
        ]

    def test_parts_with_different_columns_do_not_stack(self, tmp_path):
        """Two workbooks with an unrelated "Sheet1" each."""
        a = _write_workbook(tmp_path / "a.xlsx", {"Sheet1": [["x", "y"], [1, 2]], "Notes": [["text"], ["n"]]})
        b = _write_workbook(tmp_path / "b.xlsx", {"Sheet1": [["p", "q"], [3, 4]], "Notes": [["text"], ["m"]]})
        connector = FileConnector()
        connector.connect({"file_paths": [
            {"file_path": a, "original_filename": "a.xlsx"}, {"file_path": b, "original_filename": "b.xlsx"},
        ]})

        assert [t.name for t in connector.list_tables()] == ["sheet1", "notes", "sheet1_2"]

    def test_nested_columns_of_different_types_do_not_stack(self, tmp_path):
        # A struct with an empty key stays one nested column (it cannot be flattened).
        first = [{"type": "a", "k": 1, "v": {"": 1, "x": 2}, "w": 1}, {"type": "b", "z": 1}] * 2
        second = [{"type": "a", "k": 2, "v": 5, "w": 2}, {"type": "b", "z": 2}] * 2
        connector = FileConnector()
        connector.connect({"file_paths": [
            {**self._jsonl(tmp_path, "one.jsonl", first), "parts": ["a", "b"]},
            {**self._jsonl(tmp_path, "two.jsonl", second), "parts": ["a", "b"]},
        ]})

        assert [t.name for t in connector.list_tables()] == ["a", "b", "a_2"]

    def test_parts_named_like_tables_join_by_naming_convention(self, tmp_path):
        path = _write_workbook(tmp_path / "upload.xlsx", {
            "Customers": [["id", "name"], [1, "ada"]],
            "Orders": [["id", "customer_id"], [10, 1]],
        })
        connector = FileConnector()
        connector.connect({"file_paths": [{"file_path": path, "original_filename": "shop.xlsx"}]})

        assert [
            (r.from_table, r.from_columns, r.to_table, r.to_columns) for r in connector.detect_foreign_keys()
        ] == [("orders", ["customer_id"], "customers", ["id"])]


class TestJsonRecordTypes:
    """Records interleaving kinds of different shape load one table per record type."""

    TRACE = [
        {"record": "session", "region": "/trace", "pid": 7},
        {"record": "interval", "interval": 1, "startNs": 100, "lost": 0},
        {"record": "o'clock", "interval": 1, "atNs": 150, "name": "m1"},
        {"record": "interval", "interval": 2, "startNs": 200, "lost": 3},
        {"note": "no record field"},
        {"record": "interval", "interval": 3, "startNs": 300, "lost": 0},
    ] + [{"record": "interval", "interval": i, "startNs": i * 100, "lost": 0} for i in range(4, 8)]

    @staticmethod
    def _write(tmp_path, records, name="trace.jsonl"):
        import json

        path = tmp_path / name
        if name.endswith(".json"):
            path.write_text(json.dumps(records))
        else:
            path.write_text("\n".join(json.dumps(r) for r in records) + "\n")
        return str(path)

    @staticmethod
    def _parts(path):
        from backend.connectors.file_handlers import handler_for

        parts = handler_for(path).list_parts(path)
        return None if parts is None else [p.name for p in parts]

    @staticmethod
    def _connect(path, parts=None, details=None):
        connector = FileConnector()
        connector.connect({
            "file_paths": [{"file_path": path, "original_filename": os.path.basename(path), "parts": parts}],
            **(details or {}),
        })
        return connector

    def test_record_types_become_tables(self, tmp_path):
        path = self._write(tmp_path, self.TRACE)
        # In order of first appearance; records without a type value come last.
        assert self._parts(path) == ["session", "interval", "o'clock", "other"]

        connector = self._connect(path, parts=["session", "interval", "o'clock", "other"])
        assert [t.name for t in connector.list_tables()] == ["session", "interval", "o_clock", "other"]
        assert [c.name for c in connector.list_columns(table="interval")] == [
            "record", "interval", "startNs", "lost", "_source_file",
        ]
        assert connector.fetch_data('SELECT "interval", "lost" FROM "interval" ORDER BY "interval" LIMIT 3')[1] == [
            {"interval": 1, "lost": 0}, {"interval": 2, "lost": 3}, {"interval": 3, "lost": 0},
        ]
        assert connector.fetch_data('SELECT * FROM "o_clock"')[1] == [
            {"record": "o'clock", "interval": 1, "atNs": 150, "name": "m1", "_source_file": "trace.jsonl"},
        ]
        assert connector.fetch_data('SELECT * EXCLUDE ("_source_file") FROM "other"')[1] == [
            {"note": "no record field"},
        ]

    def test_selected_record_types_only(self, tmp_path):
        connector = self._connect(self._write(tmp_path, self.TRACE), parts=["interval"])
        assert [t.name for t in connector.list_tables()] == ["interval"]

    def test_without_parts_the_file_stays_one_table(self, tmp_path):
        """Workspaces saved before record types were split restore the single table."""
        connector = self._connect(self._write(tmp_path, self.TRACE))
        assert [t.name for t in connector.list_tables()] == ["trace"]
        assert connector.fetch_data('SELECT count(*) AS n FROM "trace"')[1] == [{"n": 10}]

    def test_saved_record_types_restore_split(self, tmp_path):
        connector = self._connect(
            self._write(tmp_path, self.TRACE),
            details={"file_parts": {"trace.jsonl": ["session", "interval"]}},
        )
        assert [t.name for t in connector.list_tables()] == ["session", "interval"]

    def test_array_of_records_splits_too(self, tmp_path):
        assert self._parts(self._write(tmp_path, self.TRACE, "trace.json")) == [
            "session", "interval", "o'clock", "other",
        ]

    def test_kinds_of_one_shape_stay_one_table(self, tmp_path):
        """Log lines by level share their fields: not record types."""
        logs = [
            {"type": level, "ts": i, "msg": "m", "host": "h"}
            for i, level in enumerate(["INFO", "WARN", "INFO", "ERROR", "INFO", "WARN"])
        ]
        logs[3]["error"] = "boom"
        assert self._parts(self._write(tmp_path, logs)) is None

    def test_values_that_do_not_repeat_are_no_type(self, tmp_path):
        records = [{"name": "a", "x": 1}, {"name": "b", "y": 2}, {"name": "c", "z": 3}]
        assert self._parts(self._write(tmp_path, records)) is None

    def test_record_types_join_by_naming_convention(self, tmp_path):
        records = [
            {"type": "customer", "id": 1, "name": "ada"},
            {"type": "order", "id": 10, "customer_id": 1, "amount": 5},
            {"type": "order", "id": 11, "customer_id": 1, "amount": 7},
            {"type": "customer", "id": 2, "name": "bob"},
        ]
        connector = self._connect(self._write(tmp_path, records, "shop.jsonl"), parts=["customer", "order"])

        assert [
            (r.from_table, r.from_columns, r.to_table, r.to_columns)
            for r in connector.detect_foreign_keys()
        ] == [("order", ["customer_id"], "customer", ["id"])]


class TestFileJoins:
    """Uploaded files join like database tables, also on manually defined keys."""

    def test_join_on_custom_relationship(self, tmp_path):
        from backend.models.data_source import ForeignKeyRelationship
        from backend.models.query import Dimension, Measure, QueryDescription
        from backend.services.query_service import QueryService
        from backend.services.table_merge_service import TableMergeService

        (tmp_path / "marks.csv").write_text("name,slot\na,1\nb,2\nc,2\n")
        (tmp_path / "slots.csv").write_text("slot,lost\n1,5\n2,7\n")
        connector = FileConnector()
        connector.connect({"file_paths": [
            {"file_path": str(tmp_path / "marks.csv"), "original_filename": "marks.csv"},
            {"file_path": str(tmp_path / "slots.csv"), "original_filename": "slots.csv"},
        ]})
        relationship = ForeignKeyRelationship(
            from_table="marks", from_columns=["slot"], to_table="slots", to_columns=["slot"],
            relationship_type="many_to_one",
        )
        merge = TableMergeService(connector)
        assert merge.get_suggested_tables("csv", "marks", relationships=[relationship]) == ["slots"]

        merged = merge.get_merged_columns_with_virtual(
            "csv", "marks", joined_tables=["slots"], custom_relationships=[relationship]
        )
        sql, _ = QueryService().translate_to_sql(
            QueryDescription(
                target_table="marks",
                dimensions=[Dimension(field="marks.name", flavour="discrete")],
                measures=[Measure(field="slots.lost", aggregation="sum", alias="lost")],
                virtual_table=merged.virtual_table,
            ),
            "marks", "duckdb", with_sampling=False, with_optimization=False,
        )

        _, rows = connector.fetch_data(f"SELECT * FROM ({sql}) ORDER BY 1")
        assert rows == [
            {"marks.name": "a", "lost": 5}, {"marks.name": "b", "lost": 7}, {"marks.name": "c", "lost": 7},
        ]
