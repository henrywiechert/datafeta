# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for CsvFileHandler."""

import os
import re
import pytest
import tempfile

from backend.connectors.file_handlers.csv_handler import (
    CsvFileHandler,
    build_csv_handler_config,
)
from backend.exceptions import FileProcessingError, InvalidInputError


DEFAULT_CONFIG = {
    "delimiter": ",",
    "header": True,
    "decimal_separator": ".",
    "thousands_separator": "",
    "date_format": "%Y-%m-%d",
    "timestamp_format": "%Y-%m-%d %H:%M:%S",
    "sample_size": 1000,
    "trim_numeric_whitespace": False,
}


class TestBuildCsvHandlerConfig:
    def test_defaults(self):
        config = build_csv_handler_config({})
        assert config["delimiter"] == ","
        assert config["date_format"] == "%Y-%m-%d"
        assert config["sample_size"] == 1000
        assert config["trim_numeric_whitespace"] is False

    def test_connection_details_keys(self):
        config = build_csv_handler_config(
            {
                "csv_delimiter": ";",
                "csv_has_header": False,
                "csv_date_format": "%d.%m.%Y",
                "csv_sample_full_dataset": True,
                "csv_trim_numeric_whitespace": True,
            }
        )
        assert config["delimiter"] == ";"
        assert config["header"] is False
        assert config["date_format"] == "%d.%m.%Y"
        assert config["sample_size"] == -1
        assert config["trim_numeric_whitespace"] is True


class TestCsvFileHandlerProperties:
    def test_file_extension(self):
        handler = CsvFileHandler(DEFAULT_CONFIG)
        assert handler.FILE_EXTENSION == ".csv"

    def test_file_type(self):
        handler = CsvFileHandler(DEFAULT_CONFIG)
        assert handler.file_type == "csv"

    def test_config_stored(self):
        config = {**DEFAULT_CONFIG, "delimiter": ";"}
        handler = CsvFileHandler(config)
        assert handler.config["delimiter"] == ";"


class TestCsvBuildReaderSql:
    def test_default_config_produces_valid_sql(self):
        handler = CsvFileHandler(DEFAULT_CONFIG)
        sql = handler.build_reader_sql("/tmp/data.csv")
        assert "read_csv_auto('/tmp/data.csv'" in sql
        assert "delim=','" in sql
        assert "header=true" in sql
        assert "quote='\"'" in sql
        assert "decimal_separator='.'" in sql
        assert "dateformat='%Y-%m-%d'" in sql
        assert "timestampformat='%Y-%m-%d %H:%M:%S'" in sql
        assert "sample_size=1000" in sql
        assert "nullstr=" in sql

    def test_custom_sample_size(self):
        config = {**DEFAULT_CONFIG, "sample_size": 5000}
        handler = CsvFileHandler(config)
        sql = handler.build_reader_sql("/tmp/data.csv")
        assert "sample_size=5000" in sql

    def test_full_dataset_sample_size(self):
        config = {**DEFAULT_CONFIG, "sample_size": -1}
        handler = CsvFileHandler(config)
        sql = handler.build_reader_sql("/tmp/data.csv")
        assert "sample_size=-1" in sql

    def test_semicolon_delimiter(self):
        config = {**DEFAULT_CONFIG, "delimiter": ";"}
        handler = CsvFileHandler(config)
        sql = handler.build_reader_sql("/tmp/data.csv")
        assert "delim=';'" in sql

    def test_tab_delimiter_escaped(self):
        config = {**DEFAULT_CONFIG, "delimiter": "\\t"}
        handler = CsvFileHandler(config)
        sql = handler.build_reader_sql("/tmp/data.csv")
        assert "delim='\t'" in sql

    def test_no_header(self):
        config = {**DEFAULT_CONFIG, "header": False}
        handler = CsvFileHandler(config)
        sql = handler.build_reader_sql("/tmp/data.csv")
        assert "header=false" in sql

    def test_comma_decimal_separator(self):
        config = {**DEFAULT_CONFIG, "decimal_separator": ","}
        handler = CsvFileHandler(config)
        sql = handler.build_reader_sql("/tmp/data.csv")
        assert "decimal_separator=','" in sql

    def test_file_path_single_quote_escaped(self):
        handler = CsvFileHandler(DEFAULT_CONFIG)
        sql = handler.build_reader_sql("/tmp/it's/data.csv")
        assert "read_csv_auto('/tmp/it''s/data.csv'" in sql

    def test_delimiter_single_quote_escaped(self):
        config = {**DEFAULT_CONFIG, "delimiter": "'"}
        handler = CsvFileHandler(config)
        sql = handler.build_reader_sql("/tmp/data.csv")
        assert "delim=''''" in sql

    def test_columns_replace_sample_size(self):
        """Fixed columns skip type sniffing; a full sample would still rescan the file."""
        handler = CsvFileHandler({**DEFAULT_CONFIG, "sample_size": -1})
        sql = handler.build_reader_sql("/tmp/data.csv", columns=[("it's", "BIGINT", "YES"), ("t", "TIMESTAMP")])
        assert "sample_size" not in sql
        assert "columns={'it''s': 'BIGINT', 't': 'TIMESTAMP'}" in sql


