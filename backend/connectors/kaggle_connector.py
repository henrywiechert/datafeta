# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Connector for Kaggle public datasets."""
import logging
import os
import re
import threading
import zipfile
from typing import List, Dict, Any, Tuple, Optional, TYPE_CHECKING

import duckdb
import pyarrow as pa

from backend.models.data_source import Database, Table, Column, ForeignKeyRelationship
from backend.dialects import SqlDialect, DuckDbDialect
from .base import BaseConnector
from .file_handlers import CsvFileHandler, build_csv_handler_config
from .fk_detection import detect_foreign_keys_by_naming_convention
from backend.exceptions import DataSourceConnectionError, InvalidInputError, QueryExecutionError
from backend.utils.type_conversion import process_query_result_data

if TYPE_CHECKING:
    from kaggle.api.kaggle_api_extended import KaggleApi

logger = logging.getLogger(__name__)

_duckdb_dialect = DuckDbDialect()

# Per-path locks prevent concurrent downloads of the same file from racing.
_download_locks: Dict[str, threading.Lock] = {}
_download_locks_mutex = threading.Lock()


def _get_download_lock(path: str) -> threading.Lock:
    with _download_locks_mutex:
        if path not in _download_locks:
            _download_locks[path] = threading.Lock()
        return _download_locks[path]


