# Lines over a discrete field, filled lines and stacked areas

**Status (Dec 24, 2026):** approved by the user. Steps 1 to 4 are committed. Steps 5 and 6 are done and checked in the running app, not committed.

## Problem

There are two ways a line gets drawn:

| | Regular line | Line over a discrete field |
|---|---|---|
| Example | sales by order date | sales by product, chart type switched from bar to line |
| Code | `buildLineOptions` (`chartTypes/lineChart/`) | line branch of `buildBarOptions` (`chartTypes/barCore.ts`) |

The second one lacks features, but the panel offers their settings anyway:

| Setting | Effect over a discrete field today |
|---|---|
| Line style, fixed (e.g. dashed) | None |
| Line style, by field | **Wrong chart:** the field adds rows, but one line runs through all of them, up and down within each category |
| Continuous color, one line per value (`bySeries`) | **Wrong chart**, same reason |
| Series names at the line ends | None |
| Pinned tooltip comparing all series | Not available |

The two wrong charts were confirmed with a test on Dec 24.

## Rule: what each chart type is for (user, Dec 24)

- **Area** shows how parts add up to a total. It is always stacked, or 100%.
- **Line** compares series. It is never stacked. A fill is styling only.

Until now it depended on the axis: colored areas are stacked over a discrete field and overlap over a continuous one.

## Approach

Share the part that is about **series**. Keep the parts that are about the **axis** separate.

`buildLineOptions` does three things in sequence:

1. **Prepare the axis data:** sort by number or date, bin, cull to the zoom window, recompute the value domain.
2. **Draw the series:** color, line style, size, area, lines, dots, end labels, tooltip, comparison, highlighting.
3. **Finish the axis:** domains shared across facets, pan and zoom.

A discrete axis needs none of 1 and 3. `buildBarOptions` already has its own versions: category order, sort by value, band axis, zero-based domain, stacking. It only lacks 2.

So part 2 moves into its own function, `buildLineLayer` (new file `lineChart/lineLayer.ts`), and both builders call it:

```
regular line    prepareLineData ──────────┐
                                          ├─► buildLineLayer ─► marks, tooltip, highlighting
discrete field  category order, stacking ─┘
```

Rejected:

| Option | Why not |
|---|---|
| Teach all of `buildLineOptions` about discrete axes | Every step in 1 and 3 needs an exception. Text categories such as "1", "2" would be read as numbers and binned. |
| Add each feature to `barCore.ts` | Two copies to maintain, which is how the gap appeared |
| Hide the settings that do nothing | Smallest change, but loses the features (user chose the full plan on Dec 24) |

## Steps

Each step leaves the app working and is one commit.

### 1. Extract `buildLineLayer`

Move part 2 out of `buildLineOptions`. No visible change. The existing line chart tests must pass without edits.

### 2. Use it for lines over a discrete field

- `buildBarOptions` calls `buildLineLayer` for the `line` mark. Its own line code goes away.
- Pass line style, series labels and color mode through the three callers: `barFacetGenerator`, `barUnified`, `cellCharts`.
- One line per combination of color and line style, as in regular lines.
- The comparison looks up the other series by the **category column**. Today it always uses the x column, so it is also wrong for regular lines with swapped axes (date on Y). This step fixes both.

Result: every row in the table above works for lines.

Also fixed on the way: with facets, regular lines colored "by series" took their colors from each facet's own values, so they did not match the legend. All cells now use the shared scale.

### 3. Fill for lines

- New option for line charts: no fill, or a fill with an opacity. Works on every axis.
- Each line is filled down to zero, so the value axis starts at zero, as in today's overlapping areas. The fills overlap.
- A gradient comes later. One that fades out could also work on an axis that does not start at zero.

- Built as a third line variant, `filled`, next to `line` and `area`. It is saved, undone and overridden per measure like the other two, and converting saved areas in step 4 only changes the variant. A gradient would be a style of this variant.
- The setting is a button in the Line style row, because next to the chart type it made those buttons rearrange.

This comes before step 4 because today's overlapping area chart *is* a line with a fill.

### 4. Stacked areas on every axis

