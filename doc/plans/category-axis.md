# Category axis: select, format and order categories at the axis

**Status (Dec 25, 2026):** plan approved by the user. Steps 1 to 6 are done, and the documentation of step 7 along the way. Taps on a real tablet (step 2) are still to be checked by the user.

## Problem

The scale of a value axis can be edited in the chart (see `axis-range.md`). The scale of a category axis cannot:

- Keep only / Exclude work from the legend, the tooltip (one value at a time) and the table, but not from the axis labels.
- The size of the category labels is fixed. Only their orientation can be set, and only on X.
- Categories are in natural order or sorted by value. There is no reversed order and no order of one's own, such as Low, Medium, High.

## Decisions

Decided by the user (Dec 25, 2026):

- The order is set **per sheet**.
- It applies to **axes and facets**. The legend, and with it the colors and the order of stacked segments, stays in natural order.

Proposed with the plan and confirmed by the user (Dec 25, 2026):

| Topic | Decision |
|---|---|
| Sequence | Filtering first, then font size, then order |
| Font settings | Size only, no font family or bold. Category labels only; numbers and dates on continuous axes keep their size |
| Dates | Ascending or descending, but no manual order. This includes date parts such as month or weekday |
| New values | Values that are not in a manual order come after the listed ones, in natural order |
| Dragging | On the axis and in facet headers, with the mouse only. It is the only way to set a manual order: the user had the Move entries removed from the menu (Dec 25, 2026), so tablets and the keyboard can sort, but not move |

## Behavior

### Selecting categories

| Input | Result |
|---|---|
| Click on a category | Selects it. A click on the only selected category clears the selection |
| Ctrl/Cmd + click | Adds or removes it |
| Shift + click | Selects the range from the last clicked category |
| Right-click | Opens the menu. A category that is not selected becomes the selection first |
| Tap (tablet) | Adds or removes the category, as there are no modifier keys, and shows a small bar with the menu's actions next to the selection |
| Escape, click elsewhere, new query result | Clears the selection |
| Keyboard | The scale takes the focus. Arrow keys move, Space selects, Enter opens the menu |

- The whole band of a category reacts, not only its text. Labels can be cut or missing when there is little space.
- Selected bands are tinted on every scale of the field, so in all facets. The marks in the chart are not dimmed for now.
- Dashboards show the order and the font size, but cannot edit them.

### Menu

```
 Keep only
 Exclude
 ─────────────────────
 Sort ascending         ✔
 Sort descending
 Sort by value ↑ / ↓       (only where bars can be sorted by value)
 Manual order              (only after categories were dragged)
 ─────────────────────
 Label style…
```

The menu is flat, as submenus are awkward with touch and keyboard. On tablets, **More…** in the action bar opens it.

Facet headers are selected like the categories of an axis (user, Dec 25, 2026), with the same menu and, on tablets, the same bar; all headers of a selected value are marked. "By value" is not offered there, and they cannot be used with the keyboard. The style popover of the values opens with **Label style…** only. Where nothing can be selected (dashboards, Measure Names, measures in table headers), a click still opens it.

**Exclude** is disabled if it would leave the filter without a selected value (see below).

### Keep only and Exclude

These rules apply to every place that offers them (legend, tooltip, table and axis):

| Existing filter on the field | Keep only | Exclude |
|---|---|---|
| None, or one that lets everything pass | New selection | Exclusion list |
| Selection | Replaced by the new selection | The values are removed from the selection |
| Exclusion list | Replaced by a selection | The values are added to the list |
| Pattern | Replaced by a selection | Replaced by a selection of the remaining visible values, as today. A filter cannot hold a pattern and a list at once. The table does not know all visible values, so there the pattern gives way to an exclusion list |

If Exclude would take the last value out of a selection, nothing happens. An empty selection counts as "no filter" and would bring all values back.

### Order