class KaggleConnector(BaseConnector):
    """Connector for querying public Kaggle datasets using DuckDB."""

    @property
    def sql_dialect(self) -> SqlDialect:
        return _duckdb_dialect

    def __init__(self):
        self.api: Optional[KaggleApi] = None
        self.username: Optional[str] = None
        self.api_key: Optional[str] = None
        self.dataset: Optional[str] = None  # Format: "owner/dataset-name"
        self.download_dir: Optional[str] = None
        self.downloaded_files: List[str] = []  # Track downloaded file paths
        self._cached_csv_files: Optional[List[str]] = None  # Cache CSV file list to avoid repeated API calls
        self._csv_handler: Optional[CsvFileHandler] = None

    def _sanitize_table_name(self, filename: str) -> str:
        """
        Sanitize a filename to create a valid SQL table name.
        Similar to FileConnector's implementation.
        """
        # Remove extension
        name = os.path.splitext(filename)[0]
        
        # Convert to lowercase
        name = name.lower()
        
        # Replace spaces and special characters with underscores
        name = re.sub(r'[^\w]+', '_', name)
        
        # Remove consecutive underscores
        name = re.sub(r'_+', '_', name)
        
        # Remove leading/trailing underscores
        name = name.strip('_')
        
        # Ensure it doesn't start with a number
        if name and name[0].isdigit():
            name = 'table_' + name
        
        # If empty after sanitization, use a default name
        if not name:
            name = 'kaggle_table'
        
        return name
    
    def _authenticate_kaggle(self) -> None:
        """Authenticate with Kaggle API using provided credentials."""
        if not self.username or not self.api_key:
            raise DataSourceConnectionError("Kaggle username and API key are required")
        
        try:
            # Monkey-patch exit() to prevent Kaggle library from calling sys.exit()
            import builtins
            original_exit = builtins.exit
            builtins.exit = lambda *args, **kwargs: None
            
            try:
                # Import KaggleApi here to avoid sys.exit() during module import
                from kaggle.api.kaggle_api_extended import KaggleApi
                
                self.api = KaggleApi()
                # Set credentials programmatically
                self.api.username = self.username
                self.api.key = self.api_key
                self.api.authenticate()
                logger.info(f"Successfully authenticated with Kaggle as {self.username}")
            finally:
                # Restore original exit
                builtins.exit = original_exit
        except Exception as e:
            logger.exception("Failed to authenticate with Kaggle API")
            raise DataSourceConnectionError(f"Kaggle authentication failed: {e}")
    
    def _list_dataset_files(self) -> List[str]:
        """List all CSV files in the connected dataset."""
        if not self.api or not self.dataset:
            raise DataSourceConnectionError("Not connected to a Kaggle dataset")
        
        # Return cached list if available to avoid repeated API calls that may fail with 403
        if self._cached_csv_files is not None:
            logger.debug(f"Returning cached CSV file list ({len(self._cached_csv_files)} files)")
            return self._cached_csv_files
        
        try:
            owner, dataset_name = self.dataset.split('/')
            logger.debug(f"Listing files for dataset {self.dataset}")
            files = self.api.dataset_list_files(owner, dataset_name).files
            csv_files = [f.name for f in files if f.name.lower().endswith('.csv')]
            logger.info(f"Found {len(csv_files)} CSV files in dataset {self.dataset}")
            # Cache the result
            self._cached_csv_files = csv_files
            return csv_files
        except Exception as e:
            error_msg = str(e)
            if '403' in error_msg or 'Forbidden' in error_msg:
                raise DataSourceConnectionError(
                    f"Cannot access dataset '{self.dataset}': 403 Forbidden. "
                    f"Visit https://www.kaggle.com/datasets/{self.dataset} to accept the dataset's terms and conditions."
                )
            logger.exception(f"Failed to list files in dataset {self.dataset}")
            raise DataSourceConnectionError(f"Failed to list dataset files: {e}")
    
    def _extract_zip(self, basename: str, file_path: str, zip_path: str) -> str:
        """Extract *basename* from *zip_path* to *file_path* and return *file_path*."""
        logger.info(f"Extracting {zip_path} → {file_path}")
        with zipfile.ZipFile(zip_path, 'r') as zf:
            members = zf.namelist()
            target = next(
                (m for m in members if os.path.basename(m).lower() == basename.lower()),
                None,
            )
            if target is None:
                raise DataSourceConnectionError(
                    f"Could not find {basename} inside {zip_path}. Contents: {members}"
                )
            extracted = zf.extract(target, self.download_dir)
            if os.path.abspath(extracted) != os.path.abspath(file_path):
                os.replace(extracted, file_path)
        if not os.path.exists(file_path):
            raise DataSourceConnectionError(f"Extraction succeeded but {file_path} not found")
        self.downloaded_files.append(file_path)
        logger.info(f"Successfully extracted {basename} to {file_path}")
        return file_path

    def _download_file(self, filename: str) -> str:
        """Download a specific file from the dataset to the session directory.

        Kaggle always stores downloads using only the file's basename (stripping
        any directory prefix that appears in the dataset file listing), and may
        wrap the file in a .zip archive.  We therefore normalise the local path
        to a flat file inside *download_dir* using just the basename.
        """
        if not self.api or not self.dataset or not self.download_dir:
            raise DataSourceConnectionError("Not connected to a Kaggle dataset")

        basename = os.path.basename(filename)
        file_path = os.path.join(self.download_dir, basename)
        zip_path = os.path.join(self.download_dir, basename + ".zip")

        # Fast path (no lock): already fully extracted.
        if os.path.exists(file_path):
            logger.debug(f"File {filename} already downloaded to {file_path}")
            return file_path

        # Serialise concurrent requests for the same file to avoid racing downloads.
        with _get_download_lock(file_path):
            # Double-checked locking: another thread may have finished while we waited.
            if os.path.exists(file_path):
                logger.debug(f"File {filename} already downloaded to {file_path} (waited for lock)")
                return file_path

            # Zip may have been left from a previous (partial) run.
            if os.path.exists(zip_path):
                return self._extract_zip(basename, file_path, zip_path)

            try:
                owner, dataset_name = self.dataset.split('/')
                logger.info(f"Downloading {filename} from {self.dataset}...")
                self.api.dataset_download_file(
                    dataset=f"{owner}/{dataset_name}",
                    file_name=filename,
                    path=self.download_dir,
                    force=False,
                    quiet=False
                )

                if os.path.exists(file_path):
                    self.downloaded_files.append(file_path)
                    logger.info(f"Successfully downloaded {filename} to {file_path}")
                    return file_path

                # Kaggle API may deliver the file wrapped in a .zip
                if os.path.exists(zip_path):
                    return self._extract_zip(basename, file_path, zip_path)

                raise DataSourceConnectionError(f"File {filename} was not downloaded successfully")
            except DataSourceConnectionError:
                raise
            except Exception as e:
                error_msg = str(e)
                if '403' in error_msg or 'Forbidden' in error_msg:
                    raise DataSourceConnectionError(
                        f"Cannot download file from dataset '{self.dataset}': 403 Forbidden. "
                        f"Visit https://www.kaggle.com/datasets/{self.dataset} to accept the dataset's terms and conditions."
                    )
                logger.exception(f"Failed to download file {filename} from dataset {self.dataset}")
                raise DataSourceConnectionError(f"Failed to download file {filename}: {e}")
    
    def connect(self, connection_details: Dict[str, Any]) -> None:
        """Establish a connection to a Kaggle dataset."""
        self.username = connection_details.get("kaggle_username")
        self.api_key = connection_details.get("kaggle_api_key")
        self.dataset = connection_details.get("kaggle_dataset")
        self.download_dir = connection_details.get("download_dir")
        csv_files_from_frontend = connection_details.get("kaggle_csv_files")
        
        if not self.dataset:
            raise DataSourceConnectionError("Kaggle dataset reference is required (format: owner/dataset-name)")
        
        if not self.download_dir:
            raise DataSourceConnectionError("Download directory is required for Kaggle connector")

        self._csv_handler = CsvFileHandler(build_csv_handler_config(connection_details))

        # Validate dataset format
        if '/' not in self.dataset or len(self.dataset.split('/')) != 2:
            raise InvalidInputError("Kaggle dataset must be in format 'owner/dataset-name'")
        
        # Authenticate with Kaggle
        self._authenticate_kaggle()
        
        # Use pre-fetched file list from frontend if available (avoids 403 errors)
        if csv_files_from_frontend:
            self._cached_csv_files = csv_files_from_frontend
            logger.info(f"Successfully connected to Kaggle dataset: {self.dataset} ({len(csv_files_from_frontend)} CSV files from frontend)")
            return
        
        # Try to pre-cache the file list to avoid issues later
        # If this fails, we'll just proceed and try again when needed
        try:
            owner, dataset_name = self.dataset.split('/')
            files = self.api.dataset_list_files(owner, dataset_name).files
            csv_files = [f.name for f in files if f.name.lower().endswith('.csv')]
            self._cached_csv_files = csv_files
            logger.info(f"Successfully connected to Kaggle dataset: {self.dataset} ({len(csv_files)} CSV files)")
        except Exception as e:
            error_msg = str(e)
            # If we get a 403, don't cache anything and let it fail later with a proper error
            if '403' not in error_msg and 'Forbidden' not in error_msg:
                logger.warning(f"Failed to pre-cache file list during connect: {e}")
            # For 403 errors, we'll try again later when list_tables is called
            logger.info(f"Connected to Kaggle dataset: {self.dataset} (file list not cached)")
    
    def disconnect(self) -> None:
        """Clean up downloaded files and close connection."""
        # Delete all downloaded files
        for file_path in self.downloaded_files:
            if os.path.exists(file_path):
                try:
                    os.remove(file_path)
                    logger.debug(f"Deleted downloaded file: {file_path}")
                except OSError as e:
                    logger.warning(f"Failed to delete file {file_path}: {e}")
        
        self.downloaded_files.clear()
        self.api = None
        self.username = None
        self.api_key = None
        self.dataset = None
        self.download_dir = None
        self._cached_csv_files = None  # Clear cache
        self._csv_handler = None
        logger.info("Disconnected from Kaggle dataset")
    
    def list_databases(self) -> List[Database]:
        """Return a single 'kaggle' database."""
        return [Database(name="kaggle")]
    
    def list_tables(self, database: str = None) -> List[Table]:
        """List CSV files in the dataset as tables."""
        if database and database != "kaggle":
            raise InvalidInputError(f"Invalid database '{database}'. Kaggle connector only supports 'kaggle' database.")
        
        csv_files = self._list_dataset_files()
        tables = [Table(name=self._sanitize_table_name(f)) for f in csv_files]
        return tables
    
    def list_columns(self, database: str = None, table: str = None) -> List[Column]:
        """List columns in a dataset file by downloading and inspecting with DuckDB."""
        if database and database != "kaggle":
            raise InvalidInputError(f"Invalid database '{database}'. Kaggle connector only supports 'kaggle' database.")
        
        if not table:
            raise InvalidInputError("Table name is required")
        
        # Find the original filename for this table
        csv_files = self._list_dataset_files()
        filename = None
        for f in csv_files:
            if self._sanitize_table_name(f) == table:
                filename = f
                break
        
        if not filename:
            raise InvalidInputError(f"Table '{table}' not found in dataset {self.dataset}")
        
        # Download the file
        file_path = self._download_file(filename)
        
        # Use DuckDB to inspect the CSV schema
        con = None
        try:
            con = duckdb.connect(database=':memory:', read_only=False)
            
            # Create a temporary view from the CSV
            safe_view_name = self.sql_dialect.quote_identifier(table)
            csv_reader_sql = self._csv_handler.build_reader_sql(file_path)
            create_view_sql = f"CREATE OR REPLACE TEMPORARY VIEW {safe_view_name} AS SELECT * FROM {csv_reader_sql};"
            logger.debug(f"Creating view with SQL: {create_view_sql}")
            con.execute(create_view_sql)
            
            # Describe the view to get column information
            describe_query = f"DESCRIBE {safe_view_name};"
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
            logger.exception(f"Error describing table {table}")
            raise DataSourceConnectionError(f"Failed to list columns for table {table}: {e}")
        finally:
            if con:
                con.close()
    
    def _build_duckdb_con(self) -> duckdb.DuckDBPyConnection:
        """Download all CSV files and return a DuckDB connection with views registered."""
        csv_files = self._list_dataset_files()
        for csv_file in csv_files:
            self._download_file(csv_file)
        con = duckdb.connect(database=':memory:', read_only=False)
        for csv_file in csv_files:
            table_name = self._sanitize_table_name(csv_file)
            file_path = os.path.join(self.download_dir, os.path.basename(csv_file))
            safe_view_name = self.sql_dialect.quote_identifier(table_name)
            csv_reader_sql = self._csv_handler.build_reader_sql(file_path)
            create_view_sql = f"CREATE OR REPLACE TEMPORARY VIEW {safe_view_name} AS SELECT * FROM {csv_reader_sql};"
            logger.debug(f"Creating view {table_name} from {csv_file}")
            con.execute(create_view_sql)
        return con

    def fetch_data_arrow(self, query: str) -> pa.Table:
        """Execute query and return an Arrow Table directly from DuckDB (preserves types)."""
        if not self.dataset:
            raise DataSourceConnectionError("Not connected to a Kaggle dataset")
        con = None
        try:
            con = self._build_duckdb_con()
            logger.debug(f"Executing arrow query: {query}")
            return con.execute(query).to_arrow_table()
        except Exception as e:
            logger.exception("Error executing arrow query on Kaggle dataset")
            raise QueryExecutionError(f"Failed to execute query: {e}")
        finally:
            if con:
                con.close()

    def fetch_data(self, query: str) -> Tuple[List[Dict[str, str]], List[Dict[str, Any]]]:
        """Execute query against downloaded Kaggle dataset files using DuckDB."""
        if not self.dataset:
            raise DataSourceConnectionError("Not connected to a Kaggle dataset")

        # Execute query using DuckDB
        con = None
        try:
            con = self._build_duckdb_con()

            # Execute the user's query
            logger.debug(f"Executing query: {query}")
            result_relation = con.execute(query)
            arrow_table = result_relation.to_arrow_table()

            # Extract columns and rows
            columns = []
            if arrow_table.schema:
                for i in range(len(arrow_table.schema)):
                    field = arrow_table.schema.field(i)
                    columns.append({'name': field.name, 'type': str(field.type)})

            rows = arrow_table.to_pylist()

            # Convert any Decimal types to floats for JSON serialization
            rows = process_query_result_data(rows)

            logger.debug(f"Query returned {len(columns)} columns and {len(rows)} rows")
            return columns, rows
        except Exception as e:
            logger.exception("Error executing query on Kaggle dataset")
            raise QueryExecutionError(f"Failed to execute query: {e}")
        finally:
            if con:
                con.close()
    
    def detect_foreign_keys(self, database: str) -> List[ForeignKeyRelationship]:
        """
        Detect potential foreign key relationships in Kaggle dataset by analyzing column names.
        
        Delegates to the shared naming-convention heuristic after gathering
        the column inventory for each table.
        
        Args:
            database: Database name (should be 'kaggle' or None)
            
        Returns:
            List of detected foreign key relationships
        """
        if database and database != "kaggle":
            raise InvalidInputError(f"Invalid database '{database}'. Kaggle connector only supports 'kaggle' database.")
        
        try:
            tables = self.list_tables(database)
            
            # Build a map of table -> columns
            table_columns: Dict[str, List[Column]] = {}
            for table in tables:
                try:
                    table_columns[table.name] = self.list_columns(database, table.name)
                except Exception as e:
                    logger.warning(f"Could not list columns for {table.name}: {e}")
                    continue
            
            return detect_foreign_keys_by_naming_convention(table_columns)
            
        except Exception as e:
            logger.warning(f"Error detecting foreign keys in Kaggle dataset: {e}")
            return []  # Return empty list on error, don't break existing functionality
