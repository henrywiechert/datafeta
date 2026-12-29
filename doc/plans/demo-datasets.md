# Sample datasets with ready-made sheets

**Status (Dec 29, 2026):** all steps are committed and pushed in the three repositories, and the samples are live (Henry, Dec 29). Open: the ClickHouse container and volume on the server (step 6, by hand), and the toolbar tips of step 5, which wait.

## Problem

- The hosted demo offers one dataset (Penguins, in ClickHouse) and opens it without any chart.
- A further dataset needs ClickHouse tables, JSON in `.env` and a snapshot copied to the server. None of it is versioned or tested with the app.
- The start page shows the samples as small buttons with the description in a tooltip, and hides them once connected.

## Decisions (Henry, Dec 28)

1. Samples are files shipped with the app and opened with DuckDB. The earlier route for samples in a ClickHouse server is removed (`DEMO_DATASETS_JSON`, `DEMO_CLICKHOUSE_*`).
2. Samples also appear in self-hosted and desktop installs, below the connection form. `DEMO_DATASETS_ENABLED=false` turns them off.
3. Real data only (Dec 28). Dropped for that: the synthetic server monitoring dataset, and the extended Penguins dataset on Kaggle, whose author calls it artificial.

## Design

One folder per sample in `backend/demo_datasets/`:

| File | Content |
|---|---|
| `*.parquet` | one table per file, named after the file |
| `dataset.json` | label, description, feature tags, primary table |
| `config.json` | a configuration exported from the app: the sheets |

- `backend/demo_datasets/__init__.py` lists the samples in display order and reads the folders.
- `POST /demo/datasets/{id}/connect` opens the files in place (nothing is copied or deleted) and returns the configuration.
- The saved connection keeps the sample's id (`demo_dataset`). Reopening such a configuration reconnects to the sample instead of asking for a file.
- Explanations are the sheets' own Markdown captions: what the chart shows and what to try. No separate tour.
- Demo mode shows the cards first, then "Or use your own file". Other installs show them below the form, folded into one line until one is open (Henry, Dec 29: they should not disturb people with their own data). They stay while connected. Opening one asks first if other data is connected, but not when going from one sample to the next, so changes to a sample are lost there unless saved.

## Datasets

| Dataset | Shows | Licence | State |
|---|---|---|---|
| Penguins | scatter, colour, facets, trend lines, box plot, beeswarm, histogram | CC0, checked | done |
| Flights (nycflights13) | timelines, joins, calculated columns, heatmap, running total, filters, dashboard | CC0, checked; without its `airports` table (ODbL) | done |
| Earthquakes (USGS) | map, binned map, calculated column, histogram, event lines, links in tooltips | public domain, checked; without nine ISC-GEM events | done |

## Steps

1. Penguins end to end: files, endpoint, cards, sheets, tests, manual.
2. Flights. Done Dec 28.
3. Earthquakes. Done Dec 28. Shows events as lines; bands (phases) still need a real dataset.
4. Links such as `app.datafeta.io/?demo=flights`. App, manual and website done Dec 28. Publish the website after the app is deployed.
5. Hints on how to use the app, in every install, no pop-ups or tour:
   - **? → Chart controls**, the same list in the manual, and three steps on an empty sheet: done Dec 28.
   - One tip at a time in the toolbar (zoom, pin a point, legend, categories; gone once closed or used): waits until Henry has seen whether visitors still get stuck.
6. Take ClickHouse off the demo server (decided by Henry, Dec 28: not needed any more). Removed from the files in `datafeta-infra` (b7b4bea). On the server, after the samples are deployed and work: stop the container, then delete its volume and `/opt/datafeta-data/demo-datasets`. The app code for samples in ClickHouse is removed too.

## Adding a sample

1. Create the folder with the Parquet files and `dataset.json`, and add the id to `BUNDLED_IDS`.
2. Open the sample in the app, build the sheets, then **File → Export to File**.
3. Save the export as `config.json`. The tests check that it loads and that every field exists.

Notes:

- The configuration can be short: missing settings get their defaults when it loads.
- Category charts (box plot, beeswarm) are narrow with few categories. The band thickness (`bandThicknessScale`, at most 3) widens them.
- Calculated columns know no `IS NULL`: compare with a number instead, empty values then go to `ELSE`. One broken expression fails every query of the sample.
- Try every "Try it" in the captions once. Color sits in the closed **Field Overrides** section, so say so.