- **Priority:** "By value" wins while it is set on a measure (`barSortOrder`), as today. Otherwise the order of the field applies, otherwise the natural order.
- After sorting or moving, the selection stays, so categories can be moved several times in a row. A chart that arrives during a drag does not interrupt it.
- Choosing Ascending, Descending or Manual, or moving a category, also turns "By value" off. This is one undo step.
- Moving a category starts from the order that is currently shown, so nothing else jumps.
- Facet headers are not affected by "By value", as today, but by all other orders.
- The order belongs to the field. It stays when the field moves between X, Y and facets, or leaves the chart and comes back.
- In nested facets, a field has one order in all groups.
- NULL comes last in Ascending and Descending. In a manual order it can be anywhere.
- Moving categories while a filter hides others keeps the hidden ones in the list, each after the category it followed before.
- Manual order is offered for up to 1000 categories, so the saved list stays small.

## Design

### Exclude: one implementation

Before step 1 there were four variants:

| Where | What "Exclude" stores |
|---|---|
| Legend, and tooltip for the sheet (`useFilterActions.ts`) | All other values of the current result. Categories that appear later, or were hidden by another filter, stay missing |
| Tooltip for all sheets (`buildSessionDiscreteConfig`) | An exclusion list, but without `selectionMode: 'exclude'` |
| Table (`useTableRowsFilterActions.ts`) | The same. Without the mode, `useFilterMetadata` later adds a fixed selection of all other values |
| Filter panel, "Exclude ticked" (`FilterControl.tsx`) | An exclusion list with the mode. This is the intended form |

Now `buildCategoryFilterConfig` in `utils/filterActions.ts` implements the table above. Legend, table and the sheet's tooltip use it through `applyCategoryFilterAction`, which also adds the filter and applies it; the tooltip for all sheets calls it directly. The filter panel is unchanged. The tooltip converts dates to their parts (`toDatePartInteger`) before, which the axis has to do as well. Queries need no change: an exclusion list already becomes `NOT IN`, in the backend and in the local cache.

**NULL in local filters:** `buildRefinementWhereClause` (`filterTierManager.ts`) wrote a selection with NULL as `IN (…, NULL)`, which never matches NULL rows. Fixed in step 1, but it had no visible effect: `useQueryExecutor` passes no cache context, so every filter is a base filter and is applied by the backend.

**Kept as it is (user, Dec 25, 2026):** a tooltip filter for all sheets removes the sheet's own filter on the field. With Exclude, values the sheet had excluded come back.

**Months and other parts on a timeline.** The tooltip, and with it the axis, filters by the date part alone: "Keep only" on January 2025 also keeps January 2026. Decided by the user (Dec 25, 2026): on a timeline, both should filter for exactly the selected month. This has to wait for the following bug: DuckDB truncates timelines in the server's time zone instead of UTC, so on a machine in Berlin the bar for January is labeled December 31 and the filter finds nothing. That is an older bug outside this plan, offered to the user as a separate session.

### Which axes are category axes

As with `declareValueAxis`, the chart builders declare it. New module `observable-plot-generator/domains/categoryAxis.ts`:

- `declareCategoryAxis(options, axis, { field, values })` and `getCategoryAxes(options)`.
- `values` holds the categories in the order drawn. The scale alone is not enough: heatmaps with sized cells use a numeric scale with positions as values.
- Declared by the two places all charts with a band axis go through: `barFacetGenerator` (bars, lines, dots, areas, tick strips, box plots) and `generatePairChartOptions` (cells of the cartesian grid, Gantt). Heatmaps declare both axes themselves. `values` are the original values, as `barFacetGenerator` writes dates into the domain as text. Empty facet cells declare it too, because the scales read the first cell of a row or column.
- Not declared: Measure Names (its values are not values of a column), and categories combined from several fields ("A • B" in `barUnified.ts`).

### Drawing and input