- `lineChart/stackedArea.ts` computes the stacked positions once, before drawing. Areas, lines, dots, labels and the value domain use them. Plot can't do it: each line style is a separate mark and would be stacked on its own.
- The tooltip and the comparison show each row's own value, not the stacked one. Series names and value labels sit in the middle of the segment.
- **Gaps** (user, Dec 24): a series without a row at a position counts as zero. Within a longer gap its line is left out, so it does not cover the line of the series below.
- **Large data** is binned on one grid for all series. A bin shows the mean over all its positions, gaps counted as zero, so it is the mean of the totals. Dots are thinned out by whole positions, so the comparison stays complete.
- **Sampled results:** the chart shows the note "Sampled data: totals are too low".
- **Saved charts:** the variant is called `stackedArea`. The old value `area` only exists in saved charts and is converted on load (`utils/migrateLineVariant.ts`): to `filled` for several series over a continuous axis, to `stackedArea` otherwise. A new name was needed to tell old areas from new ones.
- Not available for several stacked series: regression, moving average, marginal rug (`WORKS_ON_STACKED_SERIES`) and "index to 100". They use the series' own values and would be drawn in the wrong place.
- Averages are added up like any other value, as stacked bars do.
- A measure with its own chart type in a measure group (a layer, see `measure-groups.md`) still gets its own area down to zero.

### 5. 100% areas and bars

- One sheet setting for both, `chartTypeParams.stack.percent`, so it stays when switching between them. It applies only when the chart stacks parts (`canShowShares` in `utils/stackShare.ts`).
- `utils/shareAxis.ts` adds the share of each row at its position; bars and areas stack that column instead of the value. In binned areas the shares are taken after binning.
- Shares are measured against the sum of all sizes, negative ones are drawn below zero. The axis runs from the lowest to the highest share, over all facets.
- The tooltip shows the value and the share. Value labels keep showing the value.
- The brush does nothing on the percent axis: a share can't be turned into a filter on the measure. The "Value axis" setting is hidden.
- Sampled areas get the note "Sampled data: shares are approximate".

### 6. Documentation

- User manual (`chart-types.md`, `chart-customization.md`), `CHART_TYPES.md` and `UTILS.md` are updated.

## What must stay the same

| Behavior | How it is kept |
|---|---|
| Category order, sort by value, empty values last | `buildBarOptions` still orders the rows; `buildLineLayer` never sorts |
| Value axis starts at zero on "Auto" | The domain still comes from the bar code, so switching bar ↔ line keeps the axis |
| Facets share axis, colors, line styles and sizes | Scales are built from all rows (`scaleRows`), as fixed on Dec 24 for size and shape |
| Lines show each row at its own value | Unchanged (`stacksRows`) |
| Data labels | Stay in the bar code |
| Chart without a category | Rows get the blank category the labels already use; it is not listed in the tooltip |

## Risks

- **Orientation names are opposite.** A line from left to right is `horizontal` in the line code and `vertical` in the bar code. The conversion happens in one place, with a test for each direction.
- **End labels have no room after the last category.** A discrete axis can't be extended, so labels are drawn inside, left of the last point. The line code already does this while zoomed. Labels can overlap the line when there are few categories.
- **Many categories.** The bar code has no point limit, so neither does this. Unchanged from today.

## Checks

- Per step: the full frontend suite, types, lint and import cycles.
- New tests in `barLayoutMarks.integration.test.ts`, each plain, faceted, sorted by value and horizontal: line styles split lines and match across facets, `bySeries` splits lines, end labels, comparison.
- Plot is mocked in the tests, which hid the size bug on Dec 24. Steps 2 to 5 are therefore also checked in the running app: hover and pin a point, highlight from the legend, stacked area with a line style field.

## Decisions

User, Dec 24:

1. Areas are always stacked (or 100%), lines never. Lines get an optional fill.
2. Saved colored areas over a continuous axis become lines with a fill.
3. 100% is available for bars too.
4. In stacked areas a series without a row counts as zero.
5. In 100% charts a value's share is measured against the sum of all sizes: 60, 20 and −20 become 60%, 20% and −20%. Negative shares are drawn below zero.

## Not included

- "Index lines to 100", overlays such as linear regression, and the event layer stay limited to continuous axes.
- Measure groups with a different chart type per measure had their own code; since Dec 25, 2026 they use the normal builders (`measure-groups.md`).
- Possible later: a gradient fill for lines, shares as value labels, and removing the category code in `barUnified.ts`, which only tests reach.
