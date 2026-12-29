# Sample datasets

Each folder is one sample on the start page: Parquet files (one table each), `dataset.json` (card text
and primary table) and `config.json` (the sheets, exported from the app). How to add one:
[doc/plans/demo-datasets.md](../../doc/plans/demo-datasets.md#adding-a-sample).

## Sources

- **penguins**: [palmerpenguins](https://allisonhorst.github.io/palmerpenguins/) 0.1.1 by Allison Horst,
  Alison Hill and Kristen Gorman, CC0 1.0. Data collected by Dr. Kristen Gorman and the Palmer Station LTER.
  Changes: columns renamed, `NA` stored as empty values, the year stored as text.
- **flights**: [nycflights13](https://nycflights13.tidyverse.org/) 1.0.2.9000 by Hadley Wickham and Posit Software, CC0.
  Flights and airlines come from the US Bureau of Transportation Statistics, planes from the FAA aircraft registry, and
  weather from airport stations via the Iowa Environmental Mesonet. Changes: columns renamed, some left out, wind rounded to
  0.1 mph, times stored as local time (one of the two 1 a.m. hours of November 3 dropped), "Inc." and "Co." cut from
  airline names. The package's `airports` table is **not** included: it comes from OpenFlights, whose data is under the
  Open Database License.
- **earthquakes**: [ANSS Comprehensive Earthquake Catalog](https://earthquake.usgs.gov/data/comcat/), courtesy of the
  U.S. Geological Survey, US public domain. Earthquakes of magnitude 5.5 and up from 2000 to 2025, downloaded on
  2026-12-28. Changes: columns renamed and rounded, some left out; `Region` is the last part of the USGS place text,
  tidied; `Strongest earthquakes` names those of magnitude 8.8 and up. Nine events from the ISC-GEM catalogue are
  **not** included, as it has a licence of its own.