- `CategoryAxisControl.tsx`, placed in the gutters of `XAxes` and `YAxes` next to `AxisRangeControl`. An axis has one or the other, never both.
- One layer covers the scale and calculates the category from the pointer position. There is no element per category, as an axis can have thousands.
- The places of the bands are read from the drawn scale (`utils/categoryBands.ts`), because Plot rounds them to whole pixels if that leaves little space at the ends.
- The layer lies over the labels and hides Plot's titles for cut ones, so it shows the full name itself.
- The selection is kept in a small store next to the grid (`categorySelection.tsx`), by field and value, so all scales of a field share it and a click does not re-render the grid. It is not saved.
- The menu is MUI's `Menu`, as for the cells of the grid: it works in fullscreen and with the keyboard, which `ContextMenu` does not.
- `ChartArea` passes the handlers down, and `SheetView` (dashboards) passes none, as for the axis range. The memo comparisons of `XAxes` and `YAxes` have to include the new props.
- Wheel zoom over the scale stays. The resize handles lie above the scale and win, and taps already pass through them.

### Font size

- `categoryFontSize?: number` in `XAxisLabelStyle` and `YAxisLabelStyle`, next to `categoryOrientation`. Missing means 10, so saved sheets do not change. Range 8 to 26, like the axis name.
- It is set in the existing `AxisLabelStylePopover`, in a "Category labels" section that also holds the orientation on X. The popover opens from the axis name, as today, and from **Label style…** in the menu.
- The section is shown only if the axis has categories.
- The size of the scale (`layoutUtils.ts`) and the cutting of labels (`utils/categoryTicks.ts`, used by both axes) follow the font size, so a label keeps about the same number of characters.
- Horizontal labels on X now reserve one line. Before, they reserved the height of rotated ones, which larger fonts would have made worse.
- Heatmaps with sized cells measure the category names. Before, they measured the positions, and long names were cut at the front.
- A size the user set by dragging the edge of the scale stays as it is.
- Numbers on value axes were cut by 1–2 px, an open follow-up of the axis range. Fixed here: `MEASURE_FONT_FAMILY` lacked the app's font (Montserrat), and Plot draws all digits equally wide, which a canvas does not measure.
- The facet zoom dialog keeps its own font size.

### Order

New sheet setting, keyed by the result column of the field, like `categoryColors`:

```ts
categoryOrders: Record<string, { mode: 'asc' | 'desc' | 'manual'; values?: string[] }>
```

The manual order stays stored while another mode is active, so **Manual order** can bring it back.

`values` uses the keys of `categoryValueKey`, like the manual colors. A missing entry means ascending. The setting has to be added to the persisted keys, the sheet types and `computeChartConfigHash`, but not to the query hash: changing the order must not run a query.

`utils/categoryOrder.ts` has the rules as pure functions: `createCategoryComparator(order)`, an optional order for `sortedUniqueValues`, `sortCategoriesByMeasure` (moved from `barCore`), and `moveCategories`, which also keeps the hidden values. It moves within all categories of the field in the result, not only those on the scale: faceted columns often show a part of them, and the others would jump.

`useCategoryOrderActions` (`ChartArea/hooks`) turns the menu entries into two actions, `SET_CATEGORY_ORDER` and `SORT_CATEGORIES_BY_VALUE`. Neither touches `queryVersion`. The chart declares the measures it can sort by (`sortMeasureIds` of `declareCategoryAxis`), so "Sort by value" is offered only there.

The order is applied where the categories are collected:

| Place | Used for |
|---|---|
| `computeSharedCategoricalDomains` | Shared domains of bars and heatmaps |
| `uniqueValuesForField` in `facetSpace.ts` and `facetGenerator.ts` | Facet rows and columns, category axis of faceted bars, Gantt |
| `deriveCategories` | Bars without shared domains, layers of Measure Values |
| `generateHeatmapGrid` | Heatmaps without facets, which had no shared domains before |
| `buildFacetSpace` in `tableGrid.ts` | Headers of tables |

