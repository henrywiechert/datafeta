<!-- Sub-agent report, saved verbatim on 2026-12-26. Part of the frontend architecture review; see report.md for the merged result. -->

> **Sub-agent report: Chart-area layout and sizing.** Scope: Scroll architecture, sizing contract, resize overrides, axis alignment, known-challenge probes. Read-only review of `frontend/src` as of 2026-12-26 (working tree, including uncommitted changes). The text below the line is the agent's unedited output; the merged and spot-checked result is in [report.md](./report.md).

---

# Chart-area layout and sizing review

Read-only; no files created or changed. Paths are relative to `frontend/src`; `CG/` is `components/Visualization/ChartGrid/`, `GEN/` is `observable-plot-generator/`. Everything is from code reading unless marked **[numeric]** (band maths modelled in node with d3-scale plus Plot's `roundError` rule, not a browser render). No browser was used.

## Scroll architecture
- **What exists:** two native scrollers, each the source of truth for one axis.
  - Layer 1 `hScrollRef` (`CG/MultiPlotGrid.tsx:372-394`) holds top headers, plot grid and X axes, so these cannot desync horizontally.
  - Layer 2 `vScrollRef` (`:571-587`) holds Y axes and left facet labels.
  - The plot grid follows layer 2 by `translateY(-scrollTop)` written in a scroll listener (`CG/hooks/useScrollSync.ts:39-55`). There is no rAF loop there; the only rAF scroll writer is category-drag auto-scroll, which writes native `scrollLeft/Top` (`CG/hooks/useCategoryDrag.ts:90-107`).
- **Desync risk (inferred):** when layer 2 scrolls on the compositor (scrollbar drag, touch on the left gutter), Y axes move before the transform lands. This self-heals because the transform is absolute.
- **Cost that widens the lag:** each scroll event sets React state, which re-renders the unmemoised `MultiPlotGrid` (`:126`), `PlotArea` (offset props, `:440-441`) and every unmemoised `PlotCell` (`CG/PlotArea.tsx:279`).
- **Wheel:** `onWheelCapture` calls `scrollBy` then `preventDefault` (`useScrollSync.ts:143-156`). React 18.3.1 registers `wheel` as passive on the root (`node_modules/react-dom/cjs/react-dom.development.js:9172`), so `preventDefault` does nothing. Inferred result: native scroll plus `scrollBy`, i.e. double speed horizontally over plots and vertically over the left gutter.
- **Touch and viewport gestures:** vertical finger drags on layer 1 are forwarded to `vScroll.scrollTop` (`:104-114`). Zoom/pan in `viewport/` writes only to `ViewportController`, never to scroll.

## Sizing strategy and measurement
- **Columns:** `layout.columnSizes` becomes px or `minmax(floor, 1fr)` (`CG/utils/layoutUtils.ts:627-651`).
- **Rows:** never reach CSS as `fr`. `inferRowSizes` takes `options.height`, then `rowSizes`, then a JS row height (`:655-680`).
- **Row height is computed twice:** once as debounced state (`CG/hooks/useRowHeightCalculation.ts:30-38`) and again synchronously from `vScrollRef.clientHeight` inside a `useMemo` (`CG/hooks/useChartGridLayout.ts:104-112`). A third copy, `calculateRowHeight` (`layoutUtils.ts:576`), is unused.
- **ResizeObservers for R×C cells:** 4 instances (container, vScroll, resize overlay, one shared singleton in `hooks/useElementSize.ts:24-44`) observing R·C + R + C + 3 targets, plus 2 window `resize` listeners.
- **`config/chartLayoutConfig.ts` is not the single source.** Render-side literals outside it: `layoutUtils.ts:34-45`, `:442-464`; `MultiPlotGrid.tsx:50-51`; `CG/utils/categoryTicks.ts:11-12`; `CG/XAxes.tsx:28`. Generator-side: `GEN/observablePlotGenerator.ts:214`, `GEN/chartTypes/pieChart.ts:15-16`.

| Constant or size | Generator location | Render-side location | Same source? |
|---|---|---|---|
| Bar/band intrinsic `max(40, n·40)·scale` | 7 copies: `barFacetGenerator.ts:129-135`, `facetGenerator.ts:246-248`, `tickStrip.ts:151`, `barUnified.ts:302-305`, `boxPlot.ts:314`, `ganttChart.ts:688`, `rules/chartRules.ts:82-83` | consumed via `columnSizes` or `options.height` | One constant, formula copied; `chartRules:76-80` and `tickStrip:146-151` count categories differently |
| Intrinsic row height | `layout.rowSizes` and `options.height` (`tickStrip.ts:184`, `boxPlot.ts:423`, `ganttChart.ts:691`) | `layoutUtils.ts:669` prefers `options.height` | Two channels |
| `fr` floor | map emits 200×120 (`mapChart.ts:397-398`) | 120 unless heatmap (`layoutUtils.ts:588-597`) | No; map floor ignored |
| Resize minimum | `minColumnSizes/minRowSizes` | `CG/utils/uniformCellSizing.ts:32-36` reads `[0]` only | Yes; bar minima never used (category axis locked) |
| Category label cut | `utils/configBuilder.ts:243-244`, `facetGenerator.ts:133-137`, `barCore.ts:553` | `categoryTicks.ts:35-39`, `layoutUtils.ts:421-429` | No; cut twice, generator ignores orientation |
| Y gutter floor | – | 28 (`layoutUtils.ts:370`) vs 30 (`MultiPlotGrid.tsx:50`) | No |
| Scrollbar gutter | – | `chartLayoutConfig.ts:82-83`; CSS fallbacks `ChartGrid.module.css:126,161` | Yes, measured once at load |

**Gutters (task 3):**
- `dynamicYAxisPx`: canvas text measurement with a hard-coded font stack (`layoutUtils.ts:52`). Category labels are capped at 12em and cut by character count at 0.6em; wide glyphs are clipped by `overflow: hidden` (`CG/YAxes.tsx:119`).
- `dynamicXAxisPx`: band labels capped at 6.5em; date axes fixed at 38 px, numeric at 30 px (`layoutUtils.ts:449-464`).
- `yLabelColPx`: character-count estimate (`:513-531`).
- Facet headers and values: measured, capped at 200 px.
- `plotTemplateColumns` and `plotRowsSpec`: derived, not measured.

## Resize/override behaviour
- **Three stores for size overrides:**
  - Uniform cell width/height in `sheet.panelLayout.cellSizes` (`types/sheet.ts:204-212`, `ChartArea/ChartArea.tsx:117-125`). Kept in localStorage and exports (`services/configurationService.ts:171-177`). I found no `panelLayout` reference in the undo code; it is declared outside the visualization snapshot (`types/sheet.ts:218`). Dropped on sheet duplicate (`contexts/SheetContext.tsx:192-195`). Dashboards hold it in component state (`SheetView/SheetView.tsx:112`).
  - Gutter and header sizes in VisualizationContext (`persistedKeys.ts:46`).
  - `bandThicknessScale`, a generator input.
- **Composition:** an override replaces all tracks with `repeat(n, Wpx)` (`layoutUtils.ts:634-636`, `:662-664`).
- **Reset:** context menu (`CG/ChartGrid.tsx:286-288`) or the heatmap toolbar.
- **Loss cases:** an override applies only while a structural signature matches (`CG/hooks/useCellSizeOverrides.ts:49-63`, documented). A change in facet or category count silently deactivates it. Every 1×1 `fr` chart shares one signature, so an override carries over to an unrelated chart.

## Axis alignment

| Quantity | Cell source | Axis source | Risk |
|---|---|---|---|
| Height | measured content box = track − 1 (border, `PlotArea.tsx:134`; `ObservablePlot.tsx:99-100`), or `options.height` | explicit track (`YAxes.tsx:107,123`) | 1 px range difference on every row |
| Width | track − 1, or `options.width` | track − 1, last column = track (`XAxes.tsx:183`) | 1 px on last or only column |
| Band rounding | Plot auto-round per instance | same, separately | **[numeric]** 1 px flips rounding; default bars are 4 px off at 8 categories and 15 px at 38 |
| Height under user override | `options.height` wins (gantt) | `userCellHeight` | lanes against wrong labels |
| Margins/insets | forced 0 (`PlotArea.tsx:101-109`) | 0 on scale side | OK |
| Domain | `options.*.domain`, optional in `tickStrip.ts:164`, `boxPlot.ts:358`, `ganttChart.ts:505` | `domain ?? [0,1]` (`XAxes.tsx:92`, `YAxes.tsx:71`) | wrong axis if a generator omits the domain |
| padding / type / reverse | options | padding and band/utc forwarded; `reverse` only on Y | Low |

## Known-challenge probes
- **(a)** Labels are truncated by character count and never auto-rotated; horizontal X labels get about 65 px on 40 px bands, so they will overlap (`layoutUtils.ts:421-429`).
- **(b)** The floor holds: `minmax(120px, 1fr)` plus `min-width` gives horizontal scroll (`layoutUtils.ts:645-650`, `:761-771`); heatmap uses its own floor.
- **(c)** Yes: the deferred old grid is laid out with the new grid's overrides and chart type (`ChartArea.tsx:125`; `ChartGrid.tsx:130-131,139,161-172`), and the new grid's rows are computed from the old DOM height.
- **(d)** Only portals move. Width re-plots at once, height 250 ms later (two redraws); overrides are unaffected.
- **(e)** Constants: `chartLayoutConfig.ts:82-83`, `ChartGrid.module.css:23-26,126,161`, `MultiPlotGrid.tsx:200-202`, `useHeatmapSizeToolbar.ts:55`. Classic scrollbars: correct at load-time zoom. Overlay scrollbars where `::-webkit-scrollbar` is not honoured: the 16 px fallback makes layer 2 end 16 px above the plot area (inferred).
- **(f)** Once, on release (`Layout/useSplitDrag.ts:54-61,173-176`); each keyboard nudge commits.
- **(g)** No devicePixelRatio use. Tablet changes only `touch-action` and a 24 px handle hit area. The scrollbar measurement goes stale on browser zoom.

## Findings

| Severity | Location | Observation | Impact | Recommendation |
|---|---|---|---|---|
| Critical (code-reading) | `GEN/chartTypes/ganttChart.ts:688-694`; `CG/utils/plotResizePolicy.ts:93-101`; `ObservablePlot.tsx:99-100` | Gantt allows resizing its category axis, but the cell keeps `options.height/width` while track and axis use the override | Lanes drawn against the wrong labels | Stop putting sizes in cell options (layout only), or lock the gantt category axis like bars. |
| High | `PlotArea.tsx:133-134`; `YAxes.tsx:107,123`; `XAxes.tsx:183` | Cell and axis band ranges differ by 1 px, which flips Plot's auto-round | Bars up to 15 px off their ticks at certain category counts | Give both the same range and set `round` explicitly on both. |
| High | `layoutUtils.ts:391-403` | Temporal Y gutter is sized from `String(Date)` | Left gutter of several hundred px | Size it with the axis `tickFormat`. |
| Medium | `useChartGridLayout.ts:104-112`; `useRowHeightCalculation.ts:63-80`; `useStabilization.ts:53-60` | Row height is read from an element whose box the same layout sets. No oscillation exists (both scrollbars are always on), so the 300 ms freeze only delays a guaranteed second layout | Two full re-plots on any gutter or header change | Compute available height from container height minus bands inside the memo. |
| Medium | `useScrollSync.ts:132-158` | `preventDefault` in a passive wheel listener | Double scroll speed (inferred) | Use a native non-passive listener, or drop `scrollBy` where native scroll already applies. |
| Medium | `useScrollSync.ts:44-50`; `MultiPlotGrid.tsx:126,440-441`; `PlotArea.tsx:279` | Scroll offsets are React state passed to every cell | R×C renders per scroll event | Keep offsets in a ref or store read only by overlays. |
| Medium | `configBuilder.ts:243-244` vs `categoryTicks.ts:35-39` | Labels cut on both sides with different budgets; a gutter drag regenerates charts | Over-truncation, extra regeneration | Remove the generator-side cut. |
| Medium | `CG/GridResizeOverlay.tsx:360,675` vs `MultiPlotGrid.tsx:200-213,919` | Overlay treats the bottom band as X-gutter height only | Column handles sit over the label row and scrollbar | Pass the measured plot-bottom boundary. |
| Medium | `useCellSizeOverrides.ts:49-63` | Structural signature; override not undoable while gutter sizes are | Override reaches unrelated charts | Add chart type and fields to the signature and choose one store. |
| Medium | `mapChart.ts:397-398`; `layoutUtils.ts:588-597` | Generator minimum ignored for map `fr` tracks | Maps shrink to 120 px wide | Use `layout.min*Sizes` as the floor for every chart type. |
| Low | `MultiPlotGrid.tsx:671-700` | Hidden mirror grid no longer measured; its `minHeight: 120` extends scroll range for short rows | Blank scroll tail | Remove the mirror. |
| Low | `CG/GridCellLayer.tsx`; `layoutUtils.ts:576,638`; `GEN/utils/categoryTickFormatter.ts:2` | Dead code; generator imports a constant from ChartGrid | Drift | Delete, and move the constant to config. |

## Working well
- Always-on scrollbars with reserved gutters remove the classic scrollbar loop (`ChartGrid.module.css:113-165`).
- Shared ResizeObserver with a batched pre-paint measurement (`hooks/useElementSize.ts:46-76`).
- Explicit `minmax(px, 1fr)` and `buildPlotGridSizingStyle` (`layoutUtils.ts:761`).
- Gridline positions are measured from the visible grid (`GridResizeOverlay.tsx:71-108`).
- Deferred split drag (`Layout/useSplitDrag.ts`).
- The generator sets no margins.

## Doc/code drift
- `frontend/observable-plot.md:284-311` describes sticky layers and a plot grid that scrolls both ways; the code has two scrollers plus a transform.
- `observable-plot.md:336` says `hScrollRef ↔ plotsTranslateRef`; only `translateY` exists.
- `observable-plot.md:323-327,356` says only bars are px and there is one scroll container; tick, box, gantt, pie and table are px too, and rows never use `minmax`.
- `CG/ChartGrid.md:113` shows a "[Reset Grid Size] button"; it is a context-menu item.
- `ChartGrid.md:208-210` lists `data` and `onAxisRangeChange` props that do not exist (`ChartGrid.tsx:57-76`).
- `ChartGrid.md:230` says all components are memoised with custom comparators; `MultiPlotGrid`, `PlotArea` and `PlotCell` are not.
- `tickStrip.ts:182-184`: the comment says size is not set there, and the next line sets it.
- `chartLayoutConfig.ts:17-19,119`: comments describe a bar shrink-resize and a map `fr` floor that the code does not apply.
- No hook was renamed; `useElementSize` lives in `src/hooks`.

## Not covered / needs a browser to confirm
- The gantt resize mismatch, the band-rounding offset, the Date gutter width and the double wheel scroll all need a browser check.
- Actual frame lag under compositor scrolling.
- Scrollbar behaviour per engine on macOS.
- Whether a numeric `ticks` on band X axes (`XAxes.tsx:74,98`) thins labels.
- Font-load timing of the canvas measurement.
