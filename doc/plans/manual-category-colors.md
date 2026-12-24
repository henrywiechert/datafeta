# Manual colors for discrete values, stable automatic colors

**Status (Dec 25, 2026):** committed (b77ec8d9). The color assignment switch below is implemented, not committed. State of Dec 21: Unit tests and the full frontend suite pass (225 suites, 2436 tests); type check and lint are clean. Claude checked it in the browser on a test CSV; the user has not confirmed it yet. The open items are at the end.

## Problem

A discrete color field took its colors from the position of each value among the values *in the current result*. Filtering a value out shifted the colors of every value sorted after it. There was no way to give a value a color of its own.

## Decisions (user, Dec 20, 2026)

- Manual colors are stored **per sheet** (not per field across sheets).
- Automatic colors follow **rule C**, "stable first, fix collisions":
  1. Each value has a palette slot: its position among *all* values of the field, unfiltered.
  2. Among the visible values, a value keeps the color of its slot unless an earlier value (lower slot) already uses it. Then it takes the first palette color no visible value uses.
  3. Manual colors win, and automatic colors avoid the manual colors of visible values.
- No legend marker for manual colors, for now.
- The user manual is updated later, together with the other pending manual work.

Rejected for automatic colors:

| Option | Why not |
|---|---|
| A. Keep assigning from the result | Colors shift when filtering, which was the problem |
| B. Stable only for fields with ≤ 10 values | Gives up stability for the fields where it matters (countries, products) |

Added on Dec 21 after the user hit shifting colors on a field with more than 1000 values: above the listing limit, a **hash of the value** is its slot. Raising the limit instead was not chosen: it costs a large query and still fails for fields with millions of values, while palette order means little for such fields.

## Color assignment per sheet (user, Dec 25, 2026)

Rule C surprised the user: a chart with only Germany and Italy was drawn in the tenth and eighth color of Tableau 10. `categoryColorOrder` (sheet state) now chooses:

- `palette`, the default for new sheets: slots are the positions among the values shown. `useColorValueDomain` is not asked for the full list, so there is one query less per field.
- `stable`: rule C as decided on Dec 20. Sheets without the setting get this one on load (`VisualizationProvider`), so their colors do not change.

Manual colors win in both. The switch is in the scheme menu of the Color field; Measure Names have none, because they are always in palette order. **Edit colors…** lists only the values in the chart in palette order. The scheme menus now show all colors of a scheme, not only the first eight.

## As built

### Engine

`frontend/src/observable-plot-generator/utils/categoryColors.ts`:

- `assignCategoryColors(visible, palette, { manual, allValues })` returns one color per visible value (rule C).
- Slots: position in `allValues` when it is a list; FNV-1a hash of the value key when `allValues` is `'too-many'`; position among the visible values when it is `null` (still loading, query failed, or a field that cannot be listed). The last case is the old behavior.
- `categoryValueKey(value)`: the key manual colors are stored under. `null`/`undefined` → `__NULL__`, dates → ISO string, everything else → `String(value)`. A number and the same text (`3`, `"3"`) are one key.
- `compareCategoryValues`: the domain sort order, shared by axes, facets and legends. It moved on to `utils/categoryOrder.ts` on Dec 24.

`deriveColorScaleInfo` (`colorSchemeUtils.ts`) applies it for a categorical field when `ColorChannel.categories` belongs to that field (`fieldKey` = result column) and has a value list or manual colors. The range then has one entry per domain value. Without them the range is the plain palette, as before, so charts without per-value colors are unchanged.

### Data flow

- `ColorChannel.categories?: CategoryColors` (`types/channels.ts`): `{ fieldKey, manual, allValues }`.
- `useChannels` adds `fieldKey` and the sheet's manual colors for a discrete color field; `useChartPipeline` adds `allValues` from `useColorValueDomain`.
- The channel is passed on in every place that rebuilds it: `useChartGeneration` (context), `observablePlotGenerator`, `configBuilder` (encoding and shared domains), `facetDomainContext` / `computeSharedDomainsForFaceting` (new last parameter), `coreGridGenerator` (shared scale and the per-cell color). Before the per-cell fix, scatter charts ignored per-value colors because they derive their own scale.
- The chart cache key (`computeChartConfigHash`) includes the manual colors and the size (or state) of the value list.

### Full value list

`frontend/src/hooks/useColorValueDomain.ts` with the store `frontend/src/stores/colorValueDomainStore.ts`:

- One distinct-values query per data source and field (`apiService.getDistinctValues`, unfiltered, limit 1001), shared by all sheets and dashboard tiles. The store is cleared on connect/disconnect (`resetBus`).
- More than 1000 values → `'too-many'` (hashed slots). Query error → `null`.
- Not fetched for: continuous fields, synthetic fields (Measure Names), aggregated measures, full timestamps without a date part.

### State

- `VisualizationState.categoryColors: Record<resultColumn, Record<valueKey, color>>`, persisted per sheet and undoable (`PERSISTED_STATE_KEYS`).
- Actions `SET_CATEGORY_COLORS` (`{ fieldKey, colors }`, a `null` color removes the entry) and `RESET_CATEGORY_COLORS` (`{ fieldKey }`).

### UI

- **Legend:** the right-click menu of the color legend has **Color…** below Keep only / Exclude. It applies to all selected values. `CategoryColorPicker` offers the scheme's colors, a hex field with a native color input, and "Back to automatic". The legend derives its swatches with the same categories, so it matches the chart. Each change records an undo point.
- **Color panel:** the scheme popover of a discrete Color field ends with **Edit colors…**. `CategoryColorsDialog` lists all values (or only the chart's values when the field has too many to list, with a note), each with its color, "auto" or "manual", a reset button, and "not in data" for manual colors of values that are gone. It has a search box and **Reset all**.

### Tests

- `categoryColors.test.ts`: slots, collisions, manual colors, missing values, hashed slots (removing a value in the middle moves at most the value that collided with it), and `deriveColorScaleInfo` with categories.
- `encodingReducer.test.ts`: the two new actions.
- `ChartArea.test.tsx`: mocks for `useColorValueDomain` and `useRecordUndoPoint` (the test mocks each context of `ChartArea`).

### Checked in the browser (Claude, Dec 20–21)

On a CSV with 15 categories (`C01`…`C15`): after "Keep only C02, C11", C02 kept orange and C11 took blue (its slot; the old code colored C02 blue). Setting C02 to blue moved C11 to orange. Reset, hex input, undo and redo worked; `categoryColors` was saved in the sheet; no console errors. On the user's ClickHouse field `dlFdSchedData.tbSize` (more than 1000 values) the legend showed hashed colors after the change; removing a value there was not tried.

## Open

1. **User check:** the user has not confirmed the feature, nor the hashed colors on the large field.
2. **First render:** the chart can draw before the value list arrives. If that first view is already filtered, colors change once when the list loads.
3. **"Fix current colors":** offered, not decided. A button in the dialog would save every value's current automatic color as manual, so scheme changes or new data no longer move them.
4. **Value list refresh:** the list is kept until connect/disconnect. "Refresh metadata" does not clear it, so new values after a data change get the first free colors until then.
5. **Not covered:** region fill and facet background colors, full timestamps as a color field (old behavior), Measure Names (the per-measure color override still wins).
6. **Dashboard:** "Color…" in a tile legend writes the tile's sheet; not checked in the browser.
7. **Picker:** a "recently used" row was in the UI proposal; not built.
8. **User manual:** later, with the other pending manual work.

Found on the way, not touched: `ShapeSetDialog.test.tsx:54` fails lint (`testing-library/prefer-find-by`).