"Sort by value" already takes these lists as its input and keeps them for equal values, so it needs no change. Color scales, shapes, line styles and stack order call `compareCategoryValues` directly and stay in natural order.

### Dragging

- A press on a category and a movement of a few pixels start the drag. Anything less is a click.
- A dragged category that is part of the selection moves the whole selection as a block.
- While dragging, a line in the scale shows where it will land. The chart is redrawn on release, which is one undo step. Escape cancels.
- Near the edge of the visible area the chart scrolls, but not beyond the scale the drag started on.
- Not available for dates or above 1000 categories.

## Steps

Each step is usable on its own and is committed by the user before the next one starts.

1. **Exclude (done):** one implementation for legend, tooltip and table, and NULL in local filters. The effect: excluded categories stay excluded, and new ones appear.
2. **Selection at the axis (done):** `declareCategoryAxis`, the control, and the menu with Keep only and Exclude. Includes tablets and the keyboard.
3. **Font size (done):** setting, popover, width of the scale, cutting, measuring font.
4. **Order (done):** setting, rules, all places in the table above, and the Sort entries in the menu (and Move, removed in step 6).
5. **Dragging** on the axis (done): `hooks/useCategoryDrag.ts`, with `utils/mouseDrag.ts` shared with the drag of a value scale.
6. **Facet headers (done):** the same selection, menu and dragging as on the axis (`facetLabels/FacetLevel.tsx`, `CategoryPopups.tsx`), also for tables. A header is dragged among those with the same parent, but the field keeps one order for all groups. The header levels of the grid model carry their field for it. The Move entries are gone from the menu.
7. **Documentation:** `chart-customization.md`, `faceting.md` and `discrete-filters.md` in `docs/`, the generator's `ARCHITECTURE.md` § 7, and `ChartGrid.md`.

## Tests

- **Filter rules:** every cell of the table under "Keep only and Exclude"; NULL; date parts; several values at once; local and backend query give the same result.
- **Selection:** click, Ctrl/Cmd, Shift, right-click on selected and unselected categories; heatmap with sized cells; Exclude disabled when all are selected.
- **Font size:** saved sheets look the same; width of the scale grows with the size; a manual size is kept.
- **Order rules:** ascending, descending, manual; new values; NULL; numbers and the same text; moving while others are hidden; moving a block.
- **Order in charts:** bars in both directions, stacks (segments and colors unchanged), lines and areas over a discrete field, heatmap, Gantt, Measure Values layers, nested facets, independent axes, "By value" together with a stored order.
- **State:** save and load, undo as one step, no new query when only the order changes.
- **In the running app** after steps 2 to 6, as marks are mocked in unit tests. Taps on a real tablet are checked by the user.

## Risks

- **Step 1 changes existing behavior.** Sheets that are already saved keep their filters. New exclusions let later values through, which is the purpose, but charts can then show categories that the old variant would have hidden.
- **Order missing in one place** would shift marks against their labels. The integration tests therefore compare the domain of the cells with that of the scale for each chart type.
- **Large fonts on narrow bands** overlap if the labels are horizontal, and angled labels of the first bands are cut at the left edge. Both happen at 10 px too, but earlier with larger fonts. The chart does not make the bands larger for it; vertical labels always fit.

## Later

- Top N with the rest as "Other". Averages and distinct counts of "Other" cannot be added up from the groups, so it needs its own query.
- Display names for single values ("DE" as "Germany").
- Dimming the other marks while categories are selected.
- Keep only and Exclude for all sheets from the axis, as in the tooltip.
- Order of Measure Names; an order for the legend; copying an order to other sheets.
- Font size for numbers and dates on continuous axes.
- Keep only and Exclude for exactly the selected month on a timeline, on the axis and in the tooltip (decided; waits for the time zone fix).
- Cut horizontal labels to the width of their band.
