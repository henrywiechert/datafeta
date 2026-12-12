# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Connector for file-based data sources using DuckDB.

Format-agnostic: each uploaded file is opened by its registered handler
(backend.connectors.file_handlers), which yields one or more tables. A table
is a DuckDB view over the handler's reader; files a handler derived from an
upload (e.g. Parquet from JSON or workbook sheets) belong to the connector
and are deleted with their tables.
"""
import logging
import duckdb
import os
import re
from typing import List, Dict, Any, Tuple, Optional
from dataclasses import dataclass

import pyarrow as pa

from backend.models.data_source import Database, Table, Column, ForeignKeyRelationship
from backend.dialects import SqlDialect, DuckDbDialect
from .base import BaseConnector
from .file_handlers import BaseFileHandler, build_parsing_options, handler_for
from .fk_detection import detect_foreign_keys_by_naming_convention
from backend.exceptions import DataSourceConnectionError, InvalidInputError, QueryExecutionError
from backend.utils.type_conversion import process_query_result_data

logger = logging.getLogger(__name__)

_duckdb_dialect = DuckDbDialect()


@dataclass
class FileInfo:
    """A queryable table backed by an uploaded or derived file."""
    file_path: str
    table_name: str
    handler: BaseFileHandler  # reads file_path
    generated: bool = False   # derived from an upload; deleted with the table
    source: Optional[str] = None  # the upload this table came from
    part: Optional[str] = None    # its part of a multi-part upload (e.g. a sheet)


class FileConnector(BaseConnector):
    """Connector for querying uploaded files of any registered format using DuckDB."""

    @property
    def sql_dialect(self) -> SqlDialect:
        return _duckdb_dialect

    def __init__(self):
        # Every uploaded file becomes one table, or one per selected part (e.g. sheet)
        self._files: List[FileInfo] = []
        # "file.xlsx: Part" labels of selected parts skipped for having no data.
        self._skipped_parts: List[str] = []

    def _sanitize_table_name(self, filename: str, strip_extension: bool = True) -> str:
        """
        Sanitize a filename to create a valid SQL table name.

        - Remove file extension (unless strip_extension is False)
        - Replace spaces and special characters with underscores
        - Remove consecutive underscores
        - Ensure it doesn't start with a number
        - Convert to lowercase for consistency
        """
        name = os.path.splitext(filename)[0] if strip_extension else filename
        name = name.lower()
        name = re.sub(r'[^\w]+', '_', name)
        name = re.sub(r'_+', '_', name)
        name = name.strip('_')
        if name and name[0].isdigit():
            name = 'table_' + name
        if not name:
            name = 'uploaded_file'
        return name

    def connect(self, connection_details: Dict[str, Any]) -> None:
        """
        Connect to one or more files.

        Supports two formats in connection_details:
        1. Legacy single-file format:
           - file_path: str
           - original_filename: str (optional)
        2. Multi-file format:
           - file_paths: List[Dict] with keys: file_path, original_filename and,
             for multi-part files, an optional parts list

        Parsing options apply to every file. Multi-part files (e.g. workbooks)
        load the parts given per file, else file_parts[original_filename]
        (saved selections), else every selectable part.
        """
        self.disconnect()
        options = build_parsing_options(connection_details)
        file_parts = connection_details.get("file_parts") or {}

        file_paths = connection_details.get("file_paths") or [{
            "file_path": connection_details.get("file_path"),
            "original_filename": connection_details.get("original_filename"),
        }]
        try:
            for file_info in file_paths:
                original_filename = file_info.get("original_filename")
                parts = file_info.get("parts")
                if parts is None and original_filename:
                    parts = file_parts.get(original_filename)
                self._add_file(file_info.get("file_path"), original_filename, options, parts)
        except Exception:
            self.disconnect()
            raise

        if not self._files:
            raise DataSourceConnectionError("No valid files provided for connection")

        table_names = [f.table_name for f in self._files]
        file_types = list(set(f.handler.file_type for f in self._files))
        logger.info(f"FileConnector connected to {len(self._files)} file(s): {table_names} (types: {file_types})")

    def _add_file(
        self,
        file_path: Optional[str],
        original_filename: Optional[str],
        options: Dict[str, Any],
        parts: Optional[List[str]] = None,
    ) -> List[str]:
        """Open a file with its format handler and register its tables; returns their names."""
        if not file_path or not os.path.exists(file_path):
            raise DataSourceConnectionError(f"File not found or inaccessible at {file_path}")

        handler = handler_for(file_path, options)
        display_name = original_filename or os.path.basename(file_path)
        opened = handler.open(file_path, parts, display_name)

        table_names: List[str] = []
        for table in opened.tables:
            if original_filename:
                base = os.path.splitext(original_filename)[0]
                raw_name = f"{base}_{table.part}" if table.part else base
                table_name = self._sanitize_table_name(raw_name, strip_extension=False)
            else:
                table_name = os.path.splitext(os.path.basename(file_path))[0]
                if table.part:
                    table_name = f"{table_name}_{table.part}"
            table_name = self._ensure_unique_table_name(table_name)
            self._files.append(FileInfo(
                file_path=table.path,
                table_name=table_name,
                handler=table.reader,
                generated=table.generated,
                source=file_path,
                part=table.part,
            ))
            table_names.append(table_name)

        self._skipped_parts.extend(f"{display_name}: {part}" for part in opened.skipped_parts)
        return table_names

    def add_file(
        self,
        file_path: str,
        original_filename: str,
        options: Dict[str, Any],
        parts: Optional[List[str]] = None,
    ) -> List[str]:
        """
        Add a single file to an already-connected connector.

        Returns the table names assigned to the new file (one per selected part).
        """
        return self._add_file(file_path, original_filename, options, parts)

    def take_skipped_parts(self) -> List[str]:
        """Return selected parts skipped as empty since the last call."""
        skipped, self._skipped_parts = self._skipped_parts, []
        return skipped

    def remove_tables(self, table_names: List[str]) -> None:
        """Drop tables (e.g. of a failed add-files batch), deleting their derived files."""
        names = set(table_names)
        self._release([f for f in self._files if f.table_name in names])
        self._files = [f for f in self._files if f.table_name not in names]

    @staticmethod
    def _release(files: List[FileInfo]) -> None:
        """Delete the derived files backing these tables (uploads belong to the session)."""
        for file_info in files:
            if file_info.generated and os.path.exists(file_info.file_path):
                try:
                    os.remove(file_info.file_path)
                except OSError:
                    logger.warning(f"Could not delete derived file {file_info.file_path}", exc_info=True)

    def _ensure_unique_table_name(self, table_name: str) -> str:
        """Ensure the table name is unique by appending a suffix if needed."""
        existing_names = {f.table_name for f in self._files}
        if table_name not in existing_names:
            return table_name
        counter = 2
        while f"{table_name}_{counter}" in existing_names:
            counter += 1
        return f"{table_name}_{counter}"

    def _get_file_by_table(self, table_name: str) -> Optional[FileInfo]:
        """Get file info by table name."""
        for f in self._files:
            if f.table_name == table_name:
                return f
        return None

    def disconnect(self) -> None:
        table_names = [f.table_name for f in self._files]
        if table_names:
            logger.info(f"FileConnector disconnected signal received for files: {table_names}")
        self._release(self._files)
        self._files = []
        self._skipped_parts = []

    def list_databases(self) -> List[Database]:
        return []

    def detect_foreign_keys(self, database: str = None) -> List[ForeignKeyRelationship]:
        """Detect FK relationships across uploaded files using naming conventions."""
        if not self._files:
            return []
        try:
            tables = self.list_tables(database)
            table_columns = {}
            for table in tables:
                try:
                    table_columns[table.name] = self.list_columns(database, table.name)
                except Exception as e:
                    logger.warning(f"Could not list columns for {table.name}: {e}")
                    continue
            return (
                detect_foreign_keys_by_naming_convention(table_columns)
                + self._detect_part_foreign_keys(table_columns)
            )
        except Exception as e:
            logger.warning(f"Error detecting foreign keys in file connector: {e}")
            return []

    def _detect_part_foreign_keys(
        self, table_columns: Dict[str, List[Column]]
    ) -> List[ForeignKeyRelationship]:
        """FK relationships between the parts of each multi-part upload, matched by part name.

        Such tables are named "<file>_<part>", so a column like ``customer_id``
        never matches them by table name; within the file it matches the part
        "Customers".
        """
        parts_by_source: Dict[str, Dict[str, str]] = {}
        for f in self._files:
            if f.part is not None and f.table_name in table_columns:
                parts_by_source.setdefault(f.source, {})[f.part] = f.table_name
        relationships: List[ForeignKeyRelationship] = []
        for tables in parts_by_source.values():
            if len(tables) < 2:
                continue
            part_columns = {part: table_columns[table] for part, table in tables.items()}
            for rel in detect_foreign_keys_by_naming_convention(part_columns):
                relationships.append(rel.model_copy(update={
                    "from_table": tables[rel.from_table],
                    "to_table": tables[rel.to_table],
                }))
        return relationships

    def list_tables(self, database: str = None) -> List[Table]:
        """Return all uploaded files as tables."""
        return [Table(name=f.table_name) for f in self._files]

    def list_columns(self, database: str = None, table: str = None) -> List[Column]:
        if not self._files:
            raise DataSourceConnectionError("Not connected (no files loaded).")

        file_info = self._get_file_by_table(table)
        if not file_info:
            available_tables = [f.table_name for f in self._files]
            raise InvalidInputError(f"Table '{table}' not found. Available tables: {available_tables}")

        con = None
        try:
            con = duckdb.connect(database=':memory:', read_only=False)
            safe_view_name = f'"{file_info.table_name}"'
            self._create_view(con, file_info)

            describe_query = f"DESCRIBE {safe_view_name};"
            logger.debug(f"Executing describe query on view: {describe_query}")
            result = con.execute(describe_query).fetchall()
            columns = []
            datetime_types = {'TIMESTAMP', 'DATE', 'TIME', 'TIMESTAMP WITH TIME ZONE'}
            for row in result:
                col_name = row[0]
                col_type = row[1].upper()
                col = Column(name=col_name, data_type=col_type)
                if col_type in datetime_types:
                    col.is_datetime = True
                columns.append(col)
            return columns
        except Exception as e:
            logger.exception(f"Error describing view {file_info.table_name} with DuckDB")
            raise DataSourceConnectionError(f"Failed to list columns from file view {file_info.table_name}: {e}")
        finally:
            if con:
                con.close()

    def _create_all_views(self, con: duckdb.DuckDBPyConnection) -> None:
        """Create views for all uploaded files in the given DuckDB connection."""
        for file_info in self._files:
            self._create_view(con, file_info)

    def _create_view(self, con: duckdb.DuckDBPyConnection, file_info: FileInfo) -> None:
        """Create (or replace) the DuckDB view backing a single table.

        The handler's reader feeds a raw view; the handler's view_select_list
        hook then shapes the table view (e.g. CSV numeric whitespace repair).
        """
        safe_view_name = f'"{file_info.table_name}"'
        raw_view_name = f'"{file_info.table_name}__raw"'
        reader_sql = file_info.handler.build_reader_sql(file_info.file_path)
        create_raw_view_sql = f"CREATE OR REPLACE TEMPORARY VIEW {raw_view_name} AS SELECT * FROM {reader_sql};"
        logger.debug(f"Creating raw view with SQL: {create_raw_view_sql}")
        con.execute(create_raw_view_sql)

        describe = con.execute(f"DESCRIBE {raw_view_name};").fetchall()
        select_parts = file_info.handler.view_select_list(con, raw_view_name, describe)
        create_view_sql = (
            f"CREATE OR REPLACE TEMPORARY VIEW {safe_view_name} AS "
            f"SELECT {', '.join(select_parts)} FROM {raw_view_name};"
        )
        logger.debug(f"Creating view with SQL: {create_view_sql}")
        con.execute(create_view_sql)

    def fetch_data(self, query: str) -> Tuple[List[Dict[str, str]], List[Dict[str, Any]]]:
        if not self._files:
            raise DataSourceConnectionError("Not connected to any files.")

        con = None
        try:
            con = duckdb.connect(database=':memory:', read_only=False)
            self._create_all_views(con)

            table_names = [f.table_name for f in self._files]
            logger.debug(f"Executing query against views {table_names}: {query}")
            arrow_table = con.execute(query).to_arrow_table()

            columns = []
            if arrow_table.schema:
                for i in range(len(arrow_table.schema)):
                    field = arrow_table.schema.field(i)
                    columns.append({'name': field.name, 'type': str(field.type)})
            rows = arrow_table.to_pylist()
            rows = process_query_result_data(rows)

            logger.debug(f"Fetch data returning {len(columns)} columns and {len(rows)} rows.")
            return columns, rows

        except Exception as e:
            logger.exception(f"Error executing query on file views")
            file_types = list(set(f.handler.file_type for f in self._files))
            raise QueryExecutionError(f"Failed to execute query on {file_types} file(s): {e}")
        finally:
            if con:
                con.close()

    def fetch_data_arrow(self, query: str) -> pa.Table:
        """
        Executes a query and returns data as an Apache Arrow Table.

        This is optimized for DuckDB since it natively produces Arrow tables,
        avoiding the intermediate conversion to Python dicts.

        Args:
            query: The executable query string (SQL).

        Returns:
            PyArrow Table containing the query results.
        """
        if not self._files:
            raise DataSourceConnectionError("Not connected to any files.")

        con = None
        try:
            con = duckdb.connect(database=':memory:', read_only=False)
            self._create_all_views(con)

            table_names = [f.table_name for f in self._files]
            logger.debug(f"Executing Arrow query against views {table_names}: {query}")
            arrow_table = con.execute(query).to_arrow_table()

            logger.debug(f"Arrow fetch returning {arrow_table.num_columns} columns and {arrow_table.num_rows} rows.")
            return arrow_table

        except Exception as e:
            logger.exception(f"Error executing Arrow query on file views")
            file_types = list(set(f.handler.file_type for f in self._files))
            raise QueryExecutionError(f"Failed to execute Arrow query on {file_types} file(s): {e}")
        finally:
            if con:
                con.close()
