# Next steps after the frontend architecture review

**Status (Dec 26, 2026):** items 1 to 4 done, item 5 open. Line numbers in the original findings refer to commit `02c7f876`, before the fixes.

## Resume here

1. **Item 4 is finished but was not committed when this was written.** Check `git status`. The user reviews and commits; agents don't.
2. **Next is item 5, step 1.** Nothing has been started. Write a plan and get the user's approval before changing code. What to know first is in [section 5](#5-metadata-loading-and-restore).
3. **Small things left over from items 1 to 4.** None is scheduled; ask the user before picking one up:
   - A gantt with a measure as the start field cuts off its last bar (section 1).
   - Sheets saved with a resized gantt category axis need "Reset Facet Sizes" once (section 1).
   - Not checked in the running app: saving to the server right after an edit, and the "unsaved changes" mark after loading a workbook (section 2).
   - A date axis that shows only years gets about 35 px more room than it needs (section 3).
   - Errors above `ChartRenderer`, in the panels or in the toolbar can still blank the app; a failed redraw while panning or zooming is only logged (section 4).

Open decisions from the earlier scan are in [refactoring-scan.md](../../plans/refactoring-scan.md#resume-here).

## About this file

This file is the starting point for the implementation. It ranks the findings of [report.md](./report.md) after a second check and merges them with [refactoring-scan.md](../../plans/refactoring-scan.md) (Dec 24). Where it differs from `report.md`, this file is newer.

The user confirmed the order: items 1 to 4 one at a time, item 5 only with an approved plan. Items 1 to 4 were checked in the running app.

How far each claim was checked:

| Mark | Meaning |
|---|---|
| **run** | the real function or the real Plot library was run outside the app |
| **re-read** | the code was read again and is as described |
| **inferred** | follows from the code, nobody ran it |

## Overview

| # | Item | Checked | State | Commit |
|---|---|---|---|---|
| 1 | Gantt resize draws lanes against the wrong labels | reproduced in the app | **done** (option A) | `7392518a` |
| 2 | Sheet sync debounce does nothing | reproduced in a test | **done** | `f271a5fc` |
| 3 | Date Y-axis gutter far too wide | run | **done** | `4b4d4d29` |
| 4 | Plot errors are hidden, no error boundary | reproduced in a test | **done** | not yet, see above |
| 5 | Metadata loading and workbook restore (R2 of the scan) | re-read | open, needs a plan first | |

Items 1 to 4 were small and independent: one change each, with a test.

## 1. Gantt resize

**Done (Dec 26, 2026), option A.** `plotResizePolicy.ts` now locks the category axis for `ganttX` / `ganttY`; Band thickness still sizes the lanes. Tests are in `plotResizePolicy.test.ts`.

**Known limit:** a sheet saved with a resized category axis keeps the mismatch until "Reset Facet Sizes" (right-click on the chart).

**Found on the way, open:** with a measure as the start field, the timeline ends before the last bar does and cuts it off. `computeGanttDomain` returns the shared domain as it is, and that seems to cover only the start values.

The original finding:

- **Problem:** `ganttChart.ts:688-695` writes the category-axis size into the cell's own `options.height` / `options.width`. `ObservablePlot.tsx:99-100` prefers that size. After a user resize, `inferRowSizes` (`layoutUtils.ts:662`) and `generateColumnTemplate` (`:634`) use the user's size for the track, and the axis strip follows the track. The cell keeps the old size.
- **Why it is possible:** `plotResizePolicy.ts:93-101` locks the category axis for bar, tick and box. Gantt falls through to "both axes allowed".
- **Reproduced (Dec 26, 2026):** 8 categories, category axis dragged from 320 to 480 px. The cell stays at 320 px, so labels drift from 14 px (first lane) to 147 px (last lane) off their bars. Same in the horizontal, vertical and faceted gantt. "Reset Facet Sizes" repairs it, and "Band thickness" already resizes the lanes correctly.
- **Fix, two options:**
  - **A. Lock the category axis** for `ganttX` / `ganttY` in `plotResizePolicy.ts`, like bars. Smallest change. Sheets already saved with a resized axis keep the mismatch, because the stored override still applies.
  - **B. Take the size out of the cell options.** Also repairs saved sheets. **Not a one-line removal:** the unfaceted layout reads its track sizes from these options (`observablePlotGenerator.ts:368-377`). Without a replacement the tracks become `fr` and the gantt fills the height. The size has to reach the layout another way, as `facetGenerator.ts:230-259` already does for facets.
- **Related:** `tickStrip.ts:184,211` sets the size the same way. Its axis is locked, so a user cannot trigger the mismatch there by resizing.
- **Tests:** `plotResizePolicy.test.ts` has no gantt case. `ganttChart.test.ts` exists and does not assert the size.

## 2. Sheet sync debounce

**Done (Dec 26, 2026).** A burst of edits now updates `state.sheets` once, 300 ms after the last edit. Because the stored sheets lag for the whole burst, `services/sheetSyncBus.ts` lets code write pending edits at once. Every save does this (`captureConfiguration` in `App.tsx`), and so do the `SheetContext` actions that duplicate a sheet or can remount a live one. The `isTestEnv` branch is gone, so tests run the real debounce. Tests are in `useSheetStateSync.test.tsx`.

**Also fixed:** the last edit was lost when a sheet was duplicated, or a dashboard showing it was opened, within 300 ms.

**Checked in the app:** export and duplicate right after an edit contain the edit; loading a file with an edit pending restores the saved state. Not checked there: saving to the server, and the "unsaved changes" mark after a load.

The original finding:

- **Problem:** in `frontend/src/hooks/useSheetStateSync.ts:44-50` the effect cleanup flushes the pending snapshot. The cleanup runs on every dependency change, not only on unmount, so the 300 ms debounce merges nothing. Every persisted change rebuilds `state.sheets` and re-runs the unsaved-changes check in `App.tsx:286`.
- **Fix:** the cleanup only clears the timer; a separate unmount-only effect flushes.
- **Watch out for:**
  - Tests take a synchronous branch (`isTestEnv`), so they never run the debounce. The new test has to reach the real branch.
  - `state.sheets` will really lag behind during a burst of edits. Check Save directly after an edit: `getCurrentConfiguration` in `App.tsx` reads `state.sheets`. The last edit already has this gap today; after the fix it covers the whole burst.
  - Check that loading a workbook while a snapshot is pending cannot write the old state into the loaded sheet.
  - Restore takes its "unsaved changes" baseline after a fixed 600 ms that relies on this 300 ms debounce (see R2 in the scan).

## 3. Date Y-axis gutter

**Done (Dec 26, 2026).** The gutter now fits the widest line of a date label: `YYYY-MM-DD`, or `HH:mm:ss.SSS` when the ticks are less than a second apart. This differs from the fix below: the axis puts date and time on separate lines, so the full date and time in one line would still be too wide. Box charts have no `tickFormat` and are covered too. Tests are in `layoutUtils.test.ts` and compare the width with the labels the real Plot draws.

The original finding:

- **Problem:** `layoutUtils.ts:393-394` sizes any non-number with `String(value)`. For a `Date` that is the full text with time zone. Run outside the app, with estimated text widths: 423 px for a date axis, 38 px for a numeric one.
- **Date domains on Y exist** in line, scatter, tick strip and box charts with a time field on Y. The first three set `tickFormat: formatDateAxisTick`.
- **Fix:** size dates with the axis' `tickFormat`. `formatDateAxisTick` shortens labels only when it gets the list of ticks; called with one value it returns the full date and time, which is a safe upper bound.
- **Test:** add a date case to `layoutUtils.test.ts`.

## 4. Hidden plot errors

**Done (Dec 26, 2026).** A chart that fails now shows a small icon and "This chart could not be drawn", with the technical message on hover (`ChartErrorMessage`). This covers three cases:

- **Drawing:** `ObservablePlot.tsx` clears the cell and still reports it as complete. This includes a map's size-dependent options, which were not caught before.
- **Rendering in React:** a `ChartErrorBoundary` in `ChartRenderer`, so it covers the editor and each dashboard tile. It tries again with the next chart and ends the loading state.
- **Generating:** `renderingError` was shown only in the debug view; the user saw "No chart data available."

Tests are in `ObservablePlot.test.tsx` and `ChartRenderer.test.tsx`. Only the drawing case was checked in the app, with a simulated error.

**Not covered:** errors in the hooks above `ChartRenderer` (`useChartPipeline`), the panels and the toolbar can still blank the app. A failed redraw while panning or zooming is still only logged, and the previous chart stays.

The original finding:

- **Problem:** `ObservablePlot.tsx:186-195` catches a failed draw, logs it and reports it as complete. The old chart stays on screen with its tooltips removed. There is no error boundary anywhere in `frontend/src`, so a React render error can blank the app.
- **Fix:** clear the plot and show a short error in the cell; add one error boundary around the chart area. How the error looks is open.
- **Keep:** the completion callback must still fire on an error, or the loading state waits for its 30 s timeout.

## 5. Metadata loading and restore

Described as R2 in [refactoring-scan.md](../../plans/refactoring-scan.md), in two steps. New from this review:

- `useMetadataOperations.ts:530-555` sits inside the per-sheet subtree, so its effects run again on every sheet switch: columns, plus join suggestions where the source supports joins. The API layer does not merge or cache these calls (**re-read**; the repeated requests are **inferred**, not seen in the network tab).
- `report.md` ranks this P3. It is ranked higher here because user management and export build on R2.

Start with step 1 (`captureWorkbook` / `applyWorkbook`). It touches many files, so write a plan and ask the user before starting.

**What item 2 already changed for step 1** (line numbers as of `4b4d4d29`):

- The flush of pending sheet edits that step 1 asks for exists: `sheetSyncBus.flush()`. `captureConfiguration` (`App.tsx:287`) flushes and then reads the configuration. File export, both server saves, the snapshot gallery and the baseline after a restore use it. It can be the starting point of `captureWorkbook`.
- The unsaved-changes check (`App.tsx:296`) must not flush, or every edit is written at once and the debounce is gone. It still has the hand-kept dependency list.
- `restoreConfigurationState` (`App.tsx:628`) flushes before `LOAD_SHEETS`, so old edits cannot land in a loaded sheet with the same id. Keep that order. It then calls `setActiveSheet`, which flushes again; nothing is pending by then.
- The 600 ms wait before the baseline (`App.tsx:758`) is still a fixed timer. The flush makes it independent of the 300 ms debounce, but not of the data source and metadata loading, which are step 2.

**To check while planning (inferred, nobody ran it):** `VisualizationProvider` is keyed by sheet id. Loading a workbook whose active sheet has the same id as the open one, without leaving the page in between, may not remount it, so the old view could stay and be written back.

**Tests are thin here:** `App.test.tsx` has one test and does not cover save or restore.

## Can wait

| Finding | Why |
|---|---|
| Bars 1 px off their ticks | Real but rare. Run with real Plot at 40 px per category, 2 to 60 categories: more than 2 px off at two counts only (4 and 35 at padding 0.1; 8 and 39 at 0.2), at most 15.6 px. Other widths not tested. |
| Tooltip setting redraws all charts | Easy (`PlotArea.tsx:461`), but only happens when the setting is flipped. |
| Double horizontal scroll speed | Inferred, needs a browser. |
| Size override carries over to another chart | `useCellSizeOverrides.ts:49-63`; annoying, not wrong data. |
| Folder order, generator public API, type cycles | No visible effect, many files. Do when a feature needs it. |
| Global filter promote/demote in three stores | Fragile, but the repair code covers the known cases. |
| Dead modules and outdated docs | Any time; see the lists in the sub-agent reports. |

## Is the 2025 code the problem?

Mostly not. There are no runtime import cycles, the generator is free of React, and the scan calls the architecture sound. By git history the gantt sizing is from January 2026 and the sync debounce from May 2026. From 2025 are the metadata effect chain, the restore logic in `App.tsx` and the hidden plot errors (items 4 and 5).
