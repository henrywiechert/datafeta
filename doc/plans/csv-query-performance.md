# CSV query performance

**Status (Dec 20, 2026):** implemented, committed (e278bbcf) and checked by the user in the browser. The open items are at the end.

## Problem

On `us_accidents_march23` (7.7M rows, 3 GB CSV), each map zoom step took 2.6 s on the server:

- `FileConnector` read the CSV through a `read_csv_auto` view, so every query parsed the text again (~1 s).
- The optimizer's `DuckDBEstimator` scanned the table (~1 s); only the debug panel uses it.

## As built

### CSV converted to Parquet when the file is connected

`CsvFileHandler.open()` in `backend/connectors/file_handlers/csv_handler.py`:

1. It writes `<upload>__csv.parquet` once (`derived_path(path, "csv")`). Queries read the Parquet file. Like the JSON and workbook conversions, this is a generated file and is deleted on disconnect.
2. Column types are detected from a sample of rows and passed to the reader as `columns=` (`build_reader_sql(columns=...)`). Each bind of a reader with `sample_size=-1` rescans the file (~37 s each), so the types are detected only once.
3. If a later row does not fit the sampled types (e.g. a timestamp with fractional seconds), the conversion runs again with types detected from the whole file.
4. If that fails too, the table reads the CSV on every query as before. Queries that don't touch the bad column keep working.
5. If the user chose "full" sampling, only the whole-file attempt runs.

**Measured on the 3 GB file:**

| Case | Time |
|---|---|
| Connect, clean CSV | 3.6 s |
| Connect, with the whole-file retry | 43 s |
| Map query | 0.26 s (was 2.6 s) |

Peak memory is ~4.6 GB during the whole-file type detection.

**Decided against:** dropping the explicit `dateformat`/`timestampformat` for DuckDB's defaults. DuckDB would then guess non-ISO dates (mm/dd vs dd/mm). Today such columns stay VARCHAR.

### Loading progress

**Backend:**

- Connect and add-files run inside `service.tracking_load_progress()`.
- The state is a `LoadProgress` (`backend/utils/load_progress.py`) on `ConnectionStateManager.load_progress`, served by `GET /connect/progress`.
- The CSV conversion reports DuckDB's `query_progress()` while it runs (`_execute_reporting_progress`).

**Frontend:**

- `apiClient` reports the upload percent through XHR, but only when the caller passes `onUploadProgress`; other callers still use `fetch`.
- After the upload, `useFileLoadProgress` polls the endpoint. `FileLoadProgressPanel` shows the progress on the connect page (`DataSourceSelectionPage`) and for add-files (`CompactMetadataSelector`).

**Not covered:**

- The connect in the restore dialog (`App.tsx`) shows no progress.
- The workbook and JSON conversions accept `report` but don't call it.

## Open

1. **Estimator scan:** it is probably cheap now that it reads Parquet. Measure it again before changing it.
2. **Columns that can't be read:** when a column can't be decoded later, show it greyed out, with a tooltip that says why. Requested by the user, not built.
3. **Kaggle connector:** it still reads its CSVs on every query.
4. **Memory:** connecting uses ~4.6 GB at peak for a 3 GB file.
5. **Time zones:** after a whole-file retry, `Start_Time` came out as `TIMESTAMP WITH TIME ZONE` and shows a local offset (+02). Check how the frontend displays it.
