<!-- Sub-agent report, saved verbatim on 2026-12-26. Part of the frontend architecture review; see report.md for the merged result. -->

> **Sub-agent report: Observable Plot integration boundary.** Scope: Generator purity, the ObservablePlot wrapper, DOM post-processing, shared domains, render coordination. Read-only review of `frontend/src` as of 2026-12-26 (working tree, including uncommitted changes). The text below the line is the agent's unedited output; the merged and spot-checked result is in [report.md](./report.md).

---

# Observable Plot integration boundary: review

Paths are relative to `frontend/src/`; `OPG/` = `observable-plot-generator/`, `Viz/` = `components/Visualization/`. Everything was read from disk and nothing was executed; inferences are marked.

## Generator/renderer seam

**Purity: framework-free at generation time, not DOM-free at draw time.** There are no imports of react, react-dom, MUI, hooks, contexts or stores.

| Site | Class |
|---|---|
| `OPG/utils/categoryTickFormatter.ts:2` imports `DEFAULT_CATEGORY_FONT_PX` from `Viz/ChartGrid/utils/layoutUtils` | Runtime back-edge; `layoutUtils.ts:11,29-30` imports the generator back |
| `OPG/utils/plotMarks.ts:36-50` (`clipMarks`), `OPG/utils/axisBreak.ts:55-68` | Real DOM (`document.createElementNS`, `ownerSVGElement`), but inside Plot render callbacks; `clipMarks` is only called from `FacetZoomDialog.tsx:158` |
| `OPG/grid/mergeLayers.ts:27-33` | Rewrites `__data__` from index to row at draw time |
| `OPG/utils/tooltipUtils.ts:41-49` (`ownTooltipFieldsOf`) | Renderer helper in the wrong folder |
| `OPG/domains/axisRange.ts:92` | `mark.initialize` (Plot internal, no DOM) |

- **Theme:** `T` from `theme/tokens` is `var(--df-*)` strings (`theme/tokens.ts:33-40`), so it stays pure.
- **Config:** `chartLayoutConfig` and `colorSchemes` are constants.

**Contract ownership: leaky.** `GridResultModel` is the only public shape (`OPG/gridModel.ts:198`), but the renderer re-derives parts of it:
- Row height prefers `options.height` over `layout.rowSizes` (`layoutUtils.ts:655-679`).
- `suppressAxes` zeroes margins and insets (`PlotArea.tsx:100-128`).
- Axis strips rebuild the scale from a hand-picked subset of options (`XAxes.tsx:58-104`, `YAxes.tsx:46-81`).
- About 14 untyped `__*` keys ride on `Plot.PlotOptions`.

**Cell kinds in code:** `plot | pie | table-cell | empty` (`gridModel.ts:163-167`).

## DOM post-processing passes

There is one owner and one ordered pipeline: `ObservablePlot.tsx:132-175`, with no other call sites.

| Module | What it changes | Plot-internal assumption | Order |
|---|---|---|---|
| `scaleMarkSizes.ts` | Scales `r`, path `d`, `stroke-width` (zoom dialog only) | `g[aria-label="dot" / line / rule / …]`; implicit stroke 1; symbols centred on 0,0 | 1, detached |
| `hoistPlotStyles.ts` | Moves `<style>` into `<head>` | Plot's sheets are identical `:where(.plot-…)` text | 2 |
| `flattenSymbolTransforms.ts` | Bakes `translate()` into `d` | `g[aria-label="dot"] > path[transform]` | 3 |
| `stampColorCategories.ts` | Writes `data-cat` | `__data__` is an index or index array; aria-label contains grid/axis/frame | 4, attached |
| `deOverlapSeriesLabels.ts` | Moves or hides `<text>`, adds leader lines | Per-text `translate`; `dx`/`dy` on the mark `<g>`; DOM order is priority | 5 |
| `addTooltipListeners.ts` | Listeners, highlight class, guide line | `__data__`; `[aria-label="x-grid"] line`; `cx`/`cy`; geometric circle-to-line matching | 6 |
| `crosshairSync.ts` | Mirror lines; synthetic `pointerdown` | `plot.scale()`, `plot.value`, `input` event; Plot's private pointer-pin behaviour (`:114-126`) | 7 |

