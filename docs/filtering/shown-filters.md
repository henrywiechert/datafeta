# Shown Filters

A filter can be shown as a control next to the chart. You then change it right where you look at the result, without opening the Properties panel and without pressing **Apply**.

---

## Showing a filter

1. Add a filter as normal (drag a field to the Filters drop zone).
2. Open the filter's options menu (**⋮**) and choose **Show filter**.
3. The filter appears as a card to the right of the chart, above the legends.

What the card holds depends on the filter:

| Filter | Card |
|---|---|
| Discrete | A plain list of the values. Tick the ones to keep. |
| Continuous, measure | The same range control as in the Filters panel. |
| Datetime | The same date range control as in the Filters panel. |

A discrete card is deliberately simple. Search, pattern mode, **Respect other filters** and select-all stay in the Filters panel, where they keep working for a filter that is shown. If a discrete filter is set to pattern mode there, its card shows the pattern as text instead of a list.

To hide it again, click the **×** on the card, or choose **Hide filter** from the same options menu. Hiding a filter does not remove it or change its settings.

---

## Changes apply immediately

A change made in a shown filter is applied to the chart straight away. There is no Apply step.

- Only that one filter is applied. Changes you made in the Filters panel and have not applied yet stay pending.
- Several quick changes, such as ticking a few values in a row, are collected and applied together after a short pause.
- Each applied change to a sheet filter is one undo step.

Changes made in the Filters panel still wait for **Apply**, also for a filter that is shown.

---

## What is stored

Which filters are shown is stored per sheet. It is kept across reloads, saved in snapshots and exported configurations, and copied when you duplicate a sheet.

A [global filter](global-filters.md) can be shown too. Each sheet decides for itself whether it shows the filter, and the card is marked with a globe icon. Changing a global filter in a card changes it on all sheets.

---

## Good to know

- Shown filters stay visible in the data table view, in fullscreen, and when the chart has no data. A filter that excludes everything can therefore always be changed back.
- A filter that is disabled on the sheet is shown dimmed and marked **(disabled)**. You can still change it; the change takes effect once the filter is enabled again.
- When the column is too short for all cards and legends, the column scrolls.
