# Data Source Reference

Connector-specific notes and configuration options.

---

## Architecture diagram

Open the backend data source + plugin architecture diagram:

- [`backend-data-source-architecture.html`](backend-data-source-architecture.html)

---

## CSV Files

| Option | Default | Notes |
|---|---|---|
| Delimiter | `,` | Use `\t` for TSV; any single character works |
| Decimal separator | `.` | Set to `,` for European locale files |
| Date format | `%Y-%m-%d` | Strftime pattern for date columns (e.g. `%d.%m.%Y`) |
| Timestamp format | `%Y-%m-%d %H:%M:%S` | Strftime pattern for timestamp columns |
| Type inference sample | `1000` rows | Rows DuckDB samples to detect column types; optional full-dataset scan |
| Header detection | Automatic | First row is used as column names |
| Supported extensions | `.csv`, `.tsv`, `.txt` | Any plain-text delimited format |

**Multiple files:** You can load several CSV files as if they were one table. All files must have the same column structure. Use the **Add more files** icon in the header of the **Data Source** card to add files to an existing CSV connection.

---

## JSON / NDJSON / JSONL Files

Upload JSON files alongside CSV and Parquet in the same **File** connection type.

| Supported extension | Format |
|---|---|
| `.json` | JSON array of objects (`[{…}, {…}]`) or single JSON object — auto-detected |
| `.ndjson` | Newline-delimited JSON — one object per line |
| `.jsonl` | Same as NDJSON |

**Automatic flattening:** Nested structures are expanded on load so every field is directly usable as a column:

| Source type | Result columns |
|---|---|
| Plain scalar (string, number, …) | Passed through unchanged |
| Nested object `{"a": {"x": 1, "y": 2}}` | `a__x`, `a__y` |
| Array of scalars `{"tags": ["a","b"]}` | `tags__index` (1-based position), `tags` |
| Array of objects `{"events": [{…},{…}]}` | `events__index`, `events__field1`, `events__field2`, … |

The flattened data is materialised as Parquet internally so all queries run at full columnar speed — no re-parsing on each query.

**Single-object files that wrap one array** (e.g. Chrome Trace Format, where all records live inside one top-level array, or an API response with `data` and `total`) load as one table. The outer object's other fields are repeated on every row produced by the array UNNEST.

**JSON documents:** any other single-object file (several top-level arrays, or more than 64 KB of other content, such as a git statistics report) is split into **sections**, one table per top-level key, chosen in the **Select Sections** dialog:

