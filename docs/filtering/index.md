# Filter your data

Filters decide which rows a chart uses. Pick the way that fits what you see in front of you.

## Keep or remove values

<video src="../assets/snippets/filter-values.webm" poster="../assets/snippets/filter-values.png" controls loop muted playsinline width="100%"></video>

1. Drag a field from **Fields** to **Filters** (on a tablet: tap the field and choose **Filters**).
2. Open the filter with the arrow on its right.
3. Untick the values you don't need.
4. Click **Apply**.

To name only what you want to leave out, turn on **Exclude ticked**. The ticked values are then the ones left out, so tick only those. [More about value filters](discrete-filters.md)

A field from **Measures** has no list of values. Its filter has **Min** and **Max** and compares the summarised value, such as the sum. [More about number filters](continuous-filters.md)

## Filter by date

<video src="../assets/snippets/filter-dates.webm" poster="../assets/snippets/filter-dates.png" controls loop muted playsinline width="100%"></video>

1. Drag a date field to **Filters** and open the filter.
2. Set **Start** and **End**, or choose a **Preset** such as *Last 7 Days*.
3. Click **Apply**.

If you see a list of dates instead, right-click the field in the filter (on a tablet: double-tap it) and choose **Continuous**. A date grouped by **Distinct Parts**, such as the weekday, always has a list. [More about date filters](datetime-filters.md)

## Filter from the chart

<video src="../assets/snippets/filter-from-chart.webm" poster="../assets/snippets/filter-from-chart.png" controls loop muted playsinline width="100%"></video>

1. Click a point or bar. Its details stay open.
2. Click the funnel beside a value to keep only that value, or the crossed circle to exclude it.

The chart changes at once, without **Apply**. The funnel and the crossed circle stand beside the values of discrete fields. Beside a continuous number, **≤**, **=** and **≥** set a range instead. [More about the buttons](continuous-filters.md#quick-filter-from-a-chart-tooltip)

## Zoom to a range

<video src="../assets/snippets/filter-zoom-range.webm" poster="../assets/snippets/filter-zoom-range.png" controls loop muted playsinline width="100%"></video>

1. Hold **Ctrl** (**⌘** on a Mac).
2. Drag across the part of the chart you want to see.

This adds a filter, so the chart loads the rows in that range again. Remove the filter to see everything. The value axis of bars does not zoom this way. This zoom needs a keyboard, so a tablet does not have it. [More about zooming](../reference/keyboard-shortcuts.md#zoom-and-move)

## Use a filter on all sheets

Click the page icon to the left of the filter. It turns into a globe, and the filter applies to every sheet. Click it again to give every sheet a copy of its own. [More about global filters](global-filters.md)

## Show a filter beside the chart

Open **⋮** on the filter and choose **Show filter**. It appears to the right of the chart, and changes there apply at once. [More about shown filters](shown-filters.md)

## Remove a filter

Open **⋮** on the filter and choose **Remove**. To switch it off for a moment, choose **Disable on this sheet**.
