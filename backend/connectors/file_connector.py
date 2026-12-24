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
from backend.utils.load_progress import LoadProgress

logger = logging.getLogger(__name__)

_duckdb_dialect = DuckDbDialect()


SOURCE_FILE_COLUMN = "_source_file"
# Parts of different uploads stack into one table only when at least this
# share of the smaller column set is common (two unrelated "Sheet1" do not).
_MIN_STACK_OVERLAP = 0.5


def _is_nested(data_type: str) -> bool:
    return data_type.startswith(("STRUCT", "MAP", "UNION")) or data_type.endswith("]")


@dataclass
class FileInfo:
    """An uploaded or derived file backing a queryable table (alone, or stacked with others)."""
    file_path: str
    table_name: str
    handler: BaseFileHandler  # reads file_path
    generated: bool = False   # derived from an upload; deleted with the table
    upload: Optional[str] = None  # the upload this file came from
    # Original filename shown in the _source_file column. Set for the parts of
    # multi-part uploads (sheets, JSON sections or record types): their tables
    # are named after the part and stack the same part of several uploads.
    source_file: Optional[str] = None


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
        # Set by the service while a request loads files, for the UI to poll.
        self.load_progress: Optional[LoadProgress] = None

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
        (saved selections), else the saved parts they have (a saved view reused
        with other files), else every selectable part.
        """
        self.disconnect()
        options = build_parsing_options(connection_details)
        file_parts = connection_details.get("file_parts") or {}

        file_paths = connection_details.get("file_paths") or [{
            "file_path": connection_details.get("file_path"),
            "original_filename": connection_details.get("original_filename"),
        }]
        try:
            for index, file_info in enumerate(file_paths, start=1):
                original_filename = file_info.get("original_filename")
                if self.load_progress:
                    name = original_filename or os.path.basename(file_info.get("file_path") or "")
                    self.load_progress.start_file(name, index, len(file_paths))
                parts = file_info.get("parts")
                if parts is None and original_filename in file_parts:
                    parts = file_parts[original_filename]
                elif parts is None and file_parts and file_info.get("file_path"):
                    parts = self._saved_parts_present(file_info["file_path"], options, file_parts)
                self._add_file(file_info.get("file_path"), original_filename, options, parts)
        except Exception:
            self.disconnect()
            raise

        if not self._files:
            raise DataSourceConnectionError("No valid files provided for connection")

        file_types = list(set(f.handler.file_type for f in self._files))
        logger.info(
            f"FileConnector connected to {len(self._files)} file(s) as tables {self._table_names()} "
            f"(types: {file_types})"
        )

    @staticmethod
    def _saved_parts_present(
        file_path: str, options: Dict[str, Any], file_parts: Dict[str, List[str]]
    ) -> Optional[List[str]]:
        """Parts for a file the saved selection does not name (e.g. a saved view
        reused with files of the same kind under other names): every saved part
        the file has. Its tables are named after the parts, so the view applies."""
        available = handler_for(file_path, options).list_parts(file_path)
        if not available:
            return None
        selectable = {p.name for p in available if p.selectable}
        saved = dict.fromkeys(part for parts in file_parts.values() for part in parts)
        return [part for part in saved if part in selectable] or None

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
        report = self.load_progress.report if self.load_progress else None
        opened = handler.open(file_path, parts, display_name, report)
        source_file = self._unique_source_file(display_name, file_path)

        added: List[FileInfo] = []
        try:
            for table in opened.tables:
                info = FileInfo(
                    file_path=table.path,
                    table_name="",
                    handler=table.reader,
                    generated=table.generated,
                    upload=file_path,
                )
                if table.part:
                    info.source_file = source_file
                    part_name = self._sanitize_table_name(table.part, strip_extension=False)
                    info.table_name = self._place_part(part_name, info)
                elif original_filename:
                    info.table_name = self._ensure_unique_table_name(self._sanitize_table_name(original_filename))
                else:
                    info.table_name = self._ensure_unique_table_name(
                        os.path.splitext(os.path.basename(file_path))[0]
                    )
                self._files.append(info)
                added.append(info)
        except Exception:
            added_ids = {id(info) for info in added}
            self._files = [f for f in self._files if id(f) not in added_ids]
            self._release([FileInfo(t.path, "", t.reader, t.generated) for t in opened.tables])
            raise

        self._skipped_parts.extend(f"{display_name}: {part}" for part in opened.skipped_parts)
        return list(dict.fromkeys(info.table_name for info in added))

    def _unique_source_file(self, display_name: str, upload: str) -> str:
        """The upload's _source_file value: its filename, numbered when another upload has it."""
        taken = {f.source_file for f in self._files if f.source_file and f.upload != upload}
        name, n = display_name, 1
        while name in taken:
            n += 1
            name = f"{display_name} ({n})"
        return name

    def _place_part(self, name: str, info: FileInfo) -> str:
        """Table for a part: ``name`` if free or stackable, else the first such ``name_2``, ``name_3``..."""
        candidate, n = name, 1
        while True:
            members = self._members(candidate)
            if not members or self._can_stack(candidate, members, info):
                return candidate
            n += 1
            candidate = f"{name}_{n}"

    def _can_stack(self, table_name: str, members: List[FileInfo], info: FileInfo) -> bool:
        """Whether ``info`` can join the table of ``members``: parts of other
        uploads, with mostly the same columns and compatible types."""
        if any(m.source_file is None or m.upload == info.upload for m in members):
            return False
        con = duckdb.connect(database=':memory:')
        try:
            existing = self._view_columns(con, table_name, members)
            new = self._view_columns(con, f"{table_name}__new", [info])
            existing.pop(SOURCE_FILE_COLUMN, None)
            new.pop(SOURCE_FILE_COLUMN, None)
            common = existing.keys() & new.keys()
            if len(common) < _MIN_STACK_OVERLAP * min(len(existing), len(new)):
                return False
            # Scalars of different types widen (e.g. to VARCHAR); nested values
            # would only fail to cast once queried.
            if any(existing[c] != new[c] and (_is_nested(existing[c]) or _is_nested(new[c])) for c in common):
                return False
            self._view_columns(con, f"{table_name}__stacked", members + [info])
            return True
        except duckdb.Error:
            return False
        finally:
            con.close()

    def _view_columns(
        self, con: duckdb.DuckDBPyConnection, view_name: str, members: List[FileInfo]
    ) -> Dict[str, str]:
        """Lower-cased column name -> type of the view over ``members``."""
        self._create_view(con, view_name, members)
        describe_sql = f"DESCRIBE {self.sql_dialect.quote_identifier(view_name)};"
        return {row[0].lower(): row[1] for row in con.execute(describe_sql).fetchall()}

    def add_file(
        self,
        file_path: str,
        original_filename: str,
        options: Dict[str, Any],
        parts: Optional[List[str]] = None,
    ) -> List[str]:
        """
        Add a single file to an already-connected connector.

        Returns the tables the new file's data went to (one per selected part);
        a part stacked onto an existing table returns that table.
        """
        return self._add_file(file_path, original_filename, options, parts)

    def take_skipped_parts(self) -> List[str]:
        """Return selected parts skipped as empty since the last call."""
        skipped, self._skipped_parts = self._skipped_parts, []
        return skipped

    def remove_uploads(self, uploads: List[str]) -> None:
        """Drop the data of these uploads (e.g. of a failed add-files batch), deleting
        their derived files; tables they were stacked onto keep the other uploads."""
        paths = set(uploads)
        self._release([f for f in self._files if f.upload in paths])
        self._files = [f for f in self._files if f.upload not in paths]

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

    def _members(self, table_name: str) -> List[FileInfo]:
        """The files backing a table, in upload order."""
        return [f for f in self._files if f.table_name == table_name]

    def _table_names(self) -> List[str]:
        return list(dict.fromkeys(f.table_name for f in self._files))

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
            return detect_foreign_keys_by_naming_convention(table_columns)
        except Exception as e:
            logger.warning(f"Error detecting foreign keys in file connector: {e}")
            return []

    def source_columns(self, table: str) -> List[str]:
        """Tables of multi-part uploads carry the _source_file column."""
        members = self._members(table)
        return [SOURCE_FILE_COLUMN] if members and all(m.source_file for m in members) else []

    def list_tables(self, database: str = None) -> List[Table]:
        """Return all uploaded files as tables."""
        return [Table(name=name) for name in self._table_names()]

    def list_columns(self, database: str = None, table: str = None) -> List[Column]:
        if not self._files:
            raise DataSourceConnectionError("Not connected (no files loaded).")

        members = self._members(table)
        if not members:
            raise InvalidInputError(f"Table '{table}' not found. Available tables: {self._table_names()}")

        con = None
        try:
            con = duckdb.connect(database=':memory:', read_only=False)
            safe_view_name = self.sql_dialect.quote_identifier(table)
            self._create_view(con, table, members)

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
            logger.exception(f"Error describing view {table} with DuckDB")
            raise DataSourceConnectionError(f"Failed to list columns from file view {table}: {e}")
        finally:
            if con:
                con.close()

    def _create_all_views(self, con: duckdb.DuckDBPyConnection) -> None:
        """Create views for all tables in the given DuckDB connection."""
        for table_name in self._table_names():
            self._create_view(con, table_name, self._members(table_name))

    def _create_view(self, con: duckdb.DuckDBPyConnection, table_name: str, members: List[FileInfo]) -> None:
        """Create (or replace) the DuckDB view backing a table.

        Each member's reader feeds a raw view; the handler's view_select_list
        hook then shapes it (e.g. CSV numeric whitespace repair). Stacked
        members are combined by column name, each tagged with its _source_file.
        """
        selects = []
        for index, member in enumerate(members):
            raw_view_name = self.sql_dialect.quote_identifier(f"{table_name}__raw{index or ''}")
            reader_sql = member.handler.build_reader_sql(member.file_path)
            create_raw_view_sql = f"CREATE OR REPLACE TEMPORARY VIEW {raw_view_name} AS SELECT * FROM {reader_sql};"
            logger.debug(f"Creating raw view with SQL: {create_raw_view_sql}")
            con.execute(create_raw_view_sql)

            describe = con.execute(f"DESCRIBE {raw_view_name};").fetchall()
            select_parts = member.handler.view_select_list(con, raw_view_name, describe)
            if member.source_file and SOURCE_FILE_COLUMN not in (row[0] for row in describe):
                literal = member.source_file.replace("'", "''")
                select_parts.append(f'\'{literal}\' AS "{SOURCE_FILE_COLUMN}"')
            selects.append(f"SELECT {', '.join(select_parts)} FROM {raw_view_name}")

        create_view_sql = (
            f"CREATE OR REPLACE TEMPORARY VIEW {self.sql_dialect.quote_identifier(table_name)} AS "
            + " UNION ALL BY NAME ".join(selects) + ";"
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