| Section value | Table rows |
|---|---|
| Object `{"churn": {"a.h": 3, "b.h": 5}}` | One per key: `key`, `value` (or the value's fields as columns) |
| Nested object of objects `{"author_files": {"ada": {"a.h": 3}}}` | One per inner key: `key`, `key_2`, `value` when the inner objects have many distinct keys (200+ together); otherwise the inner keys become columns |
| Array `{"tags": [{"name": "v1"}, …]}` | One per element: `index` (1-based), the element's fields (or `value`) |
| Top-level scalars `{"total": 42, …}` | Collected into one `summary` row |

Tables are named after the section, e.g. `authors` (or after the file when only one section has data), and get a `_source_file` column — see [Several files of the same kind](#several-files-of-the-same-kind). Empty sections are listed but cannot be selected. Saved workspaces remember which sections were loaded.

**Record types:** records (NDJSON, or a JSON array of objects) that interleave kinds of record told apart by a field — such as `{"record": "session", …}`, `{"record": "interval", …}` in a trace stream — load one table per **record type**, chosen in the same dialog. Each table holds only its own kind's columns instead of one sparse table with all of them. A field qualifies when nearly every record (90%) carries it as a short text with at most 20 repeating values (`type`, `record`, `kind`, `event`, … are preferred), and the kinds really differ in shape: on average each kind uses at most three quarters of all fields. Log lines split by level, which share their fields, stay one table. Records without the field go to an `other` table. Tables are named after the record type, e.g. `interval`, and get a `_source_file` column. Workspaces saved before record types were introduced still load such a file as one table.

**Keys are data:** object keys that differ only in letter case (`onlineConfig/x.hpp`, `onlineconfig/x.hpp`) are kept apart — such objects load as key → value maps. They are rejected with a clear error only when their values have incompatible types.


### Several files of the same kind

Tables of multi-part files — workbook sheets, JSON sections and record types — are named after the part, not the file: a trace stream gives `session`, `interval` and `mark`. Load several such files (or add them later with **Add more files**) and the same part of every file goes into **one** table, with a `_source_file` column holding the file name each row came from:

| `interval` | `startNs` | `_source_file` |
|---|---|---|
| 3616 | 361600000000 | `run1.jsonl` |
| 3616 | 361600000000 | `run2.jsonl` |

- **Compare files** by using `_source_file` like any field: on color, as facet rows or columns, or as a filter.
- **Field names stay short** (`interval.startNs`, `mark.name`) and do not depend on file names, so a saved view works with any files of the same kind — see [Export & Import](../saving-sharing/export-import.md#swapping-the-data-source-same-schema).
- **Joins stay within one file:** a join between such tables also matches `_source_file`, so a mark of one file never joins an interval of another. Keys need only be unique per file.
- **Columns are matched by name;** a column missing in one file is empty for its rows.
- Parts are only combined when they look alike: at least half of their columns in common, and no column holding nested data of different types. Otherwise the second file's part gets its own table (`sheet1_2`), so two unrelated `Sheet1` stay apart.
- Single-table files (CSV, Parquet, a plain JSON array) keep the file name as table name and get no `_source_file` column; combine them with a [union](../advanced/joins.md) instead.

---

## Excel Files

Upload Excel or OpenDocument workbooks alongside CSV, Parquet and JSON in the same **File** connection type. Each selected sheet becomes its own table.

| Option | Notes |
|---|---|
| Supported extensions | `.xlsx`, `.xlsm`, `.xls` (legacy), `.xlsb`, `.ods` |
| Sheet selection | **Select Sheets** dialog when a workbook has more than one usable sheet |
| Skipped sheets | Hidden and very-hidden sheets, chart sheets, and sheets without data |
| Table names | The sheet name, e.g. `orders` (with a `_source_file` column); the workbook name when it has a single usable sheet |
| Password-protected workbooks | Not supported |

**Header detection:** The header is the first row that is at least half as wide as the widest of the first rows and is mostly text. Report-style title rows and blank lines above it are skipped. If the first wide row is numeric, the sheet has no header and columns are named `column_1`, `column_2`, …. Empty header cells become `column_N`, and duplicate names get `_2`, `_3` suffixes (case-insensitively, as column names are case-insensitive in queries).

**Column types** are inferred from every cell of the column, not a sample:

| Cells in the column | Column type |
|---|---|
| Whole numbers only | Integer |
| Numbers with decimals | Double |
| Dates only | Date |
| Dates and date-times | Timestamp |
| Times of day | Time |
| Durations | Double (seconds) |
| `TRUE` / `FALSE` | Boolean |
| Anything mixed (e.g. numbers and text) | Text — whole numbers are written without `.0`, so no value is lost |

**Dates stored as text:** Exports often write dates as text (e.g. `10/04/2026 22:00`) rather than as Excel date cells. Such a column becomes a timestamp or date when every text value matches the **Timestamp Format** or **Date Format** chosen under **Advanced Excel Options** (the same settings as for CSV; the timestamp format is tried first). If a single value does not match, the column stays text. Because `10/04/2026` is October 4 as `MM/DD/YYYY` but April 10 as `DD/MM/YYYY`, pick the format that matches your export. Real Excel date cells load as dates regardless of the setting.

Empty cells, Excel error values (`#DIV/0!`, `#N/A`, …) and the text values `NULL`, `null`, `NaN`, `nan`, `N/A`, `n/a`, `NA` are read as NULL (the same tokens as for CSV). Fully empty rows are dropped.

**Formulas:** Workbooks store the last calculated value of every formula, and that value is what is loaded. Files generated by scripts sometimes contain formulas without a saved value; those cells are empty.

**Performance:** Each selected sheet is converted to Parquet once when connecting, so queries run at columnar speed. Converting very large sheets takes a few seconds per 100k rows.

**Saved workspaces** remember the selected sheets per workbook file name. When you restore one and select the workbook again, the same sheets are loaded without asking; if a saved sheet no longer exists, the connection fails with a message listing the available sheets.

---

## SQLite Database Files

Upload a single SQLite database file; every table and view inside it becomes queryable.

| Option | Notes |
|---|---|
| Supported extensions | `.sqlite`, `.sqlite3`, `.db` |
| Files per connection | One — a single file already contains the whole schema |
| Access mode | Read-only; the uploaded file is never modified |
| Joins | Declared `FOREIGN KEY` constraints are used directly |

**Joins:** Because SQLite records real foreign keys, joinable tables are suggested from the schema
instead of from column-name heuristics. Databases created without FK constraints (a common export
shape) fall back to the same naming heuristic used for CSV and Kaggle sources.

**Column types:** SQLite columns are dynamically typed, so the *declared* type decides how a column
is read:

| Declaration | Read as |
|---|---|
| `TIMESTAMP`, `DATE`, `TIME` | Datetime column (usable on datetime axes and filters) |
| Dates stored as `TEXT` or epoch `INTEGER` | Text / number — convert with a [virtual column](../advanced/virtual-columns.md) |
| `BOOLEAN` | Number (`0` / `1`) |
| No type at all (e.g. `CREATE TABLE t (note)`) | Text |

**Requirements:** Queries run through DuckDB's `sqlite` extension. The server downloads it once and
caches it; on a fully offline server, pre-populate the DuckDB extension cache.

---

## Compressed Files

File and SQLite uploads may be compressed. They are decompressed once on upload, then handled exactly like the plain file.

| Format | Extensions | Naming |
|---|---|---|
| gzip | `.gz`, `.gzip` | Keep the inner extension: `sales.csv.gz`, `shop.db.gz` |
| bzip2 | `.bz2` | `events.jsonl.bz2` |
| xz | `.xz` | `data.parquet.xz` |
| Zstandard | `.zst` | `sales.csv.zst` |
| Zip | `.zip` | Any name; the file types inside the archive are what count |

**Zip archives:** For **File** connections, every supported file in the archive (CSV, Parquet, JSON, Excel) becomes its own table — a workbook one per selected sheet — named after the file inside the archive. Folders are flattened, and other files (README, `__MACOSX/`, dotfiles) are ignored. For **SQLite**, the archive must contain exactly one database file.

**Limits:** The compressed upload is capped at 1 GB, like any other upload. Its decompressed contents may total up to 10 GB.

---

## ClickHouse

| Option | Default | Notes |
|---|---|---|
| Host | `localhost` | Hostname or IP of the ClickHouse server |
| Port | `8123` | HTTP interface port (not the native TCP port 9000) |
| Username | *(empty)* | Leave blank for anonymous access |
| Password | *(empty)* | |
| Database | *(from browser)* | Select after connecting |

DataSlicer uses the ClickHouse **HTTP interface**. Make sure port `8123` (or your configured HTTP port) is accessible from the DataSlicer server.

---

## InfluxDB

| Option | Default | Notes |
|---|---|---|
| Server URL | `http://localhost:8086` | InfluxDB 1.8, or 2.x (its v1 compatibility API answers InfluxQL) |
| Authentication | None | Username/password, or an API token on 2.x. 2.x also accepts the token as the password |
| Verify TLS certificate | On | Shown for `https://` URLs; turn off for self-signed certificates |
| Database | | A 1.8 database, or a 2.x bucket with a [DBRP mapping](https://docs.influxdata.com/influxdb/v2/query-data/influxql/dbrp/) |
| Measurements | All | Pick a subset with **Load measurements** |
| Time range | Last 7 days | Last *N* (`s`, `m`, `h`, `d`, `w`), Between two UTC times (end optional), or All time |

**How it works:** At connect time each selected measurement is read once over InfluxQL (chunked
responses, so the server's row limit cannot truncate the result) and stored in a DuckDB table in
a session-scoped file on the server. Every query then runs in DuckDB, so joins, unions, virtual
columns and all chart types work as for file sources. The file is deleted on disconnect.
Reconnect to pick up newer points.

**Table and column mapping:**

| InfluxDB | DataSlicer |
|---|---|
| Measurement | Table. Characters other than letters, digits and `_` become `_` (`disk.io` → `disk_io`) |
| `time` | `time` — a UTC timestamp, truncated from nanoseconds to microseconds |
| Tag key | Text column. A tag that shares its key with a field is named `<key>_tag` |
| Field key (`float`, `integer`, `unsigned`, `boolean`, `string`) | `DOUBLE`, `BIGINT`, `UBIGINT`, `BOOLEAN`, `VARCHAR` |
| Field written with different types in different shards | Numbers only → `DOUBLE`; otherwise `VARCHAR` |

Only the default retention policy of the database is read. Credentials are used for the session
only; saved configurations keep the URL, username, database, measurements and time range, and ask
for the password or token again on restore. The restore dialog can also switch to another database,
measurement selection (**List databases**, **Load measurements**) or time range; sheets keep their
fields, so the measurements they use must exist there.

| Variable | Default | Description |
|---|---|---|
| `INFLUXDB_MAX_ROWS` | `50000000` | Maximum points loaded per connection, across all measurements |

---

## Hive / Parquet

| Option | Notes |
|---|---|
| Partition files | Select all partition files or the top-level folder |
| Lazy loading | Only partitions needed for the current query are read |

Large Parquet datasets work best when partitioned by a common dimension (e.g. date). Use a filter on the partition key as a first filter to avoid scanning all partitions.

---

## Kaggle

| Option | Notes |
|---|---|
| Kaggle username | Your Kaggle account username |
| API key | Generate one at [kaggle.com/settings](https://www.kaggle.com/settings) under "API" |
| Dataset identifier | Format: `owner/dataset-name` (from the Kaggle URL), e.g. `zillow/zecon` |

Credentials are entered in the connection form, used only for that session, and never persisted or exported. No server-side configuration is required (uses the [Kaggle Public API](https://www.kaggle.com/docs/api)).

CSV and Parquet files in the dataset are downloaded to a session-scoped temporary directory on the server, queried via DuckDB, and removed on disconnect.

**CSV parsing:** Kaggle datasets are read as CSV via DuckDB. Use **Advanced CSV Options** on the connection form (delimiter, decimal separator, date/timestamp formats, type inference sample size). These settings apply **connection-wide** to every CSV file in the dataset—the same options as [CSV Files](#csv-files) above. If a single file in a dataset uses a different date format, adjust that file outside DataSlicer or use a different dataset connection.

---

## HuggingFace

| Option | Notes |
|---|---|
| Dataset | Dataset ID, e.g. `stanfordnlp/imdb`. Search by keyword in the form or type it manually |
| Splits | Optional: select specific config/split combinations to load (defaults to all available) |
| Access token | Optional: a HuggingFace [User Access Token](https://huggingface.co/settings/tokens) with at least `read` scope. Required for gated or private datasets |

Datasets are queried directly as remote Parquet shards served by the [Hugging Face Dataset Viewer](https://huggingface.co/docs/dataset-viewer/en/parquet). DuckDB's `httpfs` extension streams them on demand, so no full download is required. Each selected split becomes a queryable table in the workspace.

Splits whose Parquet files exceed the size limit are shown with a warning and cannot be selected. The limit is configurable on the server:

| Variable | Default | Description |
|---|---|---|
| `HF_MAX_SPLIT_BYTES_MB` | `500` | Maximum allowed Parquet size (in MB) per split |