The knowledge of Plot's DOM is still scattered outside the pipeline:
- The "grid/axis/frame" aria-label test exists in four variants (`stampColorCategories.ts:47-52`, `addTooltipListeners.ts:150-157`, `markElementUtils.ts:16-32`, `useSeriesHighlight.ts:78-80`).
- `rescaleZoomAxes.ts:58-70` reads `mark.channels` and `mark.opts`.
- Unit tests use hand-built DOM (`stampColorCategories.test.ts:25-41`), so a Plot upgrade would not be caught (`^0.6.19`).

## Wrapper boundary

- **Effect:** one, at `ObservablePlot.tsx:82-209`. Its deps include `onPlotReady`, `onRenderComplete` and `plotId`.
- **Unneeded re-plots:**
  - Toggling auto-expand re-plots every cell. The state lives at `ChartGrid.tsx:179`, the comparator admits the change (`ObservablePlot.tsx:247`), and the inline `onPlotReady` (`PlotArea.tsx:461-464`) is an effect dep.
  - Every axis strip re-plots on any `XAxes`/`YAxes` render, because the options are inline (`XAxes.tsx:187`, `YAxes.tsx:123`). Triggers include the popover state at `XAxes.tsx:126`.
  - `FacetZoomDialog.tsx:160-168` builds its options inline too.
- **DOM ownership:** `replaceChildren` at `:150`. Listener cleanup runs before each draw and on unmount (`:110`, `:203-208`).
- **Not cancelled:** the completion rAF (`:179-184`).
- **Observers:** one shared `ResizeObserver` for N cells (`hooks/useElementSize.ts:23-43`), with identity-stable size (`:94-95`). The fullscreen listener is also shared.
- **Per cell:** one always-mounted tooltip portal (`:217`) and five document/window listeners (`addTooltipListeners.ts:619-623`).
- **Comparator:** hand-listed (`:242-252`). It omits `plotId`, `onRenderComplete` and `onPlotReady`; `PlotArea.tsx:826-830` documents this exact pitfall.
- **Errors:** caught, logged and reported as complete (`:186-195`). The old SVG stays with its listeners removed, and nothing goes upward. There is no ErrorBoundary anywhere in `src`.

## Shared domains and rendering coordination

**Domains.** They are computed once in `OPG/utils/configBuilder.ts:40-95`, via `computeSharedDomainsForFaceting`, `domains/measureDomains.ts:40` and `numericDomains.ts:40`. They are threaded as `SharedDomains` through `faceting/facetDomainContext.ts:116-123` and baked into each cell's `x.domain`/`y.domain`. Axis strips read the first plot cell of the track (`gridModel.ts:248-254`).

"The renderer never recomputes a domain" is **mostly confirmed, with three exceptions**:
- Scale type, `nice`, tick count and format are re-derived in the strips.
- A missing domain silently becomes `[0, 1]` (`XAxes.tsx:92`, `YAxes.tsx:71`).
- The zoom dialog drops the domain so Plot autoscales (`rescaleZoomAxes.ts:97-100`). This is intentional (`:3-16`), but the zoomed view ignores `valueAxisStart` and the padding rules.

`sharedDomainsOverride` has no writer.

**Coordination.**
- The batch covers plot and pie ids and starts in a layout effect on the raw grid (`useRenderingTracking.ts:35-72`).
- Plot cells report once via rAF, pie cells via a cancelled rAF (`PieSvgRenderer.tsx:45-49`); table and empty cells are untracked.
- The early returns at `ObservablePlot.tsx:84` and `:94-97` never report, so only the 30 s timeout rescues them (`useRenderingCoordinator.ts:61,81-89`).
- Inferred: ids are positional (`coreGridGenerator.ts:405`, `facetCells.ts:109`) and `ChartGrid` shows the deferred grid (`ChartGrid.tsx:127-128`). A stale cell's uncancelled rAF can therefore satisfy the new batch early.
- Completion fires in rAF, up to one frame before paint.

## Findings

