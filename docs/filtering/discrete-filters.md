# Discrete Filters

Discrete filters let you include or exclude specific values of a text or low-cardinality dimension.

---

## Adding a discrete filter

Drag any **Dimension** (text, category, or low-cardinality date) onto the **Filters** drop zone.  
A filter panel opens below the chart showing the distinct values in that field.

---

## Value lists: All vs Relevant

Each discrete filter has an **All | Relevant** control for its checkbox list (independent of Apply / the chart query):

| Mode | Option list |
|------|-------------|
| **All** (default) | Full column distinct values |
| **Relevant** | Distinct values constrained by **other discrete** filters’ current (draft) settings |

**Relevant changes only which values are visible, never which values are selected.** A value you checked
stays checked even when it drops out of the Relevant list, and it reappears (still checked) when you
switch back to **All** or relax the other filters.

- Switching mode refetches that filter’s list immediately — Apply is not required.
- In **Relevant** mode, editing another discrete filter’s draft selection refreshes this list (debounced).
  Unapplied (draft) sibling settings count, so you see the effect before pressing **Apply**.
- Select-all / “no effective restriction” siblings do not shrink other lists (same as chart query behavior).
- High-cardinality fields still use sampling + Query Regex; both honor sibling filters when Relevant.
- **Query Regex** is the one control that does rewrite the selection (it selects all matching values).

**JOIN note:** for a table-qualified field, both the value list and the distinct *count* resolve the field
to its source table and drop the JOIN, so that you see every distinct value of the column rather than only
the rows the JOIN matches. Sibling filters follow that rewrite: one on the *same* table applies normally,
while one on a *different* table is skipped rather than producing an error. A Relevant list on a JOIN is
therefore constrained only by siblings from its own table.

---

## Selecting values

- **Check** a value to include it.
- **Uncheck** a value to exclude it.
- Use **Select All** / **Clear All** buttons to toggle everything at once.

### Include or exclude

The **Exclude ticked** switch decides what the ticked values mean:

| Switch | Ticked values | Values not in the list |
|--------|---------------|------------------------|
| Off (default) | Kept — everything else is filtered out | Dropped |
| On | Removed — everything else is kept | Kept, including values that only appear later |

Turning the switch on or off keeps the ticked values and only changes their meaning. The filter chip reads
`(N selected)` when including and `(excluding N)` when excluding. In exclude mode the **All** checkbox
excludes every value shown, so the chart comes back empty. Query Regex ticks the matching values in either mode.

Changes are staged (no query runs yet). Click **Apply** to execute the filter and refresh the chart.

### Keep only and Exclude in the chart

Legends, pinned tooltips, category axes, facet headers and the data table offer **Keep only** and **Exclude** for their values. Both
take effect immediately and appear as a filter on the shelf:

- **Keep only** selects the values and replaces the previous filter on the field.
- **Exclude** adds the values to an exclusion list (**Exclude ticked** is on), so values that appear later are still
  shown. If the field already has a filter with selected values, the excluded ones are unticked there instead. The last
  selected value cannot be excluded this way.

On a category axis, click a category to select it. Ctrl/Cmd + click adds or removes one, Shift + click selects a range,
and a right-click opens the menu. On a tablet, every tap adds or removes a category and the actions appear next to the
axis. Escape or a click elsewhere clears the selection. With the keyboard, move with the arrow keys, select with Space
and open the menu with Enter.

On a facet header, a right-click opens the same menu for its value. On a tablet, tap the header and choose
**Filter and sort…**.

---

## Pattern mode (SQL LIKE)

Every discrete filter has a **Pattern mode** switch next to **Respect other filters**. Turning it on
replaces the checkbox list with a single SQL `LIKE` pattern:

| Control | Effect |
|---------|--------|
| Pattern field | `%` matches any sequence, `_` matches one character — e.g. `Mr.%`, `%acme%` |
| Case-sensitive / Case-insensitive | `LIKE` vs `ILIKE` |
| Keep matches / Exclude matches | `LIKE` vs `NOT LIKE` |

A pattern filter stores a rule instead of a value list, so it keeps working when the underlying data
changes or when a saved snapshot is opened against a different dataset — unlike a checkbox selection,
which is pinned to the exact values that existed when it was saved.

Switching back to the value list restores the selection you had before; the pattern is remembered too,
so you can toggle between the two without losing either.

---

## Searching for values

Type in the **search box** at the top of the filter panel to narrow down the value list. The search is case-insensitive and matches any substring.

**Regex search** — prefix your search term with `/` to use a regular expression. For example:  
`/^product_[AB]` matches all values starting with `product_A` or `product_B`.

---

## Values loading on demand

For large datasets with many distinct values, the filter list loads lazily — initially showing the first N values. Scroll down or search to load more.

---

## Removing a filter

Click the **×** on the filter pill in the filter bar, or drag the field off the Filters drop zone.