class TestCsvValidate:
    def test_valid_csv_passes(self, tmp_path):
        csv_file = tmp_path / "valid.csv"
        csv_file.write_text("col1,col2\n1,2\n3,4")
        handler = CsvFileHandler(DEFAULT_CONFIG)
        handler.validate(str(csv_file))  # should not raise

    def test_missing_file_raises_file_processing_error(self):
        handler = CsvFileHandler(DEFAULT_CONFIG)
        with pytest.raises(FileProcessingError):
            handler.validate("/nonexistent/path/data.csv")

    def test_empty_file_raises_invalid_input(self, tmp_path):
        csv_file = tmp_path / "empty.csv"
        csv_file.write_bytes(b"")
        handler = CsvFileHandler(DEFAULT_CONFIG)
        with pytest.raises(InvalidInputError, match="empty or unreadable"):
            handler.validate(str(csv_file))

    def test_whitespace_only_raises_invalid_input(self, tmp_path):
        csv_file = tmp_path / "blank.csv"
        csv_file.write_text("   \n  ")
        handler = CsvFileHandler(DEFAULT_CONFIG)
        with pytest.raises(InvalidInputError, match="empty or unreadable"):
            handler.validate(str(csv_file))


class TestCsvOpen:
    """open() converts the CSV to Parquet once so queries do not re-parse it."""

    def _rows(self, table):
        import duckdb
        return duckdb.sql(f"SELECT * FROM {table.reader.build_reader_sql(table.path)}").fetchall()

    def test_converts_to_parquet_next_to_upload(self, tmp_path):
        csv_file = tmp_path / "upload.csv"
        csv_file.write_text("id,name\n1,a\n2,b\n")

        opened = CsvFileHandler(DEFAULT_CONFIG).open(str(csv_file))

        [table] = opened.tables
        assert table.path == str(tmp_path / "upload__csv.parquet")
        assert table.generated
        assert table.reader.file_type == "parquet"
        assert self._rows(table) == [(1, "a"), (2, "b")]

    def test_numeric_whitespace_fix_is_written_to_parquet(self, tmp_path):
        csv_file = tmp_path / "upload.csv"
        csv_file.write_text("v\n1.5 \n2 \n")

        opened = CsvFileHandler({**DEFAULT_CONFIG, "trim_numeric_whitespace": True}).open(str(csv_file))

        assert self._rows(opened.tables[0]) == [(1.5,), (2.0,)]

    def test_retries_with_full_sample_when_late_rows_do_not_fit(self, tmp_path, caplog):
        """Types sniffed from the first rows (BIGINT) fail on a later text value."""
        csv_file = tmp_path / "upload.csv"
        csv_file.write_text("v\n" + "1\n" * 20000 + "x\n")

        with caplog.at_level("WARNING"):
            opened = CsvFileHandler(DEFAULT_CONFIG).open(str(csv_file))

        assert "(sample_size=1000) failed" in caplog.text
        [table] = opened.tables
        assert table.generated
        assert self._rows(table)[-1] == ("x",)

    def test_falls_back_to_reading_csv_when_conversion_fails(self, tmp_path, monkeypatch):
        import duckdb
        csv_file = tmp_path / "upload.csv"
        csv_file.write_text("v\n1\n")
        attempts = []

        def failing_convert(handler, path, parquet_path, report):
            attempts.append(handler.config["sample_size"])
            raise duckdb.ConversionException("bad row")

        monkeypatch.setattr(CsvFileHandler, "_convert_to_parquet", failing_convert)
        handler = CsvFileHandler(DEFAULT_CONFIG)

        [table] = handler.open(str(csv_file)).tables

        assert attempts == [1000, -1]
        assert table.path == str(csv_file)
        assert table.reader is handler
        assert not table.generated
        assert not list(tmp_path.glob("*.parquet"))

    def test_no_retry_when_full_dataset_already_sampled(self, tmp_path, monkeypatch):
        import duckdb
        csv_file = tmp_path / "upload.csv"
        csv_file.write_text("v\n1\n")
        attempts = []

        def failing_convert(handler, path, parquet_path, report):
            attempts.append(handler.config["sample_size"])
            raise duckdb.ConversionException("bad row")

        monkeypatch.setattr(CsvFileHandler, "_convert_to_parquet", failing_convert)

        CsvFileHandler({**DEFAULT_CONFIG, "sample_size": -1}).open(str(csv_file))

        assert attempts == [-1]


class TestCsvOpenProgress:
    """open() tells the user what it is doing, and why a slow step is needed."""

    def _open(self, csv_file, config):
        reports = []
        CsvFileHandler(config).open(str(csv_file), report=lambda message, percent: reports.append((message, percent)))
        return reports

    def test_reports_detection_then_conversion(self, tmp_path):
        csv_file = tmp_path / "upload.csv"
        csv_file.write_text("v\n1\n2\n")

        reports = self._open(csv_file, DEFAULT_CONFIG)

        assert reports[0] == ("Detecting column types", None)
        assert reports[1] == ("Converting for fast queries", 0.0)

    def test_explains_whole_file_retry(self, tmp_path):
        csv_file = tmp_path / "upload.csv"
        csv_file.write_text("v\n" + "1\n" * 20000 + "x\n")

        messages = [message for message, _ in self._open(csv_file, DEFAULT_CONFIG)]

        retry = [m for m in messages if "whole file" in m]
        assert len(retry) == 1
        assert re.match(r"Line [\d,]+ does not fit the column types detected from the first 1,000 rows\.", retry[0])
        assert messages[-1] == "Converting for fast queries"

    def test_full_sample_says_whole_file_up_front(self, tmp_path):
        csv_file = tmp_path / "upload.csv"
        csv_file.write_text("v\n1\n")

        reports = self._open(csv_file, {**DEFAULT_CONFIG, "sample_size": -1})

        assert reports[0][0].startswith("Detecting column types from the whole file")