| Sev | Location | Observation | Impact | Recommendation |
|---|---|---|---|---|
| High | `PlotArea.tsx:461`; `ObservablePlot.tsx:209,247` | A tooltip preference re-plots the whole grid | N × `Plot.plot` for a UI toggle | Read callbacks through refs and drop them from the effect deps. |
| High | `XAxes.tsx:28,58-104,163`; `YAxes.tsx:46-81` | Strips own tick policy (70 px spacing, band cap, regex date detection) while cells draw `grid: true` with Plot defaults | Gridlines and tick labels can disagree (inferred); new scale options are silently lost | Have the generator emit a per-track axis spec. |
| High | `useChartPipeline.ts:315-316`; `configBuilder.ts:243-244`; `categoryTicks.ts:22-39` | Gutter px still feeds the generator although fitting moved to the strips | A gutter change regenerates and re-plots everything (inferred); labels are truncated twice | Remove the px inputs from the context. |
| Medium | `ObservablePlot.tsx:186-195` | Plot errors are swallowed | A stale chart with dead tooltips is shown as current | Clear the layer and surface an `onRenderError`. |
| Medium | `ObservablePlot.tsx:179`; `useRenderingTracking.ts:49` | Uncancelled rAF, positional ids, silent early returns | Loading state resolves early or hangs for 30 s | Cancel the rAF and key each batch with a generation token. |
| Medium | `XAxes.tsx:187`; `YAxes.tsx:123`; `FacetZoomDialog.tsx:160` | Inline options | Axis and zoom re-plots on unrelated renders | Memoize per track. |
| Medium | `ObservablePlot.tsx:242-252` | Partial hand-written comparator | Stale callbacks | Use shallow compare with stable callbacks. |
| Medium | `useFilterActions.ts:351-385`; `gridModel.ts:88` | React callbacks and `__*` keys live inside Plot options | Callback identity becomes a re-plot trigger; the contract is untyped | Add a typed `cell.content.extras` beside `options`. |
| Medium | `layoutUtils.ts:655-679`; `PlotArea.tsx:100-128` | Layout has two sources | Sizes can disagree | Emit final sizes and margins in the generator. |
| Medium | `PlotArea.tsx:236`; `gridModel.ts:333`; `useChartGeneration.ts:194-196` | No `never` check; the async-kind predicate is duplicated | A new kind renders nothing or hangs the batch | Add `assertNever` and an `isAsyncCell()` helper. |
| Medium | `addTooltipListeners.ts:537-548,619-623` | Per-cell document `mousemove` with a rect read | Cost grows with cell count | Use one delegated listener per grid. |
| Medium | Four aria-label variants (above) | Plot-DOM knowledge is scattered | Upgrade risk | Create one `plotDom.ts` and a test against real Plot output. |
| Medium | `OPG/types.ts:99-242`; `useChartGeneration.ts:39-494` | 59 fields mixing input, internal state and px, copied by hand four times | Every new input touches about six places | Split input from internal state and pass one object. |
| Low | `categoryTickFormatter.ts:2` | Generator imports from components | Layering back-edge | Move the constant to `config/`. |
| Low | `Viz/ChartGrid/GridCellLayer.tsx` | No importers | Dead code | Delete it. |

## Working well

- A single ordered post-processing pipeline with documented order constraints (`ObservablePlot.tsx:134-160`).
- The shared `ResizeObserver` with pre-paint batching (`useElementSize.ts:45-75`).
- Memoized `suppressAxes` (`PlotArea.tsx:373-376`).
- Accessor-based declarations: `getViewportAxes`, `getValueAxes`, `getCategoryAxes`.
- The `LayerRows` tri-state slot (`OPG/layers/types.ts:32-44`).
- Stabilised tooltip callbacks (`useFilterActions.ts:113`).
- A single `PlotResult` → grid boundary (`buildGridFromPlotResult.ts:88`).

## Doc/code drift

- `observable-plot.md:273,409` describes `sharedDomainsOverride` as the mechanism. In code it is only read (`configBuilder.ts:53,85-86`).
- `README.md:33` and `GridCellLayer.tsx:22` list "text/mark"; `useRenderingTracking.ts:47` likewise. The code has `table-cell`.
- `ARCHITECTURE.md:447` names `TextCell` / `SymbolCell`. The code has `TableCell` / `SymbolStack` (`PlotArea.tsx:710,761`).
- `ARCHITECTURE.md:353-370` and `observable-plot.md:237-250` list `colorField` / `colorScheme`. The code has `color?: ColorChannel` (`types.ts:106`).
- The `ARCHITECTURE.md` dependency table omits `theme/tokens`, `config/colorSchemes`, `viewPlanner` and the `layoutUtils` import.
- The header of `addTooltipListeners.ts:9-10` says "no React dependencies"; it imports a Zustand store (`:25`).

## Not covered

- `CHART_TYPES.md` and `faceting.md` were only skimmed.
- Not read: `CustomTooltip.tsx`, `useChartTooltip`, the `viewport/*` hooks, `useSeriesHighlight`, `useMapRegionLayer` and `useEventLayer` internals.
- Chart-type string matches outside the grid layer were counted, not classified.
- No runtime confirmation of the re-plot or tick-mismatch findings.
