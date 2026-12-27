# Bins and histograms

**Status (Dec 27, 2026):** proposals approved by the user. Steps 1 and 2 are committed, step 3 is done, not committed.

## Problem

- Clicking existing bins opened the SQL editor. Saving there turned them into a plain text column.
- The dialog showed the range and three example bins, but no distribution.
- The suggested width was too coarse for large tables: 10,000 for a field where the user chose 2,000.
- Bins without rows are missing in the chart, so gaps in the data disappear.
- With a fractional width, values on an edge were counted in the wrong bin (0.3 in the bin of 0.2), and bins had values like 0.30000000000000004.
- A histogram takes several manual steps: create the bins, drag them to X, drag a field to Y, set it to count.

## Decisions

Decided by the user (Dec 26, 2026):

- **A dialog, not a control on the chip.** Changing the width on a chip would run the chart query for each step and change every sheet that uses the bins.
- **Bins are labelled as ranges** (`20–30`), shortened to the start when space is tight.
- **Not now:** custom edges (`0–18, 18–35`), logarithmic bins, bins with equal row counts, outliers collected in the last bin.

Proposed and approved with it:

- The preview shows the rows of the chart (with a JOIN or UNION), without filters. It does not use the Quick View endpoint, which reads the table of the field and not the joined rows.
- Histograms keep the category axis, so facets, selection and lines keep working. A numeric axis would need a new chart type.

## Steps

Each step is usable on its own and is committed by the user before the next one starts.

1. **Dialog (done):** one dialog for creating and editing, live histogram, better suggestion, tidy values and right bins for fractional widths, user manual. How it works: `frontend/src/components/VirtualColumns/VIRTUAL_COLUMNS.md`.
2. **Histogram in the chart (done):** bins without rows, range labels, narrower bars with many bins. Bars without gaps were built and taken out again (user, Dec 27, 2026): the size sets the thickness as in any other bar chart. Up to 500 bins are filled, more only if at least half of them have rows; otherwise a note says how many are missing. How it works: `frontend/src/components/VirtualColumns/VIRTUAL_COLUMNS.md`.
3. **"Show as histogram" in the field menu (done):** creates bins with the suggested width, puts them on X and the count on Y. The fields there are replaced, the rest of the sheet stays. Bins the field already has are used again, so a width chosen by the user is kept. If no width can be suggested, the dialog opens. How it works: `frontend/src/components/VirtualColumns/VIRTUAL_COLUMNS.md`.

## Known limits

- Bins of calculated columns are not possible: the backend does not allow a virtual column to refer to another one.
- Renaming bins does not rename them in charts, as for all virtual columns. The dialog says so.
- A field that contains NaN has no known range, so there is no preview, only a width entered by hand.
- Legends, filters and the data table show the start of a bin, not its range.
- Heatmaps over bins do not show empty bins.
- Undo of "Show as histogram" leaves the new bins in the Fields panel: virtual columns are not part of the undo history.
- One far outlier makes the suggested width too coarse: there are at most 100 bins over the whole range.
